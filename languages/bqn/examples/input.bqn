# Input holds numbers to add up, one a line. Arguments may hold a title.
title ← {0<≠𝕩 ? ⊑𝕩 ; "Sum"} •args
Lines ← {@≡𝕩 ? ⟨⟩ ; ⟨𝕩⟩ ∾ 𝕊 •GetLine @}
numbers ← •ParseFloat¨ Lines •GetLine @
•Out title ∾ ": " ∾ •Fmt +´numbers
