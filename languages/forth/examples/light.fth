\ How long does light travel? UNIT is a word that makes words:
\ CREATE makes one, and DOES> says what it will do.
: UNIT ( km "name" -- )
  CREATE ,                      \ the new word keeps its length,
  DOES> ( n -- km ) @ * ;       \ and multiplies with it

     1 UNIT KM
 40075 UNIT EARTHS              \ once around the Earth
384400 UNIT MOONS               \ once to the Moon
149597871 UNIT SUNS             \ once to the Sun

: LIGHT ( km -- )
  1000 299792 */                \ milliseconds
  0 <# # # # [CHAR] . HOLD #S #> TYPE ."  s" CR ;

." Around the Earth " 1 EARTHS LIGHT
." To a satellite   " 35786 KM LIGHT
." To the Moon      " 1 MOONS LIGHT
." To the Sun       " 1 SUNS LIGHT
