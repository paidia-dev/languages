structure Point where
  x : Int
  y : Int
deriving Repr, BEq

class Shape (α : Type) where
  area : α → Nat

instance : Add Point where
  add p q := ⟨p.x + q.x, p.y + q.y⟩

structure Rect where
  width : Nat
  height : Nat

instance : Shape Rect where
  area r := r.width * r.height

#eval (⟨1, 2⟩ + ⟨3, -4⟩ : Point)
#eval Shape.area (Rect.mk 3 4)
#eval (⟨1, 2⟩ : Point) == ⟨1, 2⟩
