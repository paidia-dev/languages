// The checks of a program and its internal procedures as arguments: what Flang leaves out, added to
// the program as Flang has lowered it (HLFIR), before any of Flang's own passes.
//
// - With the option `-checks`: an index, a section, a substring, shapes that meet, a pointer or
//   allocatable without a target, a division of integers by zero. Each has a call of
//   `playground_check` before it (../runtime/support.c), which says what is wrong and ends the
//   program. An index, a null address and a zero are first compared here, for speed.
// - Flang passes an internal procedure as code it writes at run time, with the address of the
//   host's variables in it; WebAssembly can write none. The code is here before: a few functions of
//   each such procedure, each of which finds its host's variables in a table.
#include "flang/Optimizer/Builder/FIRBuilder.h"
#include "flang/Optimizer/Builder/HLFIRTools.h"
#include "flang/Optimizer/Dialect/FIROps.h"
#include "flang/Optimizer/Dialect/Support/KindMapping.h"
#include "flang/Optimizer/HLFIR/HLFIROps.h"
#include "flang/Optimizer/Support/InternalNames.h"
#include "llvm/Support/CommandLine.h"
using namespace mlir;
using Is = arith::CmpIPredicate;

namespace {
llvm::cl::opt<bool> wanted("checks", llvm::cl::desc("End a program that does what Fortran leaves undefined"));
// What a check is about: the same list is in ../runtime/support.c.
enum Kind { Index, Target, Section, Substring, Shape, Remap, Division };
// How many hosts of one internal procedure can have passed it on at a time.
constexpr int Slots = 16;
// What the last dimension of an array declared with `*` counts as.
constexpr int64_t Open = int64_t(1) << 62;

struct Checks {
  ModuleOp module;
  fir::KindMapping kinds;
  fir::FirOpBuilder b;
  Location loc;
  Type i32 = b.getI32Type(), i64 = b.getI64Type(), text = fir::ReferenceType::get(b.getI8Type());

  Checks(ModuleOp module)
      : module(module), kinds(fir::getKindMapping(module)), b(module, kinds), loc(module.getLoc()) {}

  Value number(Value v) { return b.createConvert(loc, i64, v); }
  Value number(int64_t v) { return b.createIntegerConstant(loc, i64, v); }
  Value compare(Is is, Value x, Value y) { return arith::CmpIOp::create(b, loc, is, x, y); }
  void at(Operation *op) { b.setInsertionPoint(op), loc = op->getLoc(); }

  void check(Kind kind, StringRef name, int dim, SmallVector<Value> values) {
    values.resize(5, number(0));
    auto f = b.createFunction(loc, "playground_check",
                              b.getFunctionType({i32, text, i32, text, i32, i64, i64, i64, i64, i64}, {}));
    std::string what = name.empty() ? "an expression" : "`" + name.str() + "`";
    Value literal = fir::getBase(fir::factory::createStringLiteral(b, loc, what + '\0'));
    SmallVector<Value> all{b.createIntegerConstant(loc, i32, kind),
                           b.createConvert(loc, text, fir::factory::locationToFilename(b, loc)),
                           fir::factory::locationToLineNo(b, loc, i32), b.createConvert(loc, text, literal),
                           b.createIntegerConstant(loc, i32, dim)};
    all.append(values);
    fir::CallOp::create(b, loc, f, all);
  }

  // The name in the program of what `v` is, or is a part of.
  static std::string nameOf(Value v) {
    while (Operation *op = v.getDefiningOp()) {
      if (auto d = dyn_cast<hlfir::DeclareOp>(op))
        return fir::NameUniquer::deconstruct(d.getUniqName()).second.name;
      auto d = dyn_cast<hlfir::DesignateOp>(op);
      if (d && d.getComponent()) return d.getComponent()->str();
      if (!d && !isa<fir::LoadOp, fir::BoxAddrOp, fir::ConvertOp, fir::ReboxOp>(op)) break;
      v = op->getOperand(0);
    }
    return "";
  }

