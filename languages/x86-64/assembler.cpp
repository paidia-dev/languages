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
#include "llvm/MC/MCELFStreamer.h"
#include "llvm/MC/MCExpr.h"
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
namespace llvm {
Target &getTheX86_64Target();
}

namespace {
/// The errors after which it stops: a text with thousands holds the caller for long.
constexpr unsigned MaxErrors = 300;
/// The most instructions, so that a repetition without an end has one.
constexpr size_t MaxInstructions = 2 << 20;
/// The most uses of macros and repetitions. Each makes a text, the time for one grows with their
/// number, and a repetition in a repetition may make them for hours without an instruction.
constexpr unsigned MaxUses = 20'000;
/// The most names behind the value of one: `.set b, a+a` doubles them, and LLVM walks them all.
constexpr uint64_t MaxNames = 4096;
/// The most digits of a number. LLVM's time for one grows with their third power.
constexpr unsigned MaxDigits = 1000;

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
  /// The line it is on, which a macro may have made.
  std::string Line;
};

/// The text, with the places of what macros and repetitions made of it.
struct Source {
  SourceMgr Buffers;
  unsigned Main;
  MCAsmParser *Parser = nullptr;
  std::vector<Problem> Problems;
  unsigned Errors = 0;
  /// Where the last problem is, and then what the parser names after it: the use of the macro or the
  /// repetition that holds this, and the one of what holds that.
  SMLoc Last;
  /// What filled a buffer: the use of a macro, or a repetition with so many lines.
  struct Origin {
    SMLoc Use;
    unsigned Lines = 0;
  };
  std::map<unsigned, Origin> Origins;

  explicit Source(StringRef Text)
      : Main(Buffers.AddNewSourceBuffer(MemoryBuffer::getMemBufferCopy(Text, "program"), SMLoc())) {
    Buffers.setDiagHandler([](const SMDiagnostic &D, void *S) { static_cast<Source *>(S)->add(D); }, this);
  }
  void add(const SMDiagnostic &D) {
    if (D.getKind() == SourceMgr::DK_Note) {
      // The empty one is `outer`'s.
      unsigned Buffer = D.getMessage().empty() ? Main : bufferOf(Last);
      Last = D.getLoc();
      if (bufferOf(Last) < Buffer) Origins.insert({Buffer, {Last, linesOf(Last)}});
      return;
    }
    Last = D.getLoc();
    // The parser has no other end than that of the text.
    if (D.getKind() == SourceMgr::DK_Error && ++Errors > MaxErrors) stop("\"more\":true,");
    Problems.push_back({D.getLoc(), D.getKind(), D.getMessage().str(), D.getLineContents().str()});
  }
  /// Answers with the problems so far.
  [[noreturn]] void stop(StringRef More = "") {
    Answer = ("{" + More + problems() + "}").str();
    __builtin_trap();
  }
  bool failed() const { return Errors > 0; }
  /// The buffer that holds `At`; that of the text if none does.
  unsigned bufferOf(SMLoc At) const {
    auto Holds = [&](unsigned Buffer) {
      const MemoryBuffer *B = Buffers.getMemoryBuffer(Buffer);
      return At.getPointer() >= B->getBufferStart() && At.getPointer() <= B->getBufferEnd();
    };
    if (!At.isValid() || Holds(Main)) return Main;
    unsigned Buffer = Buffers.getNumBuffers();
    while (Buffer > Main && !Holds(Buffer)) --Buffer;
    return Buffer;
  }
  /// A line of a buffer, from 1.
  StringRef line(unsigned Buffer, unsigned Number) {
    SMLoc From = Buffers.FindLocForLineAndColumn(Buffer, Number, 1);
    if (!From.isValid()) return {};
    const char *End = Buffers.getMemoryBuffer(Buffer)->getBufferEnd();
    return StringRef(From.getPointer(), End - From.getPointer()).take_until([](char C) { return C == '\n'; });
  }
  size_t column(SMLoc At, unsigned Buffer) { return Buffers.getLineAndColumn(At, Buffer).second - 1; }
  /// How many lines the repetition at `Use` has before its `.endr`; 0 for a macro.
  unsigned linesOf(SMLoc Use) {
    auto Repeats = [](StringRef Line) {
      return any_of(ArrayRef<StringRef>{".rept", ".rep", ".irp", ".irpc"}, [&](StringRef Name) {
        return Line.size() > Name.size() && Line.starts_with_insensitive(Name) && isSpace(Line[Name.size()]);
      });
    };
    unsigned Buffer = bufferOf(Use);
    if (!Use.isValid() || !Repeats(line(Buffer, Buffers.FindLineNumber(Use, Buffer)).substr(column(Use, Buffer))))
      return 0;
    unsigned First = Buffers.FindLineNumber(Use, Buffer) + 1, Depth = 1;
    for (unsigned Lines = 0; Lines < 1000; ++Lines) {
      StringRef Line = line(Buffer, First + Lines).trim();
      if (Repeats(Line)) ++Depth;
      if (Line.starts_with_insensitive(".endr") && !--Depth) return Lines;
    }
    return 0;
  }
  /// The place in the text that `At` comes from: in a repetition the line of it, if that reads the
  /// same or has a `\x` for what is put in; else the statement that filled the buffer.
  SMLoc outer(SMLoc At) {
    for (unsigned Buffer; (Buffer = bufferOf(At)) != Main;) {
      // The parser names all that it is in now.
      if (Parser && !Origins.count(Buffer)) Parser->Note(Parser->getTok().getLoc(), "");
      Origin From = Origins[Buffer];
      SMLoc Place = From.Use;
      if (From.Lines) {
        unsigned Number = Buffers.FindLineNumber(At, Buffer), Around = bufferOf(From.Use);
        StringRef Made = line(Buffer, Number);
        StringRef Line = line(Around, Buffers.FindLineNumber(From.Use, Around) + 1 + (Number - 1) % From.Lines);
        if (Line == Made) Place = SMLoc::getFromPointer(Line.data() + (At.getPointer() - Made.data()));
        else if (Line.contains('\\')) Place = SMLoc::getFromPointer(Line.ltrim().data());
      }
      At = Place;
    }
    return At;
  }
  /// How many bytes of the text stand before `At`, a place in it; -1 for none.
  int offset(SMLoc At) const {
    return At.isValid() ? int(At.getPointer() - Buffers.getMemoryBuffer(Main)->getBufferStart()) : -1;
  }
  /// The problems as JSON.
  std::string problems() {
    std::string Out = "\"problems\":[";
    ListSeparator Next(",");
    for (const Problem &P : Problems) {
      (Out += StringRef(Next)) += "{\"kind\":\"";
      Out += P.Kind == SourceMgr::DK_Error ? "error" : "warning";
      (Out += "\",\"text\":") += quoted(P.Text);
      SMLoc At = outer(P.At);
      if (At.isValid()) Out += ",\"at\":" + std::to_string(offset(At));
      if (!P.Line.empty() && (!At.isValid() || line(Main, Buffers.FindLineNumber(At, Main)) != P.Line))
        Out += ",\"line\":" + quoted(StringRef(P.Line).take_front(200));
      Out += '}';
    }
    return Out += ']';
  }
};

