/**
 * What the LLVM IR package asks of LLVM's libraries, built to ir.wasm
 * (modules/languages/_llvm-ir/ir.nix) and called by reader.ts:
 *
 *   check      the text's errors, from LLVM's reader and its verifier, and what its lint says; the
 *              functions, their blocks and values, each with its type and place
 *   graph      each function's blocks and the branches between them
 *   prepare    the text for the compiler: with its own lines as debug information, for a program
 *              also with what the C library and the browser ask (see `Program')
 *   finish     a text that came out of `opt': without that debug information, and the line each
 *              of its lines comes from
 *   interpret  the program run by `llubi', LLVM's interpreter that knows undefined behaviour
 *
 * The caller writes the text where `text' says, calls one of these, and reads the answer, a JSON
 * text, at the address it returns; `size' is its length. Lines and columns count from 0, columns in
 * bytes. LLVM may end in a trap on a text it did not foresee: the caller then starts a new
 * instance, so nothing is kept here from one call to the next.
 */
#include "Context.h"
#include "layout.h"
#include "llvm/Analysis/AssumptionCache.h"
#include "llvm/Analysis/BasicAliasAnalysis.h"
#include "llvm/Analysis/Lint.h"
#include "llvm/Analysis/TargetLibraryInfo.h"
#include "llvm/Analysis/TargetTransformInfo.h"
#include "llvm/Analysis/ValueTracking.h"
#include "llvm/AsmParser/AsmParserContext.h"
#include "llvm/AsmParser/Parser.h"
#include "llvm/IR/CFG.h"
#include "llvm/IR/DIBuilder.h"
#include "llvm/IR/DebugInfo.h"
#include "llvm/IR/Dominators.h"
#include "llvm/IR/IRBuilder.h"
#include "llvm/IR/InlineAsm.h"
#include "llvm/IR/InstIterator.h"
#include "llvm/IR/IntrinsicInst.h"
#include "llvm/IR/Module.h"
#include "llvm/IR/ModuleSlotTracker.h"
#include "llvm/IR/PassInstrumentation.h"
#include "llvm/IR/Verifier.h"
#include "llvm/Support/JSON.h"
#include "llvm/Support/SourceMgr.h"
#include <array>
#include <map>
#include <set>
#include <unistd.h>

using namespace llvm;

/** What the text is called in debug information and in messages. */
static constexpr StringLiteral FileName = "main.ll";

/** The text of the call, and its answer. */
static std::string Text, Answer;
/** What LLVM writes to its error stream: its lint knows no other place. */
static std::string Said;

/** In place of the C library's, for `Said'. */
extern "C" ssize_t write(int, const void *Bytes, size_t Size) {
  Said.append(static_cast<const char *>(Bytes), Size);
  return Size;
}

static const char *answer(json::Value Value) {
  Answer = formatv("{0}", Value);
  return Answer.data();
}

template <typename T> static std::string printed(const T &Thing) {
  std::string Out;
  raw_string_ostream(Out) << Thing;
  return Out;
}

/**
 * The data layout of a text without one: its target's, and Linux's on x86-64 if it has no target.
 * LLVM's own default has 4 bytes between numbers of 8, which no system does.
 */
static std::optional<std::string> layoutOf(StringRef Target, StringRef Given) {
  if (!Given.empty())
    return std::nullopt;
  std::string Usual = Triple(Target).computeDataLayout();
  return Usual.empty() ? "e-m:e-i64:64-i128:128-f80:128-n8:16:32:64-S128" : Usual;
}

/** The module of a text, with the places of what is in it. */
struct Reading {
  LLVMContext Context;
  AsmParserContext Places;
  SMDiagnostic Error;
  std::unique_ptr<Module> M;

  /** `AsWritten': the module gets no data layout that the text has not. */
  explicit Reading(StringRef Text, bool AsWritten = false) {
    M = parseAssembly(
        MemoryBufferRef(Text, FileName), Error, Context, nullptr,
        [=](StringRef Target, StringRef Given) -> std::optional<std::string> {
          return AsWritten ? std::nullopt : layoutOf(Target, Given);
        },
        &Places);
  }

  FileLoc at(const Value *V) const {
    if (auto Range = Places.getInstructionOrArgumentLocation(V))
      return Range->Start;
    return {};
  }
};

static json::Array range(const FileLocRange &Range) {
  return json::Array{Range.Start.Line, Range.Start.Col, Range.End.Line, Range.End.Col};
}

static constexpr StringLiteral Target = "wasm32-unknown-wasip1";

static bool is64Bit(const Module &M) { return M.getDataLayout().getPointerSizeInBits() == 64; }

/* ------------------------------------------------------------------------------------- check */

static json::Object problem(StringRef Kind, FileLocRange Range, StringRef Message) {
  return json::Object{{"kind", Kind}, {"range", range(Range)}, {"message", Message.str()}};
}

/**
 * Puts `unreachable' in place of the body of the function around `Line', where the reader stopped,
 * so that the rest of the text is read too. Every line stays where it is.
 */
static bool withoutBody(std::string &Text, unsigned Line) {
  SmallVector<StringRef> Lines;
  StringRef(Text).split(Lines, '\n');
  if (Line >= Lines.size())
    return false;
  unsigned First = Line;
  while (!Lines[First].starts_with("define"))
    if (First-- == 0 || Lines[First].starts_with("}"))
      return false;
  while (First < Line && !Lines[First].rtrim().ends_with("{"))
    ++First;
  unsigned Last = Line;
  while (Last < Lines.size() && !Lines[Last].starts_with("}"))
    ++Last;
  if (First + 1 >= Last || Line == First || Last == Lines.size())
    return false;
  std::string Rest;
  for (auto [I, Text] : enumerate(Lines)) {
    if (I <= First || I >= Last)
      Rest += Text;
    else if (I == First + 1)
      Rest += "unreachable";
    if (I + 1 < Lines.size())
      Rest += '\n';
  }
  Text = std::move(Rest);
  return true;
}

/**
 * The messages in what the verifier or the lint wrote: each is a line, and after it the values it
 * is about, instructions with two spaces before them.
 */
