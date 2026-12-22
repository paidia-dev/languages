// The assembler of the ARM package: LLVM's own for A64 (its library MC) and LLVM's linking library
// (JITLink), as one call. A program's text goes in; the memory it starts with comes out, with
// where each instruction and label is. Nothing here reads or changes an instruction: a fault in
// this file can lose a place in the text, not turn one instruction into another.
//
// The caller is assembler.ts, which says what the results mean.
#include "llvm/ADT/StringExtras.h"
#include "llvm/ExecutionEngine/JITLink/ELF_aarch64.h"
#include "llvm/ExecutionEngine/JITLink/JITLink.h"
#include "llvm/ExecutionEngine/JITLink/aarch64.h"
#include "llvm/MC/MCAsmBackend.h"
#include "llvm/MC/MCAsmInfo.h"
#include "llvm/MC/MCAssembler.h"
#include "llvm/MC/MCCodeEmitter.h"
#include "llvm/MC/MCContext.h"
#include "llvm/MC/MCInst.h"
#include "llvm/MC/MCInstrInfo.h"
#include "llvm/MC/MCObjectFileInfo.h"
#include "llvm/MC/MCObjectStreamer.h"
#include "llvm/MC/MCObjectWriter.h"
#include "llvm/MC/MCParser/MCAsmParser.h"
#include "llvm/MC/MCParser/MCTargetAsmParser.h"
#include "llvm/MC/MCRegisterInfo.h"
#include "llvm/MC/MCSectionELF.h"
#include "llvm/MC/MCSubtargetInfo.h"
#include "llvm/MC/MCSymbol.h"
#include "llvm/MC/MCValue.h"
#include "llvm/MC/TargetRegistry.h"
#include "llvm/Support/MemoryBuffer.h"
#include "llvm/Support/Regex.h"
#include "llvm/Support/SourceMgr.h"
#include <map>
#include <regex>

using namespace llvm;
using namespace llvm::jitlink;

extern "C" {
void LLVMInitializeAArch64TargetInfo();
void LLVMInitializeAArch64TargetMC();
void LLVMInitializeAArch64AsmParser();
}

// LLVM's class for regular expressions, on the C++ library's. LLVM's own matcher has a licence of
// its own, and these keep it out of the module. The assembler reads register names such as
// S2_0_C0_C0_1 with it.
static std::regex *pattern(llvm_regex *P) { return reinterpret_cast<std::regex *>(P); }
Regex::Regex(StringRef Pattern, RegexFlags)
    : preg(reinterpret_cast<llvm_regex *>(new std::regex(Pattern.str(), std::regex::extended))), error(0) {}
Regex::Regex(Regex &&Other) : preg(std::exchange(Other.preg, nullptr)), error(0) {}
Regex::~Regex() { delete pattern(preg); }
bool Regex::isValid(std::string &) const { return true; }
bool Regex::match(StringRef Text, SmallVectorImpl<StringRef> *Matches, std::string *) const {
  std::cmatch Found;
  if (!std::regex_search(Text.begin(), Text.end(), Found, *pattern(preg))) return false;
  if (Matches) {
    Matches->clear();
    for (const std::csub_match &Part : Found) Matches->push_back(StringRef(Part.first, Part.length()));
  }
  return true;
}

namespace {
constexpr uint64_t MaxMemory = 16 << 20;
/// The errors after which it stops: a text with thousands holds the caller for long.
constexpr unsigned MaxErrors = 300;
/// The uses of macros and repetitions after which it stops: each makes a text, the time for one
/// grows with their number, and repetitions in repetitions make them without an end.
constexpr unsigned MaxUses = 20'000;

/// The answer is empty unless it is whole.
std::string Input, Answer;
/// The program's memory.
std::vector<char> Image;
/// Three numbers an instruction: its address, where its statement is in the text, the index of its
/// form in "forms".
std::vector<uint32_t> Code;
/// Where the statement is that made the program too large, for a caller that got a trap.
int TooLarge = -1;

/// `Text` as a string of JSON. What is not UTF-8 goes through: the caller's decoder replaces it.
std::string quoted(StringRef Text) {
  std::string Out = "\"";
  for (char C : Text)
    if (C == '"' || C == '\\') (Out += '\\') += C;
    else if (static_cast<unsigned char>(C) < ' ') Out += "\\u00" + toHex(StringRef(&C, 1));
    else Out += C;
  return Out += '"';
}

struct Problem {
  SMLoc At;
  bool Warning, Note;
  std::string Text;
  /// The line it is on, which a macro may have made, and the column there.
  std::string Line;
  int Column = 0;
};

/// The text, with the places of what macros and `.rept` made of it.
struct Source {
  SourceMgr Buffers;
  unsigned Main;
  MCAsmParser *Parser = nullptr;
  std::vector<Problem> Problems;
  unsigned Errors = 0;
  /// While `outer` asks the parser where it is, the last place it names.
  SMLoc *Asked = nullptr;
  /// The statement of the text behind a buffer that a macro or `.rept` filled.
  std::map<unsigned, SMLoc> Outer;

