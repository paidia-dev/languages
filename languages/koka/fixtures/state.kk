// State in each form a module can keep it in: ../check.ts runs it twice.
module state

import std/core/unsafe

pub val plain : ref<global,int> = unsafe-total{ ref(0) }
pub struct box
  cell : ref<global,int>
pub val boxed : box = Box(unsafe-total{ ref(0) })
val lazily = delay( fn() unsafe-total{ ref(0) } )

pub fun bump() : <read<global>,write<global>,div> string
  plain := !plain + 1
  val c = boxed.cell
  c := !c + 1
  val d : ref<global,int> = lazily.force
  d := !d + 1
  (!plain).show ++ " " ++ (!c).show ++ " " ++ (!d).show