static void messages(StringRef Out, const Reading &R, const Function *Within, StringRef Kind,
                     std::set<std::string> &Seen, json::Array &Problems) {
  // An instruction is known by the first line of its text.
  StringMap<const Instruction *> ByText;
  ModuleSlotTracker Slots(R.M.get());
  for (const Function &F : *R.M) {
    if (Within && Within != &F)
      continue;
    Slots.incorporateFunction(F);
    for (const Instruction &I : instructions(F)) {
      std::string Line;
      raw_string_ostream OS(Line);
      I.print(OS, Slots);
      ByText.try_emplace(StringRef(Line).split('\n').first, &I);
    }
  }
  auto IsValue = [](StringRef Line) {
    static constexpr StringLiteral Starts[] = {" ",     "]",      "ptr", "label ",  "void", "half",
                                               "float", "double", "!",   "metadata", "<",   "{",
                                               "[",     "%",      "@",   "x86_fp80", "fp128"};
    return any_of(Starts, [&](StringRef S) { return Line.starts_with(S); }) ||
           (Line.size() > 1 && Line[0] == 'i' && isDigit(Line[1]));
  };
  while (!Out.empty()) {
    auto [Message, Rest] = Out.split('\n');
    Out = Rest;
    std::optional<FileLocRange> Place;
    std::string Details;
    const Function *F = Within;
    while (!Out.empty() && IsValue(Out)) {
      StringRef Line;
      std::tie(Line, Out) = Out.split('\n');
      Details += "\n" + Line.trim().str();
      if (const Instruction *I = ByText.lookup(Line))
        Place = R.Places.getInstructionOrArgumentLocation(I);
      else if (!Place && Line.consume_front("ptr @"))
        if (const Function *Named = R.M->getFunction(Line))
          F = Named;
      if (!Place && Line.starts_with("label ") && F)
        for (const BasicBlock &BB : *F) {
          std::string Label;
          raw_string_ostream OS(Label);
          BB.printAsOperand(OS, true, Slots);
          if (Label == Line)
            if (auto Block = R.Places.getBlockLocation(&BB))
              Place = FileLocRange(Block->Start, Block->Start);
        }
    }
    if (Message.empty() || !Seen.insert((Message + Details).str()).second)
      continue;
    if (!Place && F)
      if (auto Whole = R.Places.getFunctionLocation(F))
        Place = FileLocRange(Whole->Start, Whole->Start);
    Problems.push_back(
        problem(Kind, Place.value_or(FileLocRange()), (Message + Details).str()));
  }
}

/** The part of a type that only another processor has, if there is one. */
static const Type *foreignPart(const Type *T) {
  if (T->isX86_FP80Ty() || T->isPPC_FP128Ty() || T->isX86_AMXTy() || T->isScalableTy())
    return T;
  for (const Type *Part : T->subtypes())
    if (const Type *Found = foreignPart(Part))
      return Found;
  return nullptr;
}

/** What the browser's WebAssembly cannot run, though it is right LLVM IR. */
static void foreign(const Reading &R, json::Array &Problems) {
  if (!R.M->getModuleInlineAsm().empty())
    Problems.push_back(problem("module asm", FileLocRange(), ""));
  std::set<const Type *> Named;
  auto Look = [&](const Type *T, const Value &V) {
    const Type *Found = foreignPart(T);
    if (Found && Named.insert(Found).second)
      Problems.push_back(problem("type", FileLocRange(R.at(&V), R.at(&V)), printed(*Found)));
  };
  for (const Function &F : *R.M)
    for (const Instruction &I : instructions(F)) {
      Look(I.getType(), I);
      for (const Value *Operand : I.operands())
        Look(Operand->getType(), I);
      const auto *Call = dyn_cast<CallBase>(&I);
      if (!Call)
        continue;
      FileLocRange Range = R.Places.getInstructionOrArgumentLocation(&I).value_or(FileLocRange());
      if (const auto *Asm = dyn_cast<InlineAsm>(Call->getCalledOperand())) {
        if (!Asm->getAsmString().empty())
          Problems.push_back(problem("asm", Range, Asm->getAsmString()));
      } else if (const Function *Callee = Call->getCalledFunction()) {
        StringRef Name = Callee->getName();
        if (Callee->isIntrinsic() && Intrinsic::isTargetIntrinsic(Callee->getIntrinsicID()) &&
            !Name.starts_with("llvm.wasm."))
          Problems.push_back(problem("intrinsic", Range, Name));
      }
    }
}

/** A function's arguments, blocks and values by the names they have in the text. */
static json::Object namesOf(const Reading &R, const Function &F, ModuleSlotTracker &Slots) {
  json::Array Values, Blocks;
  Slots.incorporateFunction(F);
  auto Name = [&](const Value &V) {
    std::string Out;
    raw_string_ostream OS(Out);
    V.printAsOperand(OS, false, Slots);
    return Out;
  };
  auto Add = [&](const Value &V) {
    FileLoc At = R.at(&V);
    Values.push_back(json::Array{Name(V), printed(*V.getType()), At.Line, At.Col});
  };
  for (const Argument &A : F.args())
    Add(A);
  for (const BasicBlock &BB : F) {
    if (auto Range = R.Places.getBlockLocation(&BB))
      Blocks.push_back(json::Array{Name(BB), Range->Start.Line, Range->Start.Col});
    for (const Instruction &I : BB)
      if (!I.getType()->isVoidTy())
        Add(I);
  }
  json::Object Out{{"name", Name(F)}, {"type", printed(*F.getFunctionType())}};
  if (auto Range = R.Places.getFunctionLocation(&F))
    Out["range"] = range(*Range);
  Out["values"] = std::move(Values);
  Out["blocks"] = std::move(Blocks);
  return Out;
}

/** Functions that mean something else to a text for a 64-bit Linux than they do here. */
static const StringLiteral Others[] = {
#define LP64(NAME, TYPE)
#define OTHER(NAME) #NAME,
#include "runtime/lp64.def"
};

/**
 * What a front end for a 64-bit processor makes of C's `va_arg' and of a call that gets a
 * `va_list': both know how that processor keeps one.
 */
