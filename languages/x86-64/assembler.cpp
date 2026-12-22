// assembler.wasm, for the GNU syntax: LLVM's own assembler for x86-64 (its library MC) makes an
// object file of a text, and link.cpp a program of that. Nothing here reads or changes an
// instruction: a fault in this file can lose a place in the text, not turn one instruction into
// another.
//
// The caller is gnu.ts, which says what the results mean.
#include "link.h"
#include "llvm/ADT/StringExtras.h"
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
#include "llvm/Support/MD5.h"
#include "llvm/Support/MemoryBuffer.h"
#include "llvm/Support/SourceMgr.h"
#include <utility>

using namespace llvm;

extern "C" {
void LLVMInitializeX86TargetInfo();
void LLVMInitializeX86TargetMC();
void LLVMInitializeX86AsmParser();
}

namespace {
/// The errors after which it stops: a text with thousands holds the caller for long.
constexpr unsigned MaxErrors = 300;
/// The most instructions, so that a repetition without an end has one.
constexpr size_t MaxInstructions = 2 << 20;
/// The most uses of macros and repetitions. Each makes a text, the time for one grows with their
/// number, and a repetition in a repetition may make them for hours without an instruction.
constexpr unsigned MaxUses = 20'000;

/// The answer is empty unless it is whole.
std::string Input, Answer;
Linked Result;
/// Two numbers an instruction: its address, and where its statement is in the text.
std::vector<uint32_t> Code;
/// Where the statement is that made the program too large, for a caller that got a trap.
int TooLarge = -1;

struct Problem {
  SMLoc At;
  SourceMgr::DiagKind Kind;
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
    // The parser has no other end than that of the text.
    if (D.getKind() == SourceMgr::DK_Error && ++Errors > MaxErrors) {
      Answer = "{\"more\":true," + problems() + "}";
      __builtin_trap();
    }
    Problems.push_back({D.getLoc(), D.getKind(), D.getMessage().str(), D.getLineContents().str(), D.getColumnNo()});
  }
  bool failed() const { return Errors > 0; }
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
      Out += P.Kind == SourceMgr::DK_Error ? "error" : P.Kind == SourceMgr::DK_Warning ? "warning" : "note";
      (Out += "\",\"text\":") += quoted(P.Text);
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
};

/// The text that is being read.
Source *Current = nullptr;
} // namespace

/// Every `malloc` of the module (the linker's `--wrap`). LLVM does not look whether it got the room
/// for the text of a use: with none left it would read on in an empty one at address 0, which is no
/// fault here, and drop the rest of the program.
extern "C" void *__real_malloc(size_t Size);
extern "C" void *__wrap_malloc(size_t Size) {
  // The program is a text too.
  if (Current && Current->Buffers.getNumBuffers() > MaxUses + 1) {
    Source &Text = *std::exchange(Current, nullptr);
    TooLarge = Text.offset(Text.outer(Text.Parser->getTok().getLoc()));
    __builtin_trap();
  }
  void *Room = __real_malloc(Size);
  if (!Room) __builtin_trap();
  return Room;
}

namespace {
/// Something with a place in the text and one in the program: an instruction, or an address to fill in.
struct Placed {
  int At;
  const MCFragment *Fragment;
  uint64_t Offset;
  /// The bytes of an instruction, before a jump is made longer.
  size_t Size = 0;
};

/// LLVM's encoder, noting where each instruction it encodes goes.
struct Encoder : MCCodeEmitter {
  std::unique_ptr<MCCodeEmitter> Real;
  const MCInstrInfo &Names;
  MCContext &Context;
  Source &Text;
  MCStreamer *Streamer = nullptr;
  /// Whether the text is being read: later the assembler encodes jumps again, to make them longer.
  bool Reading = true;
  mutable std::vector<Placed> Instructions;

  Encoder(MCCodeEmitter *Real, const MCInstrInfo &Names, MCContext &Context, Source &Text)
      : Real(Real), Names(Names), Context(Context), Text(Text) {}

