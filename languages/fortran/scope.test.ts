import { expect, test } from "vitest";
import { pathAt, paths, Scopes } from "./scope.ts";

const text = `module shapes
  use iso_fortran_env, only: dp => real64
  implicit none
  type, abstract :: shape
    character(4) :: name = "none"
  contains
    procedure(area_of), deferred :: area
  end type shape
  type, extends(shape) :: circle
    real(dp) :: radius = 1
    type(circle), pointer :: next => null()
  contains
    procedure :: area => circle_area
  end type circle
  interface
    function area_of(self) result(a)
      import
      class(shape), intent(in) :: self
      real(dp) :: a
    end function
  end interface
contains
  pure function circle_area(self) result(a)
    class(circle), intent(in) :: self
    real(dp) :: a
    a = 3.14_dp * self%radius**2
  end function
end module shapes
program p
  use shapes
  implicit none
  type(circle) :: c
  real, allocatable :: grid(:, :)
  integer, parameter :: sizes(2) = [2, 3]
  c%next%radius = 2; print *, "c%radius", c%area() ! c
  allocate(grid(sizes(1), 0:5))
  call show(grid)
contains
  subroutine show(c)
    real, intent(in) :: c(:, :)
    print *, c(1, 1)
  end subroutine
end
`;
/** What Flang's `-fdebug-dump-symbols` says of it. */
const SYMBOLS = `Global scope: size=0 alignment=1 sourceRange=0 bytes
  IntrinsicModules scope: size=0 alignment=1 sourceRange=0 bytes
    Module scope: iso_fortran_env size=96 alignment=4 sourceRange=4221 bytes
      real64, PARAMETER, PUBLIC: Use from real64 in iso_fortran_env_impl
    Module scope: iso_fortran_env_impl size=276 alignment=4 sourceRange=2696 bytes
      real64, PARAMETER, PUBLIC size=4 offset=240: ObjectEntity type: INTEGER(4) init:8_4
  Module scope: shapes size=0 alignment=1 sourceRange=617 bytes
    area_of, EXTERNAL, PUBLIC (Function): Subprogram isInterface result:REAL(8) a (CLASS(shape) self)
    circle, PUBLIC: DerivedType components: shape,radius,next
    circle_area, PUBLIC, PURE (Function): Subprogram result:REAL(8) a (CLASS(circle) self)
    dp, PARAMETER, PUBLIC: Use from real64 in iso_fortran_env
    null, INTRINSIC, PUBLIC, PURE (Function): ProcEntity
    shape, ABSTRACT, PUBLIC: DerivedType components: name
    DerivedType scope: shape size=4 alignment=1 instantiation of shape sourceRange=90 bytes
      area, DEFERRED: ProcBinding => area_of
      name size=4 offset=0: ObjectEntity type: CHARACTER(4_4,1) init:"none"
    DerivedType scope: circle size=48 alignment=8 instantiation of circle sourceRange=120 bytes
      area: ProcBinding => circle_area
      next, POINTER size=28 offset=16: ObjectEntity type: TYPE(circle) init:NULL()
      radius size=8 offset=8: ObjectEntity type: REAL(8) init:1._8
      shape (ParentComp) size=4 offset=0: ObjectEntity type: TYPE(shape)
    Subprogram scope: area_of size=40 alignment=8 sourceRange=99 bytes
      a size=8 offset=32: ObjectEntity funcResult type: REAL(8)
      area_of (Function): HostAssoc => area_of, EXTERNAL, PUBLIC (Function): Subprogram isInterface result:REAL(8) a (CLASS(shape) self)
      self, INTENT(IN) size=28 offset=0: ObjectEntity dummy type: CLASS(shape)
    Subprogram scope: circle_area size=40 alignment=8 sourceRange=131 bytes
      a size=8 offset=32: ObjectEntity funcResult type: REAL(8)
      circle_area (Function): HostAssoc => circle_area, PUBLIC, PURE (Function): Subprogram result:REAL(8) a (CLASS(circle) self)
      self, INTENT(IN) size=28 offset=0: ObjectEntity dummy type: CLASS(circle)
    DerivedType scope: .dp.circle.next size=28 alignment=4 instantiation of .dp.circle.next sourceRange=0 bytes
      next, POINTER size=28 offset=0: ObjectEntity type: TYPE(circle)
  MainProgram scope: P size=96 alignment=8 sourceRange=311 bytes
    area_of, EXTERNAL (Function): Use from area_of in shapes
    c size=48 offset=0: ObjectEntity type: TYPE(circle)
    circle: Use from circle in shapes
    circle_area, PURE (Function): Use from circle_area in shapes
    dp, PARAMETER: Use from dp in shapes
    grid, ALLOCATABLE size=40 offset=48: ObjectEntity type: REAL(4) shape: :,:
    shape, ABSTRACT: Use from shape in shapes
    show (Subroutine): Subprogram (REAL(4) c)
    sizes, PARAMETER size=8 offset=88: ObjectEntity type: INTEGER(4) shape: 1_8:2_8 init:[INTEGER(4)::2_4,3_4]
    Subprogram scope: show size=40 alignment=4 sourceRange=78 bytes
      c, INTENT(IN) size=40 offset=0: ObjectEntity dummy type: REAL(4) shape: :,:
      show (Subroutine): HostAssoc => show (Subroutine): Subprogram (REAL(4) c)
`;
const scopes = new Scopes(SYMBOLS, text);
const lines = text.split("\n");
/** The line of the text that has `code`. */
const line = (code: string) => lines.findIndex((l) => l.includes(code));
const names = (found: { name: string }[]) => found.map(({ name }) => name).sort();

