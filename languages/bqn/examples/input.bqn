# How far have we walked? A line of the input is a day's distance
# in kilometres, and an argument is a name for the tour.
name ← {0<≠𝕩 ? ⊑𝕩 ; "The tour"} •args
Lines ← {@≡𝕩 ? ⟨⟩ ; ⟨𝕩⟩ ∾ 𝕊 •GetLine @}
days ← •ParseFloat¨ Lines •GetLine @
•Out name

# After each day, all that was walked up to then: a sum that runs
Row ← {•Out ((⌊𝕩÷3)⥊'▪') ∾ " " ∾ (•Fmt 𝕩) ∾ " km"}
Row¨ +` days
•Out "On average " ∾ (•Fmt ⌊0.5+(+´days)÷≠days) ∾ " km a day"