  /// Warns of a constant that its instruction has too few bits for: LLVM takes the low ones and says
  /// nothing. How many there are is seen from the bytes that change with the constant. As for GNU's
  /// assembler, `~0x80` fits in a byte.
  void checkConstants(const MCInst &I, ArrayRef<char> Bytes, const MCSubtargetInfo &STI) const {
    ArrayRef<MCOperandInfo> Operands = Names.get(I.getOpcode()).operands();
    for (size_t K = 0; K < I.getNumOperands() && K < Operands.size(); ++K) {
      if (!I.getOperand(K).isImm() || Operands[K].OperandType != MCOI::OPERAND_IMMEDIATE) continue;
      int64_t Value = I.getOperand(K).getImm();
      if (isInt<8>(Value)) continue;
      MCInst Other = I;
      Other.getOperand(K).setImm(~Value);
      SmallVector<char, 16> Changed;
      SmallVector<MCFixup, 2> Unused;
      Real->encodeInstruction(Other, Changed, Unused, STI);
      unsigned Bits = 0;
      for (size_t At = 0; At < Bytes.size() && At < Changed.size(); ++At) Bits += Bytes[At] != Changed[At] ? 8 : 0;
      if (!Bits || Bits >= 64 || isUIntN(Bits, Value) || isUIntN(Bits, -uint64_t(Value))) continue;
      auto Hex = [](uint64_t Number) { return "0x" + utohexstr(Number, true); };
      Context.reportWarning(I.getLoc(), (Value < 0 ? "-" + Hex(-uint64_t(Value)) : Hex(Value)) + " does not fit in " +
                                            Twine(Bits) + " bits: the instruction gets " +
                                            Hex(Value & maskTrailingOnes<uint64_t>(Bits)));
    }
  }