static bool takesVariableArguments(const Instruction &I) {
  if (const auto *Member = dyn_cast<GetElementPtrInst>(&I)) {
    const auto *Type = dyn_cast<StructType>(Member->getSourceElementType());
    return Type && Type->hasName() && Type->getName().contains("struct.__va_list");
  }
  const auto *Call = dyn_cast<CallBase>(&I);
  const Function *F = Call ? Call->getCalledFunction() : nullptr;
  return F && F->isDeclaration() &&
         is_contained({"vprintf", "vfprintf", "vsprintf", "vsnprintf", "vscanf", "vsscanf"},
                      F->getName());
}

/** Whether a masked load or store has pointers as its values, not only as its addresses. */
static bool movesPointers(const CallBase &Call) {
  const bool Stores = Call.getType()->isVoidTy();
  const Type *Moved = Stores ? Call.getArgOperand(0)->getType() : Call.getType();
  return Moved->isPtrOrPtrVectorTy();
}

/** What a program that runs here cannot be, whatever its text says. */
static void system(const Reading &R, json::Array &Problems) {
  const DataLayout &Layout = R.M->getDataLayout();
  if (const unsigned Bits = Layout.getPointerSizeInBits(); Bits != 32 && Bits != 64)
    Problems.push_back(problem("pointers", FileLocRange(), utostr(Bits)));
  if (Layout.isBigEndian())
    Problems.push_back(problem("bytes", FileLocRange(), ""));
  if (!is64Bit(*R.M))
    return;
  for (StringRef Name : Others)
    if (const Function *F = R.M->getFunction(Name); F && F->isDeclaration() && !F->use_empty()) {
      const FileLocRange None;
      const auto *Call = dyn_cast<Instruction>(*F->user_begin());
      Problems.push_back(problem(
          "other", Call ? R.Places.getInstructionOrArgumentLocation(Call).value_or(None) : None,
          Name));
    }
  // `llvm.masked.load.v4p0' and its like, which layout.h does not write out.
  for (const Function &F : *R.M)
    if (F.getName().starts_with("llvm.masked.") && !F.use_empty())
      if (const auto *Call = dyn_cast<CallBase>(*F.user_begin()); Call && movesPointers(*Call))
        Problems.push_back(problem(
            "other", R.Places.getInstructionOrArgumentLocation(Call).value_or(FileLocRange()),
            F.getName()));
  for (const Function &F : *R.M)
    for (const Instruction &I : instructions(F))
      if (takesVariableArguments(I))
        return Problems.push_back(problem(
            "varargs", R.Places.getInstructionOrArgumentLocation(&I).value_or(FileLocRange()), ""));
}

/** LLVM's lint, with the analyses it asks for: its own `lintFunction' leaves two out. */
class Linter {
  FunctionAnalysisManager Analyses;

public:
  explicit Linter() {
    Analyses.registerPass([] { return PassInstrumentationAnalysis(); });
    Analyses.registerPass([] { return TargetIRAnalysis(); });
    Analyses.registerPass([] { return TargetLibraryAnalysis(); });
    Analyses.registerPass([] { return DominatorTreeAnalysis(); });
    Analyses.registerPass([] { return AssumptionAnalysis(); });
    Analyses.registerPass([] { return BasicAA(); });
    Analyses.registerPass([] {
      AAManager Aliases;
      Aliases.registerFunctionAnalysis<BasicAA>();
      return Aliases;
    });
  }
  StringRef run(Function &F) {
    Said.clear();
    LintPass(false).run(F, Analyses);
    errs().flush();
    return Said;
  }
};

static const char *check() {
  json::Array Problems;
  std::string Rest = Text;
  // An LLVMContext has no assignment: each attempt is a new reading.
  std::unique_ptr<Reading> R;
  for (unsigned Attempts = 0; Attempts < 20; ++Attempts) {
    R = std::make_unique<Reading>(Rest);
    if (R->M)
      break;
    const SMDiagnostic &Error = R->Error;
    FileLoc At(std::max(Error.getLineNo(), 1) - 1, std::max(Error.getColumnNo(), 0));
    Problems.push_back(problem("syntax", FileLocRange(At, At), Error.getMessage()));
    if (!withoutBody(Rest, At.Line))
      break;
  }
  if (!R->M)
    return answer(json::Object{{"problems", std::move(Problems)}});

  std::set<std::string> Seen;
  Linter Lint;
  for (Function &F : *R->M) {
    std::string Out;
    raw_string_ostream OS(Out);
    if (verifyFunction(F, &OS)) {
      messages(Out, *R, &F, "verifier", Seen, Problems);
      continue;
    }
    if (F.isDeclaration())
      continue;
    messages(Lint.run(F), *R, &F, "lint", Seen, Problems);
  }
  std::string Out;
  raw_string_ostream OS(Out);
  if (verifyModule(*R->M, &OS))
    messages(Out, *R, nullptr, "verifier", Seen, Problems);
  foreign(*R, Problems);
  system(*R, Problems);

  json::Array Functions, Globals;
  ModuleSlotTracker Slots(R->M.get());
  for (const Function &F : *R->M)
    Functions.push_back(namesOf(*R, F, Slots));
  for (const GlobalVariable &G : R->M->globals()) {
    std::string Name;
    raw_string_ostream OS(Name);
    G.printAsOperand(OS, false, Slots);
    Globals.push_back(json::Array{Name, printed(*G.getValueType())});
  }
  return answer(json::Object{{"problems", std::move(Problems)},
                             {"triple", R->M->getTargetTriple().str()},
                             {"pointer", R->M->getDataLayout().getPointerSizeInBits()},
                             {"functions", std::move(Functions)},
                             {"globals", std::move(Globals)}});
}

/* ------------------------------------------------------------------------------------- graph */