  explicit Source(StringRef Text)
      : Main(Buffers.AddNewSourceBuffer(MemoryBuffer::getMemBufferCopy(Text, "program"), SMLoc())) {
    Buffers.setDiagHandler([](const SMDiagnostic &D, void *S) { static_cast<Source *>(S)->add(D); }, this);
  }
  void add(const SMDiagnostic &D) {
    if (Asked) {
      *Asked = D.getLoc();
      return;
    }
    if (D.getKind() == SourceMgr::DK_Error && ++Errors > MaxErrors) stop("\"more\":true,");
    Problems.push_back({D.getLoc(), D.getKind() == SourceMgr::DK_Warning,
                        D.getKind() == SourceMgr::DK_Note, D.getMessage().str(),
                        D.getLineContents().str(), D.getColumnNo()});
  }
  bool holds(unsigned Buffer, SMLoc At) const {
    const MemoryBuffer *B = Buffers.getMemoryBuffer(Buffer);
    return At.getPointer() >= B->getBufferStart() && At.getPointer() <= B->getBufferEnd();
  }
  /// `At`, or the statement of the text it comes from: the parser's notes end with that one.
  SMLoc outer(SMLoc At) {
    if (holds(Main, At)) return At;
    unsigned Buffer = Buffers.getNumBuffers();
    while (Buffer > Main && !holds(Buffer, At)) --Buffer;
    if (Buffer == Main) return SMLoc();
    if (auto Known = Outer.find(Buffer); Known != Outer.end()) return Known->second;
    SMLoc Last;
    Asked = &Last;
    Parser->Note(At, "");
    Asked = nullptr;
    return Outer[Buffer] = holds(Main, Last) ? Last : SMLoc();
  }
  /// How many bytes of the text stand before `At`, a place in it; -1 for none.
  int offset(SMLoc At) const {
    return At.isValid() ? int(At.getPointer() - Buffers.getMemoryBuffer(Main)->getBufferStart()) : -1;
  }
  /// The problems as JSON.
  std::string problems() const {
    std::string Out = "\"problems\":[";
    ListSeparator Next(",");
    for (const Problem &P : Problems) {
      (Out += StringRef(Next)) += "{\"kind\":\"";
      ((Out += P.Note ? "note" : P.Warning ? "warning" : "error") += "\",\"text\":") += quoted(P.Text);
      if (P.At.isValid() && holds(Main, P.At)) Out += ",\"at\":" + std::to_string(offset(P.At));
      else if (P.At.isValid()) {
        for (auto &[Buffer, At] : Outer)
          if (At.isValid() && holds(Buffer, P.At)) Out += ",\"use\":" + std::to_string(offset(At));
        Out += ",\"line\":" + quoted(StringRef(P.Line).take_front(200)) + ",\"column\":" + std::to_string(P.Column);
      }
      Out += '}';
    }
    return Out += ']';
  }
  /// Ends the assembler with the problems so far: its parser has no other end than that of the text.
  [[noreturn]] void stop(StringRef Why) {
    Answer = ("{" + Why + "\"forms\":[],\"instructions\":0,").str() + problems() + "}";
    __builtin_trap();
  }
  [[noreturn]] void tooManyUses() {
    Problems.push_back({outer(Parser->getTok().getLoc()), false, false, "too many uses", "", 0});
    stop("");
  }
};

/// The text that is being read.
Source *Reading = nullptr;
} // namespace