/// The text that is being read, and how many buffers of it were looked at.
Source *Current = nullptr;
unsigned Seen = 0;

/// The first number of more than `MaxDigits` digits in a buffer, outside of strings; or null. LLVM reads
/// one after a `#` too, which may name a file's line.
const char *longNumber(StringRef Text) {
  bool Quoted = false;
  unsigned Digits = 0;
  for (const char &C : Text) {
    if (C == '\n') Quoted = false;
    else if (C == '"' && (&C == Text.data() || (&C)[-1] != '\\')) Quoted = !Quoted;
    Digits = !Quoted && isDigit(C) ? Digits + 1 : 0;
    if (Digits > MaxDigits) return &C - MaxDigits;
  }
  return nullptr;
}

/// Looks at the buffers that are new, before LLVM reads them.
void lookAtBuffers() {
  Source &Text = *Current;
  unsigned Last = Text.Buffers.getNumBuffers();
  if (Seen == Last) return;
  // This may ask for memory itself.
  Current = nullptr;
  // The program is a text too.
  if (Last > MaxUses + 1) {
    TooLarge = Text.offset(Text.outer(Text.Parser->getTok().getLoc()));
    __builtin_trap();
  }
  while (Seen < Last)
    if (const char *At = longNumber(Text.Buffers.getMemoryBuffer(++Seen)->getBuffer())) {
      SMLoc Place = Text.outer(SMLoc::getFromPointer(At));
      Text.Problems.push_back({Place, SourceMgr::DK_Error, "a number of so many digits", ""});
      Text.stop();
    }
  Current = &Text;
}
} // namespace