static const char *graph() {
  Reading R(Text);
  if (!R.M)
    return answer(nullptr);
  json::Array Functions;
  ModuleSlotTracker Slots(R.M.get());
  for (const Function &F : *R.M) {
    if (F.isDeclaration())
      continue;
    Slots.incorporateFunction(F);
    auto Name = [&](const Value &V) {
      std::string Out;
      raw_string_ostream OS(Out);
      V.printAsOperand(OS, false, Slots);
      return Out;
    };
    json::Array Nodes, Edges;
    for (const BasicBlock &BB : F) {
      auto Place = R.Places.getBlockLocation(&BB);
      Nodes.push_back(json::Object{{"id", Name(BB)}, {"range", range(Place.value_or(FileLocRange()))}});
      // The words of LLVM's own printer (`dot-cfg').
      const Instruction *End = BB.getTerminator();
      for (auto [I, To] : enumerate(successors(&BB))) {
        std::string Label;
        if (isa<CondBrInst>(End))
          Label = I == 0 ? "T" : "F";
        else if (const auto *Switch = dyn_cast<SwitchInst>(End))
          Label = I == 0 ? "default"
                         : printed(SwitchInst::ConstCaseIt::fromSuccessorIndex(Switch, I)
                                       ->getCaseValue()
                                       ->getValue());
        else if (isa<InvokeInst>(End))
          Label = I == 0 ? "normal" : "unwind";
        Edges.push_back(json::Object{{"from", Name(BB)}, {"to", Name(*To)}, {"label", Label}});
      }
    }
    Functions.push_back(json::Object{
        {"name", Name(F)}, {"nodes", std::move(Nodes)}, {"edges", std::move(Edges)}});
  }
  return answer(std::move(Functions));
}

/* ----------------------------------------------------------------------------------- prepare */

/** Whether the text brings debug information of its own, which then stays as it is. */
static bool hasDebugInfo(const Module &M) {
  if (!M.debug_compile_units().empty() || M.getNamedMetadata("llvm.dbg.cu"))
    return true;
  return any_of(M, [](const Function &F) {
    return F.getSubprogram() || any_of(instructions(F), [](const Instruction &I) {
             return bool(I.getDebugLoc());
           });
  });
}

/** Gives every instruction its line in the text. */
static void addLines(Reading &R) {
  Module &M = *R.M;
  if (hasDebugInfo(M))
    return;
  DIBuilder Builder(M);
  DIFile *File = Builder.createFile(FileName, "");
  Builder.createCompileUnit(DISourceLanguageName(dwarf::DW_LANG_C), File, "", false, "", 0, "",
                            DICompileUnit::LineTablesOnly);
  DISubroutineType *Type = Builder.createSubroutineType(Builder.getOrCreateTypeArray({}));
  for (Function &F : M) {
    if (F.isDeclaration())
      continue;
    unsigned Line = R.Places.getFunctionLocation(&F).value_or(FileLocRange()).Start.Line + 1;
    DISubprogram *Program = Builder.createFunction(File, F.getName(), "", File, Line, Type, Line,
                                                   DINode::FlagZero, DISubprogram::SPFlagDefinition);
    F.setSubprogram(Program);
    for (Instruction &I : instructions(F)) {
      FileLoc At = R.at(&I);
      I.setDebugLoc(DILocation::get(M.getContext(), At.Line + 1, At.Col + 1, Program));
    }
  }
  Builder.finalize();
  if (!M.getModuleFlag("Debug Info Version"))
    M.addModuleFlag(Module::Warning, "Debug Info Version", DEBUG_METADATA_VERSION);
}

/**
 * Why no program starts at the text's `main': "main", there is none; "form", its parameters are not
 * those C has for it, `argc', `argv' and the environment, or the first of them. Empty if one does.
 */
static StringRef noStart(const Module &M) {
  const Function *Main = M.getFunction("main");
  if (!Main || Main->isDeclaration())
    return "main";
  if (Main->arg_size() > 3)
    return "form";
  for (const Argument &A : Main->args())
    if (A.getArgNo() == 0 ? !A.getType()->isIntegerTy() : !A.getType()->isPointerTy())
      return "form";
  return "";
}

/** The functions of Linux's C library on a 64-bit machine that runtime/lp64.c stands in for. */
static const std::pair<StringLiteral, StringLiteral> LP64[] = {
#define LP64(NAME, TYPE) {#NAME, TYPE},
#include "runtime/lp64.def"
};

/**
 * Makes a program for this package's C library and the browser's WebAssembly of a module. Most
 * texts are written for a 64-bit Linux, as what clang writes there is: `size_t' and `long' are i64.
 */
class Program {
  Reading &R;
  Module &M;
  IRBuilder<> B;
  Type *I32 = B.getInt32Ty();
  PointerType *Ptr = B.getPtrTy();

  Constant *string(StringRef Of) { return B.CreateGlobalString(Of, "", 0, &M); }

  /** Before `I', ends the program with a message if `Bad' holds; without `Bad', always. */
  void stop(Instruction &I, Value *Bad, StringRef Message) {
    FileLoc At = R.at(&I);
    auto Report = [&] {
      FunctionCallee Stop =
          M.getOrInsertFunction("__playground_undefined", B.getVoidTy(), I32, I32, Ptr);
      B.CreateCall(Stop, {B.getInt32(At.Line + 1), B.getInt32(At.Col + 1), string(Message)});
    };
    if (!Bad) {
      B.SetInsertPoint(&I);
      return Report();
    }
    BasicBlock *Head = I.getParent();
    BasicBlock *Tail = Head->splitBasicBlock(I.getIterator());
    BasicBlock *End = BasicBlock::Create(M.getContext(), "", Head->getParent(), Tail);
    Head->getTerminator()->eraseFromParent();
    B.SetInsertPoint(Head);
    B.CreateCondBr(Bad, End, Tail);
    B.SetInsertPoint(End);
    Report();
    B.CreateUnreachable();
  }