/// Every `malloc` of the module (the linker's `--wrap`). LLVM does not look whether it got the room
/// for the text of a use: with none left it would read on in an empty one and drop the rest of the
/// program.
extern "C" void *__real_malloc(size_t Size);
extern "C" void *__wrap_malloc(size_t Size) {
  // The program is a text too.
  if (Reading && Reading->Buffers.getNumBuffers() > MaxUses + 1) std::exchange(Reading, nullptr)->tooManyUses();
  void *Room = __real_malloc(Size);
  if (!Room) __builtin_trap();
  return Room;
}

namespace {
/// Something with a place in the text and one in the program: an instruction, or an address to fill in.
struct Placed {
  int At;
  uint32_t Form;
  const MCFragment *Fragment;
  uint64_t Offset;
};

/// LLVM's encoder, noting where each instruction it encodes goes and which form it is.
struct Encoder : MCCodeEmitter {
  std::unique_ptr<MCCodeEmitter> Real;
  const MCInstrInfo &Names;
  Source &Text;
  MCStreamer *Streamer = nullptr;
  mutable std::vector<Placed> Instructions;
  mutable std::map<std::string, uint32_t> Forms;

  Encoder(MCCodeEmitter *Real, const MCInstrInfo &Names, Source &Text)
      : Real(Real), Names(Names), Text(Text) {}

