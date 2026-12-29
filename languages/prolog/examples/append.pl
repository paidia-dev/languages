% Which words hide in "therein"?

word(he). word(hat). word(ere). word(her). word(herein). word(here).
word(in). word(on). word(rein). word(the). word(then). word(there).

hidden(Word, In) :-
    word(Word),
    atom_chars(Word, Letters),
    atom_chars(In, All),
    append(_, Rest, All),
    append(Letters, _, Rest).

?- hidden(Word, therein).

% append/3 joins two lists. Asked the other way, it takes one apart.
?- append([t, h, e], [r, e, i, n], Joined).
?- append(Front, Back, [r, e, i, n]).