  /** What ends a program on Linux, and would go on in silence or trap without a place here. */
  void checkMemory(Instruction &I, Value *Pointer, StringRef What) {
    const Value *Object = getUnderlyingObject(Pointer);
    if (isa<AllocaInst, GlobalVariable>(Object) || Pointer->getType()->getPointerAddressSpace())
      return;
    B.SetInsertPoint(&I);
    // A function's address here is its number in a table, not a place in memory.
    if (isa<Function>(Object))
      return stop(I, B.getTrue(), "an access to the code of a function, which has no address here");
    // The first page of a Linux process holds nothing; here lies the end of the stack.
    Value *Address = B.CreatePtrToInt(Pointer, I32);
    stop(I, B.CreateICmpULT(Address, B.getInt32(1024)), What);
  }
  void checkCall(CallBase &I) {
    Value *Callee = I.getCalledOperand();
    if (Callee->getType()->getPointerAddressSpace())
      return;
    B.SetInsertPoint(&I);
    stop(I, B.CreateIsNull(Callee), "a call of a null pointer");
  }
  void checkDivision(BinaryOperator &I) {
    auto *Type = dyn_cast<IntegerType>(I.getType());
    if (!Type)
      return;
    Value *Dividend = I.getOperand(0), *Divisor = I.getOperand(1);
    const auto *Known = dyn_cast<ConstantInt>(Divisor);
    if (!Known || Known->isZero()) {
      B.SetInsertPoint(&I);
      stop(I, B.CreateIsNull(Divisor), "a division by zero");
    }
    bool Signed = I.getOpcode() == Instruction::SDiv || I.getOpcode() == Instruction::SRem;
    if (Signed && Type->getBitWidth() > 1 && (!Known || Known->isMinusOne())) {
      B.SetInsertPoint(&I);
      Value *Least = B.getInt(APInt::getSignedMinValue(Type->getBitWidth()));
      stop(I,
           B.CreateAnd(B.CreateICmpEQ(Dividend, Least),
                       B.CreateICmpEQ(Divisor, Constant::getAllOnesValue(Type))),
           "a division whose result does not fit the type");
    }
  }
  void addChecks() {
    SmallVector<Instruction *> All;
    for (Function &F : M)
      for (Instruction &I : instructions(F))
        All.push_back(&I);
    for (Instruction *I : All) {
      if (auto *Load = dyn_cast<LoadInst>(I))
        checkMemory(*I, Load->getPointerOperand(), "a load through a null pointer");
      else if (auto *Store = dyn_cast<StoreInst>(I))
        checkMemory(*I, Store->getPointerOperand(), "a store through a null pointer");
      else if (I->isIntDivRem())
        checkDivision(cast<BinaryOperator>(*I));
      else if (isa<UnreachableInst>(I))
        stop(*I, nullptr, "`unreachable` was reached");
      else if (auto *Call = dyn_cast<CallBase>(I); Call && Call->isIndirectCall())
        checkCall(*Call);
    }
  }

  /** `printf' and its like: before the format, a letter for the type of each value after it. */
  void describeValues(Function &F, StringRef Name) {
    // The parameters before the values: up to the format. A declaration may lack the `...'.
    const unsigned Fixed = Name == "printf" ? 1 : Name == "snprintf" ? 3 : 2;
    if (F.arg_size() < Fixed || (F.isVarArg() && F.arg_size() > Fixed) ||
        !(F.getReturnType()->isIntegerTy(32) || F.getReturnType()->isVoidTy()))
      return;
    SmallVector<Type *> Parameters{Ptr};
    for (unsigned I = 0; I < Fixed; ++I) {
      Type *T = F.getFunctionType()->getParamType(I);
      const bool Room = Name == "snprintf" && I == 1, Number = Room || (Name == "dprintf" && I == 0);
      if (Number ? !T->isIntegerTy() : T != Ptr)
        return;
      Parameters.push_back(Room ? B.getInt64Ty() : T);
    }
    FunctionCallee New = M.getOrInsertFunction(("__lp64_" + Name).str(),
                                               FunctionType::get(I32, Parameters, true));
    for (User *U : make_early_inc_range(F.users())) {
      auto *Call = dyn_cast<CallInst>(U);
      if (!Call || Call->getCalledOperand() != &F || Call->isMustTailCall())
        continue;
      B.SetInsertPoint(Call);
      std::string Types;
      SmallVector<Value *> Arguments{nullptr};
      for (auto [I, Argument] : enumerate(Call->args())) {
        Value *V = Argument;
        Type *T = V->getType();
        if (I >= Fixed) {
          if (T->isIntegerTy() && T->getIntegerBitWidth() < 32)
            V = B.CreateZExt(V, I32);
          else if (T->isHalfTy() || T->isFloatTy())
            V = B.CreateFPExt(V, B.getDoubleTy());
          T = V->getType();
          Types += T->isIntegerTy(32)   ? 'i'
                   : T->isIntegerTy(64) ? 'l'
                   : T->isDoubleTy()    ? 'd'
                   : T->isFP128Ty()     ? 'L'
                   : T->isPointerTy()   ? 'p'
                                        : '?';
        } else if (Parameters[I + 1] != T)
          V = B.CreateZExtOrTrunc(V, Parameters[I + 1]);
        Arguments.push_back(V);
      }
      Arguments[0] = string(Types);
      CallInst *Replaced = B.CreateCall(New, Arguments);
      Replaced->setDebugLoc(Call->getDebugLoc());
      if (!Call->getType()->isVoidTy()) {
        Replaced->takeName(Call);
        Call->replaceAllUsesWith(Replaced);
      }
      Call->eraseFromParent();
    }
  }

  void useLibrary() {
    static constexpr StringLiteral Printing[] = {"printf", "fprintf", "sprintf", "snprintf",
                                                 "dprintf"};
    bool Wide = is64Bit(M);
    for (Function &F : make_early_inc_range(M)) {
      if (!F.isDeclaration() || F.isIntrinsic())
        continue;
      std::string Name = F.getName().str(), Type = printed(*F.getFunctionType());
      // Linux's names for C's `setjmp', which a pass looks for by that name.
      if (Name == "_setjmp" && !M.getFunction("setjmp"))
        F.setName("setjmp");
      else if (is_contained(Printing, Name))
        describeValues(F, Name);
      else if (Wide)
        for (auto [Known, KnownType] : LP64)
          if (Known == Name && KnownType == Type)
            F.setName("__lp64_" + Name);
    }
    if (Function *Error = M.getFunction("__lp64___errno_location"))
      readErrors(*Error);
  }

  /**
   * `errno' has Linux's number once its place is asked for (runtime/lp64.c). There the place is
   * always the same, so an optimized text asks once and reads it later: here, before each reading.
   */
  void readErrors(Function &Error) {
    Error.removeFnAttr(Attribute::Memory);
    SmallVector<LoadInst *> Loads;
    for (User *Call : Error.users())
      for (User *Use : Call->users())
        if (auto *Load = dyn_cast<LoadInst>(Use); Load && isa<CallInst>(Call))
          Loads.push_back(Load);
    for (LoadInst *Load : Loads) {
      B.SetInsertPoint(Load);
      Load->setOperand(0, B.CreateCall(&Error));
    }
  }