  void encodeInstruction(const MCInst &I, SmallVectorImpl<char> &Bytes, SmallVectorImpl<MCFixup> &Fixups,
                         const MCSubtargetInfo &STI) const override {
    std::string Form = Names.getName(I.getOpcode()).str();
    // These are many instructions under one name; a number tells which.
    if (Form == "HINT" || Form == "MRS" || Form == "MSR")
      for (const MCOperand &Operand : I)
        if (Operand.isImm()) Form += " " + std::to_string(Operand.getImm());
    // A number where a label is usual.
    for (unsigned K = 0; K < I.getNumOperands(); ++K)
      if (Names.get(I.getOpcode()).operands()[K].OperandType == MCOI::OPERAND_PCREL && I.getOperand(K).isImm())
        Form += " #";
    int At = Text.offset(Text.outer(I.getLoc()));
    Instructions.push_back({At, Forms.try_emplace(Form, Forms.size()).first->second,
                            Streamer->getCurrentFragment(), Streamer->getCurFragSize()});
    if (Instructions.size() > MaxMemory / 4) {
      TooLarge = At;
      __builtin_trap();
    }
    Real->encodeInstruction(I, Bytes, Fixups, STI);
  }
};

/// Lays the program out from address 0: code, then what is only read, then data.
struct Memory : JITLinkMemoryManager {
  uint64_t Writable = 0;
  struct Done : InFlightAlloc {
    void abandon(OnAbandonedFunction F) override { F(Error::success()); }
    void finalize(OnFinalizedFunction F) override { F(FinalizedAlloc(orc::ExecutorAddr(1))); }
  };
  void allocate(const JITLinkDylib *, LinkGraph &G, OnAllocatedFunction F) override {
    BasicLayout Layout(G);
    uint64_t Size = 0;
    for (int Rank = 0; Rank < 3; ++Rank) {
      if (Rank == 2) Writable = Size;
      for (auto &[Group, Segment] : Layout.segments()) {
        auto May = [&](orc::MemProt P) { return (Group.getMemProt() & P) != orc::MemProt::None; };
        if ((May(orc::MemProt::Exec) ? 0 : May(orc::MemProt::Write) ? 2 : 1) != Rank) continue;
        Size = alignTo(Size, Segment.Alignment);
        Segment.Addr = orc::ExecutorAddr(Size);
        Size += Segment.ContentSize + Segment.ZeroFillSize;
      }
    }
    if (Size > MaxMemory)
      return F(make_error<StringError>("the program is too large", inconvertibleErrorCode()));
    Image.assign(Size, 0);
    for (auto &[Group, Segment] : Layout.segments())
      Segment.WorkingMem = Image.data() + Segment.Addr.getValue();
    if (Error E = Layout.apply()) return F(std::move(E));
    F(std::make_unique<Done>());
  }
  void deallocate(std::vector<FinalizedAlloc> Allocs, OnDeallocatedFunction F) override {
    for (FinalizedAlloc &A : Allocs) A.release();
    F(Error::success());
  }
};

/// What linking found.
struct Linked {
  /// Where each section starts.
  std::map<std::string, uint64_t> Base;
  /// Why it failed, and the address of what it could not fill in.
  std::string Failure;
  std::optional<uint64_t> FailedAt;
};

struct Link : JITLinkContext {
  Memory &Mem;
  Linked &Result;
  std::function<void(LinkGraph &)> See;
  Link(Memory &Mem, Linked &Result, std::function<void(LinkGraph &)> See)
      : JITLinkContext(nullptr), Mem(Mem), Result(Result), See(std::move(See)) {}
  JITLinkMemoryManager &getMemoryManager() override { return Mem; }
  void notifyFailed(Error E) override { Result.Failure = toString(std::move(E)); }
  void lookup(const LookupMap &, std::unique_ptr<JITLinkAsyncLookupContinuation> Next) override {
    Next->run(AsyncLookupResult());
  }
  Error notifyResolved(LinkGraph &) override { return Error::success(); }
  void notifyFinalized(JITLinkMemoryManager::FinalizedAlloc A) override { A.release(); }
  bool shouldAddDefaultTargetPasses(const Triple &) const override { return false; }
  Error modifyPassConfig(LinkGraph &, PassConfiguration &Passes) override {
    // Keep what nothing names, too.
    Passes.PrePrunePasses.push_back([](LinkGraph &G) {
      for (Block *B : G.blocks()) G.addAnonymousSymbol(*B, 0, 0, false, true);
      return markAllSymbolsLive(G);
    });
    // JITLink does not say which address it cannot fill in: try each alone, and put it back.
    Passes.PreFixupPasses.push_back([this](LinkGraph &G) -> Error {
      for (Block *B : G.blocks()) {
        bool Apart = B->getSection().getMemLifetime() == orc::MemLifetime::NoAlloc;
        if (!Apart) {
          std::string Name = B->getSection().getName().str();
          bool First = Result.Base.insert_or_assign(Name, B->getAddress().getValue()).second;
          // The places of instructions go by their section's name.
          if (!First && (B->getSection().getMemProt() & orc::MemProt::Exec) != orc::MemProt::None)
            return make_error<StringError>("two sections of code are called '" + Name + "'", inconvertibleErrorCode());
        }
        if (B->isZeroFill()) continue;
        MutableArrayRef<char> Bytes = B->getMutableContent(G);
        std::vector<char> Before(Bytes.begin(), Bytes.end());
        for (const Edge &E : B->edges()) {
          if (!E.isRelocation()) continue;
          if (Error Wrong = aarch64::applyFixup(G, *B, E, nullptr)) {
            if (!Apart) Result.FailedAt = (B->getAddress() + E.getOffset()).getValue();
            return Wrong;
          }
        }
        copy(Before, Bytes.begin());
      }
      return Error::success();
    });
    Passes.PostFixupPasses.push_back([this](LinkGraph &G) {
      See(G);
      return Error::success();
    });
    return Error::success();
  }
};

/// Whether `Section` is one that no program reads: notes for tools, and what the caller asked for.
bool isApart(StringRef Section) {
  return any_of(ArrayRef<StringRef>{".asim.", ".comment", ".debug", ".GCC.command.line", ".gnu.lto_",
                                    ".gnu.warning", ".llvm.", ".note", ".stab"},
                [&](StringRef Start) { return Section.starts_with(Start); });
}

/// Reports the names that nothing defines, each where it is used, the sections that would not be in
/// the memory, and a program that is too large. Warns of a number that LLVM takes as an address.
/// Gives the places where an address is filled in.
std::vector<Placed> checkLayout(MCAssembler &Asm, MCContext &Context, Source &Text) {
  std::vector<Placed> Places;
  uint64_t Total = 0;
  // The layout makes room for what an alignment skips.
  if (any_of(Asm, [](const MCSection &S) { return S.getAlign().value() > MaxMemory; })) {
    Context.reportError(SMLoc(), "the program is too large");
    return Places;
  }
  Asm.layout();
  for (MCSection &Section : Asm) {
    uint64_t Size = Asm.getSectionAddressSize(Section);
    Total += Size;
    StringRef Name = Section.getName();
    if (Size > 0 && !(static_cast<const MCSectionELF &>(Section).getFlags() & ELF::SHF_ALLOC) && !isApart(Name))
      Context.reportError(SMLoc(), "section '" + Name + "' is not in the memory: " + (Section.hasInstructions() ? "ax" : "aw"));
    for (const MCFragment &Fragment : Section)
      for (ArrayRef<MCFixup> Fixups : {Fragment.getFixups(), Fragment.getVarFixups()})
        for (const MCFixup &Fixup : Fixups) {
          Places.push_back({Text.offset(Text.outer(Fixup.getValue()->getLoc())), 0, &Fragment, Fixup.getOffset()});
          MCValue Value;
          if (!Fixup.getValue()->evaluateAsRelocatable(Value, &Asm)) continue;
          if (!Value.isAbsolute() && Fixup.getKind() == FK_Data_2) // JITLink has no such relocation.
            Context.reportError(Fixup.getValue()->getLoc(), "too few bytes for an address");
          if (Value.isAbsolute() && Fixup.isPCRel())
            Context.reportWarning(Fixup.getValue()->getLoc(), "a number as an address");
          for (const MCSymbol *Symbol : {Value.getAddSym(), Value.getSubSym()})
            if (Symbol && Symbol->isUndefined() && !Symbol->isCommon())
              Context.reportError(Fixup.getValue()->getLoc(), "undefined symbol '" + Symbol->getName() + "'");
        }
  }
  if (Total > MaxMemory) Context.reportError(SMLoc(), "the program is too large");
  // The layout noted each relocation, and the last one will do so again.
  Asm.getWriter().reset();
  return Places;
}

void run() {
  static const Triple TT("aarch64-none-elf");
  static const Target *const T = [] {
    LLVMInitializeAArch64TargetInfo();
    LLVMInitializeAArch64TargetMC();
    LLVMInitializeAArch64AsmParser();
    std::string Unused;
    return TargetRegistry::lookupTarget(TT, Unused);
  }();
  Answer.clear();
  Image.clear();
  Code.clear();
  TooLarge = -1;

  Source Text(Input);
  Reading = &Text;
  MCTargetOptions Options;
  std::unique_ptr<MCRegisterInfo> Registers(T->createMCRegInfo(TT));
  std::unique_ptr<MCAsmInfo> Info(T->createMCAsmInfo(*Registers, TT, Options));
  std::unique_ptr<MCInstrInfo> Names(T->createMCInstrInfo());
  std::unique_ptr<MCSubtargetInfo> Processor(T->createMCSubtargetInfo(TT, "generic", ""));
  MCContext Context(TT, *Info, *Registers, *Processor, &Text.Buffers);
  Context.setDiagnosticHandler([&](const SMDiagnostic &D, bool, const SourceMgr &,
                                   std::vector<const MDNode *> &) { Text.add(D); });
  std::unique_ptr<MCObjectFileInfo> Sections(T->createMCObjectFileInfo(Context, false));
  Context.setObjectFileInfo(Sections.get());

  SmallVector<char, 0> Object;
  raw_svector_ostream ObjectStream(Object);
  auto *Emitter = new Encoder(T->createMCCodeEmitter(*Names, Context), *Names, Text);
  MCAsmBackend *Backend = T->createMCAsmBackend(*Processor, *Registers, Options);
  std::unique_ptr<MCStreamer> Streamer(T->createMCObjectStreamer(
      TT, Context, std::unique_ptr<MCAsmBackend>(Backend), Backend->createObjectWriter(ObjectStream),
      std::unique_ptr<MCCodeEmitter>(Emitter), *Processor));
  MCAssembler &Asm = static_cast<MCObjectStreamer &>(*Streamer).getAssembler();
  std::unique_ptr<MCAsmParser> Parser(createMCAsmParser(Text.Buffers, Context, *Streamer, *Info));
  std::unique_ptr<MCTargetAsmParser> TargetParser(T->createMCAsmParser(*Processor, *Parser, *Names));
  Parser->setTargetParser(*TargetParser);
  Text.Parser = Parser.get();
  Emitter->Streamer = Streamer.get();

  auto Failed = [&] { return any_of(Text.Problems, [](auto &P) { return !P.Warning && !P.Note; }); };
  Parser->Run(false, true);
  if (MCTargetStreamer *Target = Streamer->getTargetStreamer()) Target->emitConstantPools();
  std::vector<Placed> Places;
  if (!Failed()) Places = checkLayout(Asm, Context, Text);
  if (!Failed()) Streamer->finish();

  std::string Whole;
  raw_string_ostream Out(Whole);
  Out << '{';
  Linked Result;
  auto Address = [&](const Placed &P) {
    return Result.Base[P.Fragment->getParent()->getName().str()] + Asm.getFragmentOffset(*P.Fragment) + P.Offset;
  };
  if (!Failed()) {
    Memory Mem;
    auto See = [&](LinkGraph &G) {
      Out << "\"sections\":[";
      ListSeparator NextSection(","), NextLabel(",");
      for (Section &S : G.sections())
        for (Block *B : S.blocks()) {
          // Not in the program's memory: the object file's own, but for what the caller asked for.
          bool Apart = S.getMemLifetime() == orc::MemLifetime::NoAlloc;
          if (Apart && !S.getName().starts_with(".asim.")) continue;
          bool Runs = (S.getMemProt() & orc::MemProt::Exec) != orc::MemProt::None;
          Out << NextSection << "{\"name\":" << quoted(S.getName()) << ",\"size\":" << B->getSize()
              << ",\"code\":" << (Runs ? "true" : "false");
          if (!Apart) Out << ",\"start\":" << B->getAddress().getValue();
          else if (!B->isZeroFill())
            Out << ",\"bytes\":\"" << toHex(StringRef(B->getContent().data(), B->getSize())) << '"';
          Out << '}';
        }
      Out << "],\"labels\":[";
      for (Symbol *S : G.defined_symbols())
        if (S->hasName() && S->getSection().getMemLifetime() != orc::MemLifetime::NoAlloc)
          Out << NextLabel << '[' << quoted(*S->getName()) << ',' << S->getAddress().getValue() << ']';
      Out << "],";
    };
    auto Graph = createLinkGraphFromELFObject_aarch64(
        MemoryBufferRef(StringRef(Object.data(), Object.size()), "program"),
        std::make_shared<orc::SymbolStringPool>());
    if (Graph) link_ELF_aarch64(std::move(*Graph), std::make_unique<Link>(Mem, Result, See));
    else Result.Failure = toString(Graph.takeError());
    if (!Result.Failure.empty()) {
      SMLoc At;
      for (const Placed &P : Places)
        if (Result.FailedAt && P.At >= 0 && Address(P) == *Result.FailedAt)
          At = SMLoc::getFromPointer(Text.Buffers.getMemoryBuffer(Text.Main)->getBufferStart() + P.At);
      Text.Problems.push_back({At, false, false, Result.Failure, "", 0});
    }
    Out << "\"size\":" << Image.size() << ",\"writable\":" << Mem.Writable << ',';
  }
  bool Linkable = !Failed();
  for (const Placed &P : Emitter->Instructions) {
    Code.insert(Code.end(), {Linkable ? uint32_t(Address(P)) : 0, uint32_t(P.At), P.Form});
  }
  std::vector<StringRef> Forms(Emitter->Forms.size());
  for (auto &[Name, Index] : Emitter->Forms) Forms[Index] = Name;
  ListSeparator NextForm(",");
  Out << "\"forms\":[";
  for (StringRef Name : Forms) Out << NextForm << quoted(Name);
  Out << "],\"instructions\":" << Emitter->Instructions.size() << ',' << Text.problems() << '}';
  Answer = std::move(Whole);
  Reading = nullptr;
}
} // namespace

#define EXPORT(type, name, parameters) \
  extern "C" __attribute__((export_name(#name))) type name parameters
/// Room for a text of `Size` bytes.
EXPORT(char *, room, (size_t Size)) {
  Input.resize(Size);
  return Input.data();
}
EXPORT(void, assemble, ()) { run(); }
EXPORT(const char *, answer, ()) { return Answer.data(); }
EXPORT(size_t, answerSize, ()) { return Answer.size(); }
EXPORT(const char *, image, ()) { return Image.data(); }
EXPORT(const uint32_t *, code, ()) { return Code.data(); }
EXPORT(const int *, tooLarge, ()) { return &TooLarge; }
