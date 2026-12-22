% Functions in Lua: @gcd(X,Y) runs while the program is grounded.
#script (lua)
function gcd(a, b)
  a, b = a.number, b.number
  while b ~= 0 do a, b = b, a % b end
  return clingo.Number(a)
end
#end.

number(12; 18; 35; 49).
together(X,Y,G) :- number(X), number(Y), X < Y, G = @gcd(X,Y), G > 1.
#show together/3.