  // `v` is what a pointer or allocatable has as its target: there must be one.
  void target(Operation *op, Value v) {
    while (isa_and_nonnull<fir::ConvertOp, fir::BoxAddrOp, fir::ReboxOp, fir::EmboxCharOp>(v.getDefiningOp()))
      v = v.getDefiningOp()->getOperand(0);
    auto box = dyn_cast<fir::BaseBoxType>(v.getType());
    if (!box || !isa<fir::HeapType, fir::PointerType>(box.getEleTy()) || !v.getDefiningOp<fir::LoadOp>()) return;
    at(op);
    Value null = compare(Is::eq, number(fir::BoxAddrOp::create(b, loc, v)), number(0));
    b.genIfThen(loc, null).genThen([&] { check(Target, nameOf(v), 0, {}); }).end();
  }

  // Extents that must be the same: those of `v`, by its name, and `others`.
  void shape(Value v, ArrayRef<Value> others) {
    hlfir::Entity entity{v};
    if (!entity.isArray() || entity.isAssumedRank() || entity.isMutableBox()) return;
    for (auto [d, extent, other] : llvm::enumerate(hlfir::genExtentsVector(loc, b, entity), others))
      check(Shape, nameOf(v), d + 1, {number(extent), number(other)});
  }

  void access(hlfir::DesignateOp op) {
    hlfir::Entity base{op.getMemref()};
    if (isa<hlfir::ExprType>(base.getType()) || base.isAssumedRank()) return;
    target(op, base);
    at(op);
    std::string name = op.getComponent() ? op.getComponent()->str() : nameOf(base);
    Value shape = op.getComponentShape();
    if (!op.getIndices().empty() && !(shape && isa<fir::ShiftType>(shape.getType()))) {
      auto bounds = shape ? hlfir::genBounds(loc, b, shape) : hlfir::genBounds(loc, b, base);
      if (auto declared = base.getDefiningOp<hlfir::DeclareOp>(); declared && !shape) shape = declared.getShape();
      Operation *last = shape && shape.getDefiningOp() ? shape.getDefiningOp()->getOperands().back().getDefiningOp() : nullptr;
      auto index = op.getIndices().begin();
      for (auto [d, triplet] : llvm::enumerate(op.getIsTriplet())) {
        Value low = number(bounds[d].first), high = number(bounds[d].second), first = number(*index++);
        if (d + 1 == bounds.size() && isa_and_nonnull<fir::AssumedSizeExtentOp>(last))
          high = arith::AddIOp::create(b, loc, low, number(Open));
        if (triplet) {
          Value end = number(*index++), step = number(*index++);
          check(Section, name, d + 1, {first, end, step, low, high});
          continue;
        }
        Value distance = arith::SubIOp::create(b, loc, first, low), size = arith::SubIOp::create(b, loc, high, low);
        size = arith::AddIOp::create(b, loc, size, number(1));
        b.genIfThen(loc, compare(Is::uge, distance, size))
            .genThen([&] { check(Index, name, d + 1, {first, low, high}); }).end();
      }
    }
    if (op.getSubstring().empty()) return;
    Value length;
    if (op.getComponent()) {
      auto part = cast<fir::RecordType>(base.getFortranElementType()).getType(*op.getComponent());
      auto characters = dyn_cast<fir::CharacterType>(hlfir::getFortranElementType(part));
      if (!characters || !characters.hasConstantLen()) return;
      length = number(characters.getLen());
    } else length = number(hlfir::genCharLength(loc, b, base));
    check(Substring, name, 0, {number(op.getSubstring()[0]), number(op.getSubstring()[1]), length});
  }

  void assign(hlfir::AssignOp op) {
    target(op, op.getLhs()), target(op, op.getRhs());
    hlfir::Entity from{op.getRhs()};
    if (op.isAllocatableAssignment() || !from.isArray() || from.isAssumedRank() || from.isMutableBox()) return;
    at(op), shape(op.getLhs(), hlfir::genExtentsVector(loc, b, from));
  }

  // An expression of arrays, element by element: it has the shape of its first one. What is inside a
  // condition is left out: an argument that may be absent.
  void elemental(hlfir::ElementalOp op) {
    auto counters = op.getIndices();
    for (Operation &part : op.getRegion().front()) {
      auto element = dyn_cast<hlfir::DesignateOp>(part);
      auto computed = dyn_cast<hlfir::ApplyOp>(part);
      if (!element && !computed) continue;
      Value base = element ? element.getMemref() : computed.getExpr();
      auto indices = element ? element.getIndices() : computed.getIndices();
      bool all = indices.size() == counters.size() && !op->isAncestor(base.getParentBlock()->getParentOp());
      for (auto [index, counter] : llvm::zip(indices, counters))
        all &= index == counter || (index.getDefiningOp<arith::AddIOp>() && index.getDefiningOp()->getOperand(0) == counter);
      if (!all) continue;
      target(op, base), at(op), shape(base, hlfir::getIndexExtents(loc, b, op.getShape()));
    }
  }