  void encodeInstruction(const MCInst &I, SmallVectorImpl<char> &Bytes, SmallVectorImpl<MCFixup> &Fixups,
                         const MCSubtargetInfo &STI) const override {
    if (Reading) {
      int At = Text.offset(Text.outer(I.getLoc()));
      Instructions.push_back({At, Streamer->getCurrentFragment(), Streamer->getCurFragSize()});
      if (Instructions.size() > MaxInstructions) {
        TooLarge = At;
        __builtin_trap();
      }
    }
    size_t Before = Bytes.size();
    Real->encodeInstruction(I, Bytes, Fixups, STI);
    if (!Reading) return;
    Instructions.back().Size = Bytes.size() - Before;
    checkConstants(I, ArrayRef(Bytes).drop_front(Before), STI);
  }
};

/// Reports a program that is too large. Gives the places where an address is filled in.
std::vector<Placed> checkLayout(MCAssembler &Asm, MCContext &Context, Source &Text) {
  std::vector<Placed> Places;
  uint64_t Content = 0, All = 0;
  Asm.layout();
  for (MCSection &Section : Asm) {
    uint64_t Size = Asm.getSectionAddressSize(Section);
    All += Size;
    if (!static_cast<const MCSectionELF &>(Section).isBssSection()) Content += Size;
    for (const MCFragment &Fragment : Section)
      for (ArrayRef<MCFixup> Fixups : {Fragment.getFixups(), Fragment.getVarFixups()})
        for (const MCFixup &Fixup : Fixups)
          Places.push_back({Text.offset(Text.outer(Fixup.getValue()->getLoc())), &Fragment, Fixup.getOffset()});
  }
  if (Content > MaxContent || All > MaxMemory) Context.reportError(SMLoc(), "the program is too large");
  // The layout noted each relocation, and the last one will do so again.
  Asm.getWriter().reset();
  return Places;
}

void assemble() {
  static const Triple TT("x86_64-unknown-linux-gnu");
  static const Target *const T = [] {
    LLVMInitializeX86TargetInfo();
    LLVMInitializeX86TargetMC();
    LLVMInitializeX86AsmParser();
    std::string Unused;
    return TargetRegistry::lookupTarget(TT, Unused);
  }();
  Answer.clear();
  Code.clear();
  Result = {};
  TooLarge = -1;

  Source Text(Input);
  MCTargetOptions Options;
  // Keep the labels that start with `.L` for the listing.
  Options.MCSaveTempLabels = true;
  std::unique_ptr<MCRegisterInfo> Registers(T->createMCRegInfo(TT));
  std::unique_ptr<MCAsmInfo> Info(T->createMCAsmInfo(*Registers, TT, Options));
  std::unique_ptr<MCInstrInfo> Names(T->createMCInstrInfo());
  std::unique_ptr<MCSubtargetInfo> Processor(T->createMCSubtargetInfo(TT, "", ""));
  MCContext Context(TT, *Info, *Registers, *Processor, &Text.Buffers);
  Context.setDiagnosticHandler([&](const SMDiagnostic &D, bool, const SourceMgr &,
                                   std::vector<const MDNode *> &) { Text.add(D); });
  std::unique_ptr<MCObjectFileInfo> Sections(T->createMCObjectFileInfo(Context, false));
  Context.setObjectFileInfo(Sections.get());

  SmallVector<char, 0> Object;
  raw_svector_ostream ObjectStream(Object);
  auto *Emitter = new Encoder(T->createMCCodeEmitter(*Names, Context), *Names, Context, Text);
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

  Current = &Text;
  Parser->Run(false, true);
  Current = nullptr;
  Emitter->Reading = false;
  std::vector<Placed> Places;
  if (!Text.failed()) Places = checkLayout(Asm, Context, Text);
  if (!Text.failed()) Streamer->finish();
  if (!Text.failed()) {
    Result = link(StringRef(Object.data(), Object.size()));
    auto Address = [&](const Placed &P) {
      return Result.Base[P.Fragment->getParent()->getName().str()] + Asm.getFragmentOffset(*P.Fragment) + P.Offset;
    };
    std::map<uint64_t, int> At;
    if (!Result.Failures.empty())
      for (const Placed &P : Places)
        if (P.At >= 0) At[Address(P)] = P.At;
    for (const Failure &F : Result.Failures) {
      auto Place = F.At ? At.find(*F.At) : At.end();
      SMLoc Loc;
      if (Place != At.end())
        Loc = SMLoc::getFromPointer(Text.Buffers.getMemoryBuffer(Text.Main)->getBufferStart() + Place->second);
      Text.Problems.push_back({Loc, SourceMgr::DK_Error, F.Text, "", 0});
    }
    for (const Placed &P : Emitter->Instructions)
      Code.insert(Code.end(), {uint32_t(Address(P)), uint32_t(P.At), uint32_t(P.Size)});
    // Where the bytes begin that align the code after them: no instruction of the text's.
    for (MCSection &Section : Asm)
      if (Section.isText())
        for (const MCFragment &F : Section)
          if (F.getKind() == MCFragment::FT_Align || F.getKind() == MCFragment::FT_PrefAlign)
            Code.insert(Code.end(), {uint32_t(Address({-1, &F, F.getFixedSize()})), uint32_t(-1), 0});
  }
  Answer = "{" + Result.Json + "\"instructions\":" + std::to_string(Code.size() / 3) + ',' + Text.problems() + '}';
}
} // namespace

// LLVM's MD5 is left out, as its file has terms of its own. One thing asks for it: a
// `.pseudoprobe` of an inlined function, which a compiler writes for a profiler.
MD5::MD5() = default;
void MD5::update(StringRef) {
  Answer = "{\"problems\":[{\"kind\":\"error\",\"text\":\"`.pseudoprobe` of an inlined function is not supported here\"}]}";
  __builtin_trap();
}
void MD5::final(MD5Result &) {}
// For a file on disk and for a listing, neither of which is made here.
void MD5::update(ArrayRef<uint8_t>) { __builtin_trap(); }
SmallString<32> MD5::MD5Result::digest() const { __builtin_trap(); }

#define EXPORT(type, name, parameters) \
  extern "C" __attribute__((export_name(#name))) type name parameters
/// Room for a text of `Size` bytes.
EXPORT(char *, room, (size_t Size)) {
  Input.resize(Size);
  return Input.data();
}
EXPORT(void, run, ()) { assemble(); }
EXPORT(const char *, answer, ()) { return Answer.data(); }
EXPORT(size_t, answerSize, ()) { return Answer.size(); }
EXPORT(const char *, file, ()) { return Result.File.data(); }
EXPORT(size_t, fileSize, ()) { return Result.File.size(); }
EXPORT(const uint32_t *, code, ()) { return Code.data(); }
EXPORT(const int *, tooLarge, ()) { return &TooLarge; }