  /**
   * A `main' of one of the forms clang gives it for WebAssembly, which calls the text's: with a
   * result that is an int, and the arguments as the text's layout has them, each pointer 8 bytes
   * after the last.
   */
  void nameMain() {
    if (!noStart(M).empty())
      return;
    Function *Main = M.getFunction("main");
    const size_t Count = Main->arg_size();
    Main->setName("main.text");
    SmallVector<Type *> Types;
    if (Count > 0)
      Types = {I32, Ptr};
    if (Count == 3)
      Types.push_back(Ptr);
    Function *Outer = Function::Create(
        FunctionType::get(I32, Types, false), GlobalValue::ExternalLinkage,
        Count == 3 ? "main" : Count > 0 ? "__main_argc_argv" : "__main_void", M);
    B.SetInsertPoint(BasicBlock::Create(M.getContext(), "", Outer));
    SmallVector<Value *> Arguments;
    for (Argument &Inner : Main->args()) {
      Value *Given = Outer->getArg(Inner.getArgNo());
      if (Inner.getArgNo() == 0)
        Given = B.CreateSExtOrTrunc(Given, Inner.getType());
      else if (is64Bit(M))
        Given = B.CreateCall(M.getOrInsertFunction("__lp64_strings", Ptr, Ptr), Given);
      Arguments.push_back(Given);
    }
    CallInst *Result = B.CreateCall(Main, Arguments);
    Result->setCallingConv(Main->getCallingConv());
    bool Integer = Result->getType()->isIntegerTy();
    B.CreateRet(Integer ? B.CreateZExtOrTrunc(Result, I32) : B.getInt32(0));
    Main->setLinkage(GlobalValue::InternalLinkage);
  }

  /** The C library keeps its own functions, whatever the text calls its. */
  void keepApart() {
    for (GlobalObject &G : M.global_objects())
      if (!G.isDeclaration() && !G.hasLocalLinkage() && !G.hasAppendingLinkage() &&
          !G.getName().starts_with("__main_") && G.getName() != "main") {
        G.setComdat(nullptr);
        G.setVisibility(GlobalValue::DefaultVisibility);
        G.setLinkage(GlobalValue::InternalLinkage);
      }
  }

public:
  explicit Program(Reading &R) : R(R), M(*R.M), B(M.getContext()) {}

  void make() {
    addChecks();
    useLibrary();
    keepApart();
    nameMain();
  }
};

/** Another processor's names in a module that is compiled for WebAssembly. */
static void forWebAssembly(Module &M) {
  const DataLayout Here(Triple(Target).computeDataLayout());
  if (M.getDataLayout() != Here)
    Layout(M, Here).writeOut();
  M.setTargetTriple(Triple(Target));
  M.setDataLayout(Here);
  // What a function may use beside the processor's own: `musttail' is WebAssembly's tail call, and
  // a jump out of a call its exception.
  const bool Jumps = M.getFunction("setjmp") || M.getFunction("longjmp");
  for (Function &F : M) {
    for (StringRef Name : {"target-cpu", "target-features", "tune-cpu", "probe-stack",
                           "stack-protector-buffer-size"})
      F.removeFnAttr(Name);
    F.addFnAttr("target-features",
                Jumps ? "+tail-call,+exception-handling,+reference-types" : "+tail-call");
  }
}

/**
 * `What' begins with "opt", for LLVM's passes; "listing", for WebAssembly to read; "run", for a
 * program. With "size" after it, every function asks for little code: LLVM has no level for that.
 */
static const char *prepare(StringRef What) {
  auto [For, Size] = What.split(' ');
  Reading R(Text, For == "opt");
  if (!R.M)
    return answer(nullptr);
  if (Size == "size")
    for (Function &F : *R.M)
      if (!F.isDeclaration() && !F.hasOptNone())
        F.addFnAttr(Attribute::OptimizeForSize);
  const bool Wide = is64Bit(*R.M);
  const std::string NoStart = noStart(*R.M).str();
  // In WebAssembly nobody reads the text's own debug information: its lines are of another source.
  if (For == "listing")
    StripDebugInfo(*R.M);
  if (For != "run")
    addLines(R);
  else
    Program(R).make();
  if (For != "opt")
    forWebAssembly(*R.M);
  return answer(json::Object{{"text", printed(*R.M)}, {"wide", Wide}, {"noStart", NoStart}});
}

/* ------------------------------------------------------------------------------------ finish */

static const char *finish() {
  Reading R(Text, true);
  if (!R.M)
    return answer(json::Object{{"error", R.Error.getMessage()}});
  Module &M = *R.M;
  // Debug information that the text brought is the reader's, and its lines are of another source.
  if (none_of(M.debug_compile_units(),
              [](const DICompileUnit *Unit) { return Unit->getFilename() == FileName; }))
    return answer(json::Object{{"text", printed(M)}, {"mappings", json::Array()}});
  // Of an instruction, the line in the text; for one that was inlined, the callee's.
  std::vector<unsigned> Lines;
  for (Function &F : M) {
    if (F.isDeclaration())
      continue;
    Lines.push_back(F.getSubprogram() ? F.getSubprogram()->getLine() : 0);
    for (Instruction &I : instructions(F))
      Lines.push_back(I.getDebugLoc() ? I.getDebugLoc().getLine() : 0);
  }
  StripDebugInfo(M);
  // `Debug Info Version' alone says nothing of a module without debug information.
  if (NamedMDNode *Flags = M.getModuleFlagsMetadata()) {
    SmallVector<MDNode *> Others;
    for (MDNode *Flag : Flags->operands())
      if (cast<MDString>(Flag->getOperand(1))->getString() != "Debug Info Version")
        Others.push_back(Flag);
    Flags->clearOperands();
    for (MDNode *Flag : Others)
      Flags->addOperand(Flag);
    if (Others.empty())
      Flags->eraseFromParent();
  }
  std::string Out = printed(M);
  Reading Again(Out, true);
  json::Array Mappings;
  if (Again.M) {
    size_t Next = 0;
    auto Add = [&](std::optional<FileLocRange> Range) {
      if (Next < Lines.size() && Lines[Next] && Range)
        Mappings.push_back(json::Array{Range->Start.Line, Range->End.Line, Lines[Next] - 1});
      ++Next;
    };
    for (Function &F : *Again.M) {
      if (F.isDeclaration())
        continue;
      auto Whole = Again.Places.getFunctionLocation(&F);
      Add(Whole ? std::optional(FileLocRange(Whole->Start, Whole->Start)) : std::nullopt);
      for (Instruction &I : instructions(F))
        Add(Again.Places.getInstructionOrArgumentLocation(&I));
    }
  }
  return answer(json::Object{{"text", std::move(Out)}, {"mappings", std::move(Mappings)}});
}