  // `where`: the arrays have the shape of the mask, which is kept while they are looked at.
  void where(hlfir::WhereOp op) {
    auto yielded = [](Region &r) { return cast<hlfir::YieldOp>(r.back().getTerminator()); };
    auto mask = yielded(op.getMaskRegion());
    at(mask);
    SmallVector<Value> kept;
    for (Value extent : hlfir::genExtentsVector(loc, b, hlfir::Entity{mask.getEntity()})) {
      kept.push_back(b.createTemporary(loc, i64));
      fir::StoreOp::create(b, loc, number(extent), kept.back());
    }
    auto same = [&](Region &region) {
      if (region.empty() || !hlfir::Entity{yielded(region).getEntity()}.isArray()) return;
      at(yielded(region));
      shape(yielded(region).getEntity(),
            llvm::map_to_vector(kept, [&](Value extent) -> Value { return fir::LoadOp::create(b, loc, extent); }));
    };
    op.walk([&](hlfir::RegionAssignOp a) { same(a.getRhsRegion()), same(a.getLhsRegion()); });
    op.walk([&](hlfir::ElseWhereOp e) { same(e.getMaskRegion()); });
  }

  // A pointer that sees an array in another shape: the array must have as many elements.
  void remap(fir::ReboxOp op) {
    auto shift = op.getShape() ? op.getShape().getDefiningOp<fir::ShapeShiftOp>() : nullptr;
    if (!shift) return;
    at(op);
    auto product = [&](ArrayRef<Value> extents) {
      Value all = number(1);
      for (Value extent : extents) all = arith::MulIOp::create(b, loc, all, number(extent));
      return all;
    };
    check(Remap, "", 0, {product(shift.getExtents()), product(hlfir::genExtentsVector(loc, b, hlfir::Entity{op.getBox()}))});
  }

  void divide(Operation *op) {
    at(op);
    b.genIfThen(loc, compare(Is::eq, op->getOperand(1), b.createIntegerConstant(loc, op->getOperand(1).getType(), 0)))
        .genThen([&] { check(Division, "", 0, {}); }).end();
  }

  // An argument that must be there: not one that is `optional`, nor what the runtime is asked about.
  void call(Operation *op) {
    if (auto dispatch = dyn_cast<fir::DispatchOp>(op)) return target(op, dispatch.getObject());
    auto call = cast<fir::CallOp>(op);
    auto f = call.getCallee() ? module.lookupSymbol<func::FuncOp>(*call.getCallee()) : nullptr;
    if (!f || (f.getName().starts_with("_FortranA") && !f.getName().ends_with("putDescriptor"))) return;
    for (auto [i, argument] : llvm::enumerate(call.getArgs()))
      if (i < f.getNumArguments() && !f.getArgAttr(i, fir::getOptionalAttrName())) target(op, argument);
  }