test("a line is in the program units and types around it", () => {
  const all = paths(text);
  expect(all[line("character(4)")]).toEqual(["shapes", "shape"]);
  expect(all[line("real(dp) :: a")]).toEqual(["shapes", "area_of"]);
  expect(all[line("a = 3.14")]).toEqual(["shapes", "circle_area"]);
  expect(all[line("type(circle) :: c")]).toEqual(["p"]);
  expect(all.at(-2)).toEqual(["p"]);
  const more = [
    "submodule (a:b) c",
    "contains",
    "module procedure f",
    "end procedure",
    "end",
    "select type (x)",
    "type is (integer)",
    "end select",
    "interface g",
    "module procedure h",
    "end interface",
    "real(kind(1d0)) function z()",
  ].join("\n");
  expect(paths(more).map((path) => path.join())).toEqual([
    "a,b,c",
    "a,b,c",
    "a,b,c,f",
    "a,b,c,f",
    "a,b,c",
    "",
    "",
    "",
    "",
    "",
    "",
    "z",
  ]);
});

test("a declaration is worded as a program words it", () => {
  const at = line("allocate(grid");
  const said = (...path: string[]) => scopes.declaration(path, at);
  expect(said("grid")).toBe("real, allocatable :: grid(:, :)");
  expect(said("sizes")).toBe("integer, parameter :: sizes(2) = [2,3]");
  expect(said("C", "next", "Radius")).toBe("real(8) :: radius");
  expect(said("c", "area")).toBe("procedure :: area => circle_area");
  expect(said("show")).toBe("subroutine show(c)\n  real, intent(in) :: c(:, :)\nend subroutine");
  expect(said("dp")).toBe("integer, parameter :: real64 = 8\n! from module shapes");
  expect(said("circle")).toBe(
    [
      "type, extends(shape) :: circle",
      "  real(8) :: radius",
      "  type(circle), pointer :: next",
      "  procedure :: area => circle_area",
      "end type",
      "! from module shapes",
    ].join("\n"),
  );
  expect(scopes.declaration(["area_of"], 0)).toBe(
    "function area_of(self) result(a)\n  class(shape), intent(in) :: self\n  real(8) :: a\nend function",
  );
  // What Fortran has itself, and what is not there.
  expect(said("null")).toBeUndefined();
  expect(said("nothing")).toBeUndefined();
});

test("the names at a line are those of the scopes around it", () => {
  expect(names(scopes.at(line("print *, c(1, 1)")))).toEqual([
    "area_of",
    "c",
    "circle",
    "circle_area",
    "dp",
    "grid",
    "shape",
    "show",
    "sizes",
  ]);
  expect(scopes.at(line("print *, c(1, 1)")).find((d) => d.name === "c")?.text).toBe(
    "real, intent(in) :: c(:, :)",
  );
});

test("a variable of a type has its components and those of the type it extends", () => {
  const at = line("c%next%radius");
  expect(names(scopes.members(["c", "next"], at))).toEqual(["area", "name", "next", "radius"]);
  expect(scopes.members(["grid"], at)).toEqual([]);
});

test("a name is used where it means the same", () => {
  const places = (path: string[], code: string) =>
    scopes.uses(path, line(code)).map(({ start }) => `${start.line + 1}:${start.character + 1}`);
  // Not the `c` of the subroutine, a text or a comment.
  expect(places(["c"], "allocate(grid")).toEqual(["32:19", "35:3", "35:43"]);
  expect(places(["c"], "print *, c(1, 1)")).toEqual(["39:19", "40:25", "41:14"]);
  expect(places(["c", "radius"], "c%next%radius")).toEqual(["10:17", "26:24", "35:10"]);
});

test("a name is declared where Flang says, in the scope that declares it", () => {
  const place = (name: string, at: number, character: number) => ({
    name,
    range: { start: { line: at, character }, end: { line: at, character: character + 1 } },
  });
  const all = [
    place("c", line("real, intent(in) :: c"), 24),
    place("c", line("type(circle) :: c"), 18),
    place("circle", line("type, extends"), 26),
  ];
  const found = (path: string[], code: string) =>
    scopes.definition(path, line(code), all)?.start.line;
  expect(found(["c"], "allocate(grid")).toBe(line("type(circle) :: c"));
  expect(found(["c"], "print *, c(1, 1)")).toBe(line("real, intent(in) :: c"));
  expect(found(["circle"], "allocate(grid")).toBe(line("type, extends"));
  expect(found(["grid"], "allocate(grid")).toBeUndefined();
});

test("the names before a position lead to it", () => {
  const path = (text: string) => pathAt(text, text.length);
  expect(path("x = list(i, f(2))%head%n")).toEqual(["list", "head", "n"]);
  expect(path("print *, 'a%b', c % d")).toEqual(["c", "d"]);
  expect(path("print *, (")).toEqual([]);
});