/* --------------------------------------------------------------------------------- interpret */

/** Marks what is not the text's own. */
static constexpr StringLiteral OfLibrary = "library";

/** The functions the interpreter gets from runtime/interpreter.def: name, type and body. */
static const std::array<StringLiteral, 3> Library[] = {
#define IR(NAME, TYPE, BODY) {#NAME, TYPE, BODY},
#include "runtime/interpreter.def"
};

/** Defines the functions of the C library that the text declares, with `Input' to be read. */
static void addLibrary(Module &M, StringRef Input) {
  const std::string Size = is64Bit(M) ? "i64" : "i32";
  auto Sized = [&](StringRef Text) {
    std::string Out = Text.str();
    for (size_t At; (At = Out.find("size_t")) != std::string::npos;)
      Out.replace(At, 6, Size);
    return Out;
  };
  SmallVector<std::pair<Function *, StringRef>> Declared;
  std::string Text;
  for (auto [Name, Type, Body] : Library) {
    Function *F = M.getFunction(Name);
    if (!F || !F->isDeclaration() || printed(*F->getFunctionType()) != Sized(Type))
      continue;
    Declared.push_back({F, Name});
    F->setName("");
    Text += "define internal " + Sized(Body) + "\n";
  }
  if (Declared.empty())
    return;
  // The parser takes no reference to what the module has, so these come in the same text.
  Text += "@.input.at = internal global i64 0\n@.input.size = internal constant i64 " +
          utostr(Input.size()) + "\n@.input = internal constant [" + utostr(Input.size()) +
          " x i8] c\"";
  for (uint8_t C : Input)
    Text += {'\\', hexdigit(C >> 4), hexdigit(C & 15)};
  Text += "\"\n";
  SMDiagnostic Error;
  if (parseAssemblyInto(MemoryBufferRef(Text, "library"), &M, nullptr, Error))
    report_fatal_error(Error.getMessage());
  for (auto [F, Name] : Declared) {
    Function *Defined = M.getFunction(Name);
    Defined->addFnAttr(OfLibrary);
    F->replaceAllUsesWith(Defined);
    F->eraseFromParent();
  }
}

/** Keeps what the program printed and the last steps it took. */
class Recorder : public ubi::EventHandler {
  Reading &R;
  ModuleSlotTracker Slots;

public:
  std::string Printed, Message, Kind;
  json::Array First;
  std::vector<json::Array> Last;
  /** All steps; those in functions of the library, which are not shown; those after `First'. */
  uint64_t Steps = 0, Hidden = 0, Later = 0;
  /** It printed more than is kept. */
  bool Full = false;
  /** The last instruction of the text's own. */
  const Instruction *At = nullptr;
  /** How many it may take. LLVM's own limit leaves out what a jump does. */
  const uint64_t MostSteps;

  static constexpr size_t FirstSteps = 150, LastSteps = 50, MostPrinted = 1 << 20;

  explicit Recorder(Reading &R, uint64_t MostSteps)
      : R(R), Slots(R.M.get()), MostSteps(MostSteps) {}

  /** False, which ends the program, at the limit. */
  bool add(const Instruction &I, StringRef Value) {
    if (!I.getFunction()->hasFnAttribute(OfLibrary))
      At = &I;
    if (Steps == MostSteps || Full) {
      Kind = Full ? "printed" : "steps";
      return false;
    }
    if (I.getFunction()->hasFnAttribute(OfLibrary)) {
      ++Hidden;
      return ++Steps;
    }
    ++Steps;
    if (First.size() < FirstSteps)
      First.push_back(row(I, Value));
    else {
      if (Last.size() < LastSteps)
        Last.emplace_back();
      Last[Later++ % LastSteps] = row(I, Value);
    }
    return true;
  }
  json::Array row(const Instruction &I, StringRef Value) {
    return json::Array{Steps, R.at(&I).Line, I.getFunction()->getName(), Value.str()};
  }
  json::Array last() {
    json::Array Out;
    for (size_t I = 0; I < Last.size(); ++I)
      Out.push_back(std::move(Last[Later > LastSteps ? (Later + I) % LastSteps : I]));
    return Out;
  }

  bool onInstructionExecuted(Instruction &I, const ubi::AnyValue &Result) override {
    return add(I, Result.isNone() ? "" : printed(Result));
  }
  bool onBBJump(Instruction &I, BasicBlock &To) override {
    std::string Out = "to ";
    raw_string_ostream OS(Out);
    Slots.incorporateFunction(*To.getParent());
    To.printAsOperand(OS, false, Slots);
    return add(I, Out);
  }
  bool onFunctionEntry(Function &F, ArrayRef<ubi::AnyValue> Args, CallBase *Site) override {
    if (Site) {
      std::string Out = "calls @" + F.getName().str() + "(";
      for (auto [I, Arg] : enumerate(Args))
        Out += (I ? ", " : "") + printed(Arg);
      add(*Site, Out + ")");
    }
    if (F.hasFnAttribute(OfLibrary) && F.getName() == "putchar" && Args[0].isInteger())
      return onPrint(std::string(1, char(Args[0].asInteger().extractBitsAsZExtValue(8, 0))));
    return true;
  }
  void onImmediateUB(StringRef Text) override {
    Kind = "undefined";
    Message = Text;
  }
  void onError(StringRef Text) override {
    Kind = "error";
    Message = Text;
  }
  void onUnrecognizedInstruction(Instruction &I) override {
    Kind = "unknown";
    At = &I;
    const auto *Call = dyn_cast<CallBase>(&I);
    const Function *F = Call ? Call->getCalledFunction() : nullptr;
    Message = F ? "@" + F->getName().str() + "` of the type `" + printed(*F->getFunctionType())
                : I.getOpcodeName();
  }
  bool onPrint(StringRef Text) override {
    // Some callers go on whatever this answers: the next step is the last.
    Full |= Printed.size() + Text.size() > MostPrinted;
    if (!Full)
      Printed += Text;
    return !Full;
  }
};