/// Every `malloc` of the module (the linker's `--wrap`). LLVM does not look whether it got the room
/// for the text of a use: with none left it would read on in an empty one at address 0, which is no
/// fault here, and drop the rest of the program.
extern "C" void *__real_malloc(size_t Size);
extern "C" void *__wrap_malloc(size_t Size) {
  if (Current) lookAtBuffers();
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

std::string hex(uint64_t Number) { return "0x" + utohexstr(Number, true); }
/// A constant as it is written, with a sign.
std::string constant(int64_t Value) { return Value < 0 ? "-" + hex(-uint64_t(Value)) : hex(Value); }

/// LLVM's writer of the object file.
struct Streamer : MCELFStreamer {
  Source *Text = nullptr;
  /// How many names there are behind the value of each that has more than one.
  std::map<const MCSymbol *, uint64_t> Behind;
  using MCELFStreamer::emitFill;
  using MCELFStreamer::emitIntValue;
  using MCELFStreamer::MCELFStreamer;
  static MCStreamer *create(const Triple &, MCContext &Context, std::unique_ptr<MCAsmBackend> &&Backend,
                            std::unique_ptr<MCObjectWriter> &&Writer, std::unique_ptr<MCCodeEmitter> &&Emitter) {
    return new Streamer(Context, std::move(Backend), std::move(Writer), std::move(Emitter));
  }

  uint64_t names(const MCExpr &Value) const {
    if (auto *Two = dyn_cast<MCBinaryExpr>(&Value)) return names(*Two->getLHS()) + names(*Two->getRHS());
    if (auto *One = dyn_cast<MCUnaryExpr>(&Value)) return names(*One->getSubExpr());
    if (auto *Name = dyn_cast<MCSymbolRefExpr>(&Value)) {
      auto Known = Behind.find(&Name->getSymbol());
      return Known == Behind.end() ? 1 : Known->second;
    }
    return 1;
  }

  /// `len = . - msg` is a number where all between the two has its size, as for GNU's assembler. LLVM
  /// keeps it as the difference of two addresses, which its parser for Intel's operands takes for one.
  void emitAssignment(MCSymbol *Symbol, const MCExpr *Value) override {
    int64_t Number;
    if (Value->evaluateAsAbsolute(Number, getAssembler())) Value = MCConstantExpr::create(Number, getContext());
    else if (uint64_t Count = names(*Value); Count > MaxNames) {
      getContext().reportError(Value->getLoc(), "a value of too many names");
      Value = MCConstantExpr::create(0, getContext());
    } else if (Count > 1) Behind[Symbol] = Count;
    MCELFStreamer::emitAssignment(Symbol, Value);
  }

  /// Of a `.fill` with more than four bytes the rest is zeros. The parser says so, and passes it all.
  void emitFill(const MCExpr &Count, int64_t Size, int64_t Value, SMLoc At) override {
    MCELFStreamer::emitFill(Count, Size, Size > 4 ? int64_t(uint32_t(Value)) : Value, At);
  }

  /// Refuses a number of `.float` or `.double` that is too large for one: the parser makes it infinite.
  void emitIntValue(uint64_t Value, unsigned Size) override {
    if ((Size == 4 && (Value & ~0ull >> 33) == 0x7f800000) || (Size == 8 && (Value & ~0ull >> 1) == 0x7ffull << 52)) {
      SMLoc Next = Text->Parser->getTok().getLoc();
      unsigned Buffer = Text->bufferOf(Next);
      const char *Start = Text->Buffers.getMemoryBuffer(Buffer)->getBufferStart();
      StringRef Before = StringRef(Start, Next.getPointer() - Start).rtrim();
      StringRef Number = Before.substr(Before.find_last_of(" \t\n,;") + 1).ltrim("-+");
      bool Real = Number.find_first_of("eE.") != StringRef::npos || Number.size() > 20;
      if (Real && isDigit(Number[0]) && !Number.starts_with_insensitive("0x"))
        getContext().reportError(SMLoc::getFromPointer(Number.data()), "a number too large for its bytes");
    }
    MCELFStreamer::emitIntValue(Value, Size);
  }

  void emitValueImpl(const MCExpr *Value, unsigned Size, SMLoc At) override {
    // The parser knows now what macro this is in, and not when the address turns out to be too large.
    Text->outer(Value->getLoc());
    MCELFStreamer::emitValueImpl(Value, Size, At);
  }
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
  /// assembler, `~0x80` fits in a byte, and `0xfffffff0` in one that an instruction of 32 bits extends.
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
      StringRef Name = Names.getName(I.getOpcode());
      unsigned Whole = Name.contains("16") ? 16 : Name.contains("32") ? 32 : 0;
      if (Whole > Bits && isUIntN(Whole, Value) && isIntN(Bits, SignExtend64(Value, Whole))) continue;
      std::string Said = constant(Value) + " does not fit in " + std::to_string(Bits) + " bits";
      // LLVM takes a push of two bytes for `push $0x123456789`.
      if (Name.starts_with("PUSH")) Context.reportError(I.getLoc(), "a push of " + constant(Value));
      else
        Context.reportWarning(I.getLoc(),
                              Said + ": the instruction gets " + hex(Value & maskTrailingOnes<uint64_t>(Bits)));
    }
  }

  /// Says what LLVM reads otherwise than GNU's assembler, which refuses the first and takes the second
  /// as a number.
  void checkReading(const MCInst &I, ArrayRef<char> Bytes) const {
    // `shl %ebx, %eax`: a shift by 1 with a result of its own, of a processor with APX.
    while (!Bytes.empty() && is_contained({0x64, 0x65, 0x67}, uint8_t(Bytes[0]))) Bytes = Bytes.drop_front();
    if (Bytes.size() > 5 && uint8_t(Bytes[0]) == 0x62 && (Bytes[1] & 7) == 4 && (Bytes[4] & 0xFE) == 0xD0)
      Context.reportError(I.getLoc(), "a register as the count of a shift");
    // `mov ecx, len` with a length that is not known yet, as a jump in between may become longer.
    if (!Text.Parser->getAssemblerDialect()) return;
    ArrayRef<MCOperandInfo> Operands = Names.get(I.getOpcode()).operands();
    for (size_t K = 3; K + 1 < I.getNumOperands() && K < Operands.size(); ++K) {
      if (Operands[K].OperandType != MCOI::OPERAND_MEMORY || !I.getOperand(K).isExpr() || !I.getOperand(K - 3).isReg() ||
          I.getOperand(K - 3).getReg() || !I.getOperand(K - 1).isReg() || I.getOperand(K - 1).getReg())
        continue;
      if (const MCSymbol *Length = lengthIn(*I.getOperand(K).getExpr()))
        Context.reportError(I.getLoc(), "the length '" + Length->getName() + "' is not known here");
    }
  }
  /// A name in `Value` that stands for no address, but for the distance of two.
  static const MCSymbol *lengthIn(const MCExpr &Value) {
    if (auto *Two = dyn_cast<MCBinaryExpr>(&Value)) {
      const MCSymbol *Left = lengthIn(*Two->getLHS());
      return Left ? Left : lengthIn(*Two->getRHS());
    }
    if (auto *One = dyn_cast<MCUnaryExpr>(&Value)) return lengthIn(*One->getSubExpr());
    auto *Name = dyn_cast<MCSymbolRefExpr>(&Value);
    if (!Name || !Name->getSymbol().isVariable()) return nullptr;
    MCValue Known;
    const MCExpr *Meaning = Name->getSymbol().getVariableValue();
    bool Address = Meaning->evaluateAsRelocatable(Known, nullptr) && !Known.getSubSym();
    return Address ? nullptr : &Name->getSymbol();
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
    checkReading(I, ArrayRef(Bytes).drop_front(Before));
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
    Target &X86 = getTheX86_64Target();
    TargetRegistry::RegisterELFStreamer(X86, Streamer::create);
    return &X86;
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
  Context.setDiagnosticHandler([&](const SMDiagnostic &D, bool, const SourceMgr &, std::vector<const MDNode *> &) {
    // The parser knows now what macro this is in.
    Text.outer(D.getLoc());
    Text.add(D);
  });
  std::unique_ptr<MCObjectFileInfo> Sections(T->createMCObjectFileInfo(Context, false));
  Context.setObjectFileInfo(Sections.get());

  SmallVector<char, 0> Object;
  raw_svector_ostream ObjectStream(Object);
  auto *Emitter = new Encoder(T->createMCCodeEmitter(*Names, Context), *Names, Context, Text);
  MCAsmBackend *Backend = T->createMCAsmBackend(*Processor, *Registers, Options);
  std::unique_ptr<Streamer> Output(static_cast<Streamer *>(T->createMCObjectStreamer(
      TT, Context, std::unique_ptr<MCAsmBackend>(Backend), Backend->createObjectWriter(ObjectStream),
      std::unique_ptr<MCCodeEmitter>(Emitter), *Processor)));
  Output->Text = &Text;
  MCAssembler &Asm = Output->getAssembler();
  std::unique_ptr<MCAsmParser> Parser(createMCAsmParser(Text.Buffers, Context, *Output, *Info));
  std::unique_ptr<MCTargetAsmParser> TargetParser(T->createMCAsmParser(*Processor, *Parser, *Names));
  Parser->setTargetParser(*TargetParser);
  Text.Parser = Parser.get();
  Emitter->Streamer = Output.get();

  Seen = 0;
  Current = &Text;
  Parser->Run(false, true);
  Current = nullptr;
  Text.Parser = nullptr;
  Emitter->Reading = false;
  std::vector<Placed> Places;
  if (!Text.failed()) Places = checkLayout(Asm, Context, Text);
  if (!Text.failed()) Output->finish();
  if (!Text.failed()) {
    Result = link(Object);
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
      Text.Problems.push_back({Loc, SourceMgr::DK_Error, F.Text, ""});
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
