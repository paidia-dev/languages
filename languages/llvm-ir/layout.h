/**
 * Keeps the memory of a program laid out as its text says, whatever LLVM's WebAssembly has.
 *
 * Most texts are for a 64-bit system, and a front end writes what it knows of one into them as
 * numbers: `qsort' gets the 24 bytes of a structure, `memcpy' its size, a member is so many bytes
 * from its start. On WebAssembly a pointer has 4 bytes, the same structure another size, and the
 * program would read the wrong place without a word. So before the module gets WebAssembly's data
 * layout, all that depends on the text's own is written out with it: an address is computed in
 * bytes, a variable is so many bytes, and a pointer takes the 8 bytes it has there, its upper half
 * zero. What is left has the same meaning in both layouts.
 */
#pragma once

#include "llvm/Analysis/ConstantFolding.h"
#include "llvm/Analysis/Utils/Local.h"
#include "llvm/IR/IRBuilder.h"
#include "llvm/IR/InstIterator.h"
#include "llvm/IR/Module.h"

class Layout {
  llvm::Module &M;
  const llvm::DataLayout There, Here;
  llvm::IRBuilder<> B;

  /** Whether a pointer takes more bytes there. */
  const bool Wide;

  /** Whether a value of the type lies in memory otherwise there, or has a pointer in it. */
  bool differ(llvm::Type *T) const {
    using namespace llvm;
    if (T->isPtrOrPtrVectorTy())
      return Wide;
    if (auto *Array = dyn_cast<ArrayType>(T))
      return differ(Array->getElementType()) || !sameSize(T);
    if (auto *Struct = dyn_cast<StructType>(T); Struct && T->isSized()) {
      const StructLayout *A = There.getStructLayout(Struct), *Z = Here.getStructLayout(Struct);
      for (unsigned I = 0; I < Struct->getNumElements(); ++I)
        if (A->getElementOffset(I) != Z->getElementOffset(I) || differ(Struct->getElementType(I)))
          return true;
      return !sameSize(T);
    }
    return !sameSize(T);
  }
  bool sameSize(llvm::Type *T) const {
    return !T->isSized() || There.getTypeAllocSize(T) == Here.getTypeAllocSize(T);
  }
  llvm::Type *bytes(llvm::Type *T) {
    return llvm::ArrayType::get(B.getInt8Ty(), There.getTypeAllocSize(T).getFixedValue());
  }
  /** The numbers that hold a pointer, or a vector of them, in memory there. */
  llvm::Type *numbers(llvm::Type *T) { return There.getIntPtrType(T); }

  /** Calls `Each' for each part of a type that is no structure or array, with its place. */
  template <typename F>
  void parts(llvm::Type *T, uint64_t At, llvm::SmallVector<unsigned> &Path, F Each) const {
    using namespace llvm;
    auto Part = [&](unsigned I, Type *Of, uint64_t Offset) {
      Path.push_back(I);
      parts(Of, At + Offset, Path, Each);
      Path.pop_back();
    };
    if (auto *Struct = dyn_cast<StructType>(T))
      for (unsigned I = 0; I < Struct->getNumElements(); ++I)
        Part(I, Struct->getElementType(I), There.getStructLayout(Struct)->getElementOffset(I));
    else if (auto *Array = dyn_cast<ArrayType>(T); Array && differ(T))
      for (unsigned I = 0; I < Array->getNumElements(); ++I)
        Part(I, Array->getElementType(), I * There.getTypeAllocSize(Array->getElementType()));
    else
      Each(T, At);
  }

  void store(llvm::StoreInst &I) {
    using namespace llvm;
    Value *Whole = I.getValueOperand();
    if (!differ(Whole->getType()) || I.isAtomic())
      return;
    B.SetInsertPoint(&I);
    SmallVector<unsigned> Path;
    parts(Whole->getType(), 0, Path, [&](Type *T, uint64_t At) {
      Value *Part = Path.empty() ? Whole : B.CreateExtractValue(Whole, Path);
      if (Wide && T->isPtrOrPtrVectorTy())
        Part = B.CreatePtrToInt(Part, numbers(T));
      B.CreateAlignedStore(Part, B.CreateConstGEP1_64(B.getInt8Ty(), I.getPointerOperand(), At),
                           commonAlignment(I.getAlign(), At), I.isVolatile());
    });
    I.eraseFromParent();
  }
  void load(llvm::LoadInst &I) {
    using namespace llvm;
    // A pointer alone is in the lower half of its bytes.
    if (!differ(I.getType()) || I.getType()->isPointerTy() || I.isAtomic())
      return;
    B.SetInsertPoint(&I);
    Value *Whole = PoisonValue::get(I.getType());
    SmallVector<unsigned> Path;
    parts(I.getType(), 0, Path, [&](Type *T, uint64_t At) {
      const bool Pointers = Wide && T->isPtrOrPtrVectorTy();
      Value *Part = B.CreateAlignedLoad(
          Pointers ? numbers(T) : T,
          B.CreateConstGEP1_64(B.getInt8Ty(), I.getPointerOperand(), At),
          commonAlignment(I.getAlign(), At), I.isVolatile());
      if (Pointers)
        Part = B.CreateIntToPtr(Part, T);
      Whole = Path.empty() ? Part : B.CreateInsertValue(Whole, Part, Path);
    });
    replace(I, Whole);
  }
  void address(llvm::GetElementPtrInst &I) {
    using namespace llvm;
    if (I.getSourceElementType()->isIntegerTy(8))
      return;
    B.SetInsertPoint(&I);
    Value *Offset = emitGEPOffset(&B, There, &I);
    replace(I, B.CreateGEP(B.getInt8Ty(), I.getPointerOperand(), Offset, "", I.getNoWrapFlags()));
  }
  void variable(llvm::AllocaInst &I) {
    using namespace llvm;
    Type *T = I.getAllocatedType();
    if (!T->isSized() || T->isScalableTy() || !differ(T))
      return;
    B.SetInsertPoint(&I);
    AllocaInst *New = B.CreateAlloca(bytes(T), I.getAddressSpace(), I.getArraySize());
    New->setAlignment(I.getAlign());
    replace(I, New);
  }
  /** A structure passed `byval' is copied by the call. */
  template <typename Holder> void passed(Holder &Of, unsigned Count) {
    using namespace llvm;
    for (unsigned I = 0; I < Count; ++I)
      if (Type *T = Of.getParamByValType(I); T && differ(T)) {
        Of.removeParamAttr(I, Attribute::ByVal);
        Of.addParamAttr(I, Attribute::getWithByValType(M.getContext(), bytes(T)));
      }
  }
  void replace(llvm::Instruction &I, llvm::Value *With) {
    if (!llvm::isa<llvm::Constant>(With) && With != I.getOperand(0))
      With->takeName(&I);
    I.replaceAllUsesWith(With);
    I.eraseFromParent();
  }