/**
 * What `main' is called with, as on Linux: `argc', `argv' and an empty environment (after LLVM's own
 * tools/llubi/llubi.cpp).
 */
static bool arguments(ubi::Context &Context, Function &Main, ArrayRef<std::string> Argv,
                      SmallVectorImpl<ubi::AnyValue> &Out) {
  const size_t Count = Main.arg_size();
  if (Count > 0)
    Out.push_back(
        ubi::AnyValue(APInt(64, Argv.size()).zextOrTrunc(Main.getArg(0)->getType()->getIntegerBitWidth())));
  if (Count < 2)
    return true;
  Type *Ptr = PointerType::getUnqual(Context.getContext());
  auto Room = [&](uint64_t Size) {
    return Context.allocate(Size, 8, "argv", 0, ubi::MemInitKind::Zeroed,
                            ubi::MemAllocKind::Global);
  };
  uint32_t Size = Context.getDataLayout().getPointerSize();
  auto Pointers = Room(Size * (Argv.size() + 1));
  if (!Pointers)
    return false;
  for (auto [I, Argument] : enumerate(Argv)) {
    auto String = Room(Argument.size() + 1);
    if (!String)
      return false;
    Context.storeRawBytes(*String, 0, Argument.data(), Argument.size());
    Context.store(*Pointers, I * Size, Context.deriveFromMemoryObject(String), Ptr);
  }
  Out.push_back(Context.deriveFromMemoryObject(Pointers));
  if (Count == 2)
    return true;
  auto Environment = Room(Size);
  if (!Environment)
    return false;
  Out.push_back(Context.deriveFromMemoryObject(Environment));
  return true;
}

/**
 * `Options' is `{ argv: string[], stdin: string, steps: number, memory: number, depth: number }'.
 */
static const char *interpret(const json::Object &Options) {
  Reading R(Text);
  if (!R.M)
    return answer(nullptr);
  if (StringRef Why = noStart(*R.M); !Why.empty())
    return answer(json::Object{{"kind", Why}});
  Function *Main = R.M->getFunction("main");
  std::vector<std::string> Argv;
  if (const json::Array *All = Options.getArray("argv"))
    for (const json::Value &Argument : *All)
      Argv.push_back(Argument.getAsString().value_or("").str());

  addLibrary(*R.M, Options.getString("stdin").value_or(""));

  ubi::Context Context(*R.M, &R.Places);
  Context.setMemoryLimit(Options.getInteger("memory").value_or(0));
  Context.setMaxStackDepth(Options.getInteger("depth").value_or(0));
  Context.setFusedMultiplyAdd(true);
  Context.reseed(0);
  SmallVector<ubi::AnyValue> Arguments;
  if (!Context.initGlobalValues() || !arguments(Context, *Main, Argv, Arguments))
    return answer(json::Object{{"kind", "memory"}});

  Recorder Record(R, Options.getInteger("steps").value_or(1000000));
  ubi::AnyValue Result;
  Said.clear();
  ubi::ProgramExitInfo Exit = Context.runFunction(*Main, Arguments, Result, Record);
  errs().flush();
  using Kinds = ubi::ProgramExitInfo::ProgramExitKind;
  std::string Kind = Record.Kind;
  int64_t Status = Exit.ExitCode & 0xff;
  if (Exit.Kind == Kinds::Aborted || Exit.Kind == Kinds::Terminated)
    Kind = "aborted";
  else if (Exit.Kind != Kinds::Failed) {
    Kind = "ended";
    if (Exit.Kind == Kinds::Returned) {
      Status = 0;
      if (Result.isPoison())
        Kind = "poison";
      else if (Result.isInteger())
        Status = Result.asInteger().extractBitsAsZExtValue(
            std::min(Result.asInteger().getBitWidth(), 8u), 0);
    }
  }
  // The stack at a failure is in LLVM's words: "#0   br i1 %c, … at @main main.ll:10".
  return answer(json::Object{{"kind", Kind},
                             {"line", Record.At ? R.at(Record.At).Line : 0},
                             {"status", Status},
                             {"message", Record.Message},
                             {"stack", Said},
                             {"printed", json::fixUTF8(Record.Printed)},
                             {"steps", Record.Steps},
                             {"hidden", Record.Hidden},
                             {"first", std::move(Record.First)},
                             {"last", Record.last()}});
}

/* ----------------------------------------------------------------------------------- exports */

#define EXPORT(NAME) extern "C" __attribute__((export_name(#NAME), visibility("default")))

/** Room for a text of `Size' bytes. */
EXPORT(text) char *textAt(size_t Size) {
  Text.assign(Size, '\0');
  return Text.data();
}
EXPORT(size) size_t sizeOfAnswer() { return Answer.size(); }
/** Runs `Call', "check" or `prepare run'; an interpreter's options follow it. */
EXPORT(call) const char *call(const char *What, size_t Size) {
  auto [Name, Rest] = StringRef(What, Size).split(' ');
  if (Name == "check")
    return check();
  if (Name == "graph")
    return graph();
  if (Name == "prepare")
    return prepare(Rest);
  if (Name == "finish")
    return finish();
  Expected<json::Value> Options = json::parse(Rest);
  if (!Options || !Options->getAsObject())
    return answer(nullptr);
  return interpret(*Options->getAsObject());
}
/** Room for the name of a call. */
EXPORT(room) char *room(size_t Size) {
  static std::string Room;
  Room.assign(Size, '\0');
  return Room.data();
}