  void closure(fir::EmboxProcOp op) {
    auto address = op.getFunc().getDefiningOp<fir::AddrOfOp>();
    if (!op.getHost() || !address) return;
    std::string callee = address.getSymbol().getLeafReference().str(), hosts = callee + ".hosts";
    auto f = module.lookupSymbol<func::FuncOp>(callee);
    auto full = f.getFunctionType(), type = full.getWithoutArgsAndResults(BitVector(full.getNumInputs()).set(full.getNumInputs() - 1), BitVector(full.getNumResults()));
    auto table = fir::SequenceType::get({Slots}, i32);
    auto name = [&](int slot) { return callee + ".closure" + std::to_string(slot); };
    at(op);
    if (!module.lookupSymbol(hosts)) {
      OpBuilder::InsertionGuard guard(b);
      b.createGlobal(loc, table, hosts, b.createInternalLinkage(),
                     DenseElementsAttr::get(RankedTensorType::get({Slots}, i32), b.getI32IntegerAttr(0)));
      for (int slot = 0; slot < Slots; ++slot) {
        b.setInsertionPointToEnd(module.getBody());
        auto closure = func::FuncOp::create(b, loc, name(slot), type);
        closure.setPrivate();
        b.setInsertionPointToStart(closure.addEntryBlock());
        Value all = fir::AddrOfOp::create(b, loc, fir::ReferenceType::get(table), b.getSymbolRefAttr(hosts));
        Value host = fir::CoordinateOp::create(b, loc, fir::ReferenceType::get(i32), all, ValueRange{b.createIntegerConstant(loc, b.getIndexType(), slot)});
        SmallVector<Value> arguments(closure.getArguments());
        arguments.push_back(b.createConvert(loc, full.getInputs().back(), number(fir::LoadOp::create(b, loc, host))));
        func::ReturnOp::create(b, loc, fir::CallOp::create(b, loc, f, arguments).getResults());
      }
    }
    Value all = b.createConvert(loc, text, fir::AddrOfOp::create(b, loc, fir::ReferenceType::get(table), b.getSymbolRefAttr(hosts)));
    auto take = b.createFunction(loc, "playground_closure", b.getFunctionType({text, i32, text}, {i32}));
    Value slot = fir::CallOp::create(b, loc, take, ValueRange{all, b.createIntegerConstant(loc, i32, Slots), b.createConvert(loc, text, op.getHost())}).getResult(0);
    Value made;
    for (int i = 0; i < Slots; ++i) {
      Value closure = fir::AddrOfOp::create(b, loc, type, b.getSymbolRefAttr(name(i)));
      closure = fir::EmboxProcOp::create(b, loc, op.getType(), closure, Value());
      made = made ? arith::SelectOp::create(b, loc, compare(Is::eq, slot, b.createIntegerConstant(loc, i32, i)), closure, made).getResult() : closure;
    }
    op.replaceAllUsesWith(made);
    auto host = op->getParentOfType<func::FuncOp>();
    op.erase();
    // The host gives its places in the tables back when it returns.
    if (host->hasAttr("closures")) return;
    host->setAttr("closures", b.getUnitAttr());
    b.setInsertionPointToStart(&host.front());
    auto mark = b.createFunction(loc, "playground_closures", b.getFunctionType({}, {i32}));
    auto free = b.createFunction(loc, "playground_closures_end", b.getFunctionType({i32}, {}));
    Value before = fir::CallOp::create(b, loc, mark, ValueRange{}).getResult(0);
    host.walk([&](func::ReturnOp op) { at(op), fir::CallOp::create(b, loc, free, ValueRange{before}); });
  }

  void run() {
    SmallVector<Operation *> all;
    module.walk([&](Operation *op) { all.push_back(op); });
    for (Operation *op : wanted ? ArrayRef<Operation *>(all) : ArrayRef<Operation *>())
      llvm::TypeSwitch<Operation *>(op)
          .Case([&](hlfir::DesignateOp op) { access(op); })
          .Case([&](hlfir::AssignOp op) { assign(op); })
          .Case([&](hlfir::ElementalOp op) { elemental(op); })
          .Case([&](hlfir::WhereOp op) { where(op); })
          .Case([&](fir::ReboxOp op) { remap(op); })
          .Case([&](fir::LoadOp op) { target(op, op.getMemref()); })
          .Case<arith::DivSIOp, arith::RemSIOp>([&](Operation *op) { divide(op); })
          .Case<fir::CallOp, fir::DispatchOp>([&](Operation *op) { call(op); });
    for (Operation *op : all)
      if (auto passed = dyn_cast<fir::EmboxProcOp>(op)) closure(passed);
    // The host's variables are an argument like others: there is no register to keep for them.
    module.walk([&](func::FuncOp f) {
      for (unsigned i = 0; i < f.getNumArguments(); ++i) f.removeArgAttr(i, fir::getHostAssocAttrName());
    });
    module.walk([&](fir::CallOp call) { call.removeArgAttrsAttr(); });
  }
};
} // namespace

// Flang's CodeGenAction calls it (modules/languages/_fortran/flang.patch).
void addChecks(ModuleOp module) { Checks(module).run(); }