  /** The bytes a constant has in memory there: its parts, with what lies between them. */
  llvm::Constant *initializer(llvm::Constant *Whole) {
    using namespace llvm;
    if (Whole->isNullValue())
      return Constant::getNullValue(bytes(Whole->getType()));
    SmallVector<Constant *> All;
    uint64_t End = 0;
    auto Fill = [&](uint64_t To) {
      if (To > End)
        All.push_back(Constant::getNullValue(ArrayType::get(B.getInt8Ty(), To - End)));
      End = To;
    };
    auto Put = [&](Constant *Part, uint64_t At) {
      Fill(At);
      All.push_back(Part);
      End += Here.getTypeStoreSize(Part->getType()).getFixedValue();
    };
    SmallVector<unsigned> Path;
    parts(Whole->getType(), 0, Path, [&](Type *T, uint64_t At) {
      Constant *Part = Whole;
      for (unsigned I : Path)
        Part = Part->getAggregateElement(I);
      auto *Vector = dyn_cast<FixedVectorType>(T);
      if (Vector && T->isPtrOrPtrVectorTy())
        for (unsigned I = 0; I < Vector->getNumElements(); ++I)
          Put(Part->getAggregateElement(I), At + I * There.getPointerSize());
      else
        Put(Part, At);
    });
    Fill(There.getTypeAllocSize(Whole->getType()).getFixedValue());
    return ConstantStruct::getAnon(All, true);
  }
  void variable(llvm::GlobalVariable &G) {
    using namespace llvm;
    if (!G.hasInitializer())
      return;
    Constant *Value = ConstantFoldConstant(G.getInitializer(), There);
    G.setInitializer(Value);
    if (!G.getAlign())
      G.setAlignment(There.getPreferredAlign(&G));
    if (!differ(G.getValueType()) || G.hasAppendingLinkage())
      return;
    Constant *Laid = initializer(Value);
    auto *New = new GlobalVariable(M, Laid->getType(), G.isConstant(), G.getLinkage(), Laid, "", &G,
                                   G.getThreadLocalMode(), G.getAddressSpace());
    New->copyAttributesFrom(&G);
    New->takeName(&G);
    G.replaceAllUsesWith(New);
    G.eraseFromParent();
  }

public:
  Layout(llvm::Module &M, const llvm::DataLayout &Here)
      : M(M), There(M.getDataLayout()), Here(Here), B(M.getContext()),
        Wide(There.getPointerSize() > Here.getPointerSize()) {}

  void writeOut() {
    using namespace llvm;
    for (GlobalVariable &G : make_early_inc_range(M.globals()))
      variable(G);
    for (GlobalAlias &A : M.aliases())
      A.setAliasee(ConstantFoldConstant(A.getAliasee(), There));
    for (Function &F : M) {
      passed(F, F.arg_size());
      for (Instruction &I : make_early_inc_range(instructions(F))) {
        for (Use &U : I.operands())
          if (isa<ConstantExpr, ConstantAggregate>(U))
            U = ConstantFoldConstant(cast<Constant>(U), There);
        if (auto *Load = dyn_cast<LoadInst>(&I))
          load(*Load);
        else if (auto *Store = dyn_cast<StoreInst>(&I))
          store(*Store);
        else if (auto *Address = dyn_cast<GetElementPtrInst>(&I))
          address(*Address);
        else if (auto *Local = dyn_cast<AllocaInst>(&I))
          variable(*Local);
        else if (auto *Call = dyn_cast<CallBase>(&I))
          passed(*Call, Call->arg_size());
        else if (auto *Number = dyn_cast<PtrToAddrInst>(&I)) {
          B.SetInsertPoint(Number);
          replace(I, B.CreatePtrToInt(Number->getPointerOperand(), Number->getType()));
        }
      }
    }
  }
};
