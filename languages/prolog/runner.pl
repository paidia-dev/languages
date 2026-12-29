/*  The Prolog side of the Prolog package (docs/plan.md D43).

    run.ts and lsp.ts start a fresh SWI-Prolog, write this file into its
    file system, consult it, and call the predicates below through
    `prolog.query`. Each answer is an atom holding JSON, so the TypeScript
    never walks Prolog terms.

      setup/0              user_output and user_error go to devices that the
                           worker reads; user_input reads the file /work/stdin
                           (the reader's input text)
      site(Dir, Available) the libraries a site added are in Dir; Available is
                           their names, for the message about one that is not
                           there
      load(Mode, Files, J) consults the program: Mode `run` executes its
                           directives, `check` only the declarations that
                           change how the rest is read and the bounded
                           conditions of `:- if(Goal)`: see `guard`; `test`
                           is `run`, but keeps the messages as notes (J:
                           queries, notes)
      tests(File, J)       runs the tests that this file has loaded, by
                           library(plunit), and writes what comes of each to
                           a device of its own, as `Report` of
                           languages/checks.ts reads it
      solve(N, Max, Limit, J)
                           runs the N-th `?- Goal.` of the program, for at
                           most Limit inferences: its answers as rows of text,
                           and as trees if the program asks for them
      proof(N, Limit, J)   the proof of the N-th query's first answer, as a
                           tree of the program's clauses it used
      undefined(J)         the calls to predicates that exist nowhere
      hover(Name, Arity, J), complete(Prefix, J)
                           what the editor asks about the loaded program

    Positions are character offsets (code points) into the file, which the
    worker has given `\n` line ends: SWI-Prolog's own columns count a tab as
    up to eight, so they do not locate text.
*/

:- module(pg_playground, []).

:- use_module(library(lists)).
:- use_module(library(apply)).
:- use_module(library(json)).
:- use_module(library(solution_sequences)).

:- dynamic active/1, found_query/4, query_info/3, main_query/1, note/1, errors/1,
           hook/2, available/1, assertion/1, blocked/3, rendering/2.

% Where the output goes: files that the worker's JavaScript implements.
setup :-
    set_prolog_flag(stack_limit, 268435456),
    set_prolog_flag(verbose, silent),
    prompt(_, ''),
    prompt1(''),
    open('/dev/pgout', write, Out, [buffer(line), encoding(utf8)]),
    set_stream(Out, alias(user_output)),
    set_output(Out),
    open('/dev/pgerr', write, Err, [buffer(line), encoding(utf8)]),
    set_stream(Err, alias(user_error)),
    set_stream(Err, tty(false)),
    set_stream(Out, tty(false)),
    open('/work/stdin', read, In, [encoding(utf8)]),
    set_stream(In, alias(user_input)),
    set_stream(In, tty(false)),
    set_input(In).

% library(wasm) loads a file that is not there from the web, relative to the page, and asks for the page's
% address. This is a worker without a network: the file does not exist, as SWI-Prolog itself says.
:- wasm:redefine_system_predicate(file_url(_, _)).
wasm:file_url(_, _) :- fail.

site(Dir, Available) :-
    assertz(user:file_search_path(library, Dir)),
    assertz(available(Available)).

flush :-
    flush_output(user_output),
    flush_output(user_error).

                /*******************************
                *            LOADING           *
                *******************************/

load(Mode, Files, Json) :-
    retractall(active(_)),
    retractall(found_query(_, _, _, _)),
    retractall(main_query(_)),
    retractall(query_info(_, _, _)),
    retractall(note(_)),
    retractall(errors(_)),
    retractall(rendering(_, _)),
    assertz(active(Mode)),
    % What is only read stays as it is written: a constraint is not taken apart for speed.
    ( Mode == check -> guard, create_prolog_flag(optimise_clpfd, false, []) ; true ),
    forall(member(File, Files), load_file(File)),
    ( Mode == check -> retractall(active(_)) ; true ),
    flush,
    findall(Q, query_json(Q), Queries),
    findall(N, note(N), Notes0),
    maplist(note_json, Notes0, Notes),
    ( errors(Count) -> true ; Count = 0 ),
    to_json(_{queries: Queries, notes: Notes, errors: Count}, Json).

load_file(Path) :-
    catch(user:load_files(Path, [silent(true), if(true)]), E, load_failed(E)).

load_failed(unwind(Halt)) :-
    !,
    throw(unwind(Halt)).
load_failed(E) :-
    print_message(error, E).

query_json(_{n: N, main: Main, file: File, text: Text, from: From, to: To}) :-
    found_query(N, _, _, range(From, To)),
    query_info(N, File, Text),
    ( main_query(N) -> Main = true ; Main = false ).

% The program's own `term_expansion` is called first and ours last, on what
% remains. `?- Goal.` is a query: recorded, then run by solve/3. In `check`
% mode a directive is dropped unless it declares something.
:- multifile system:term_expansion/2.
:- dynamic system:term_expansion/2.

system:term_expansion(Term, Expansion) :-
    pg_playground:active(Mode),
    pg_playground:expand(Mode, Term, Expansion).

expand(_, (?- Goal), []) :-
    !,
    record_query(Goal).
expand(_, (:- initialization(Goal, main)), []) :-
    !,
    record_query(Goal),
    aggregate_all(count, found_query(_, _, _, _), Count),
    assertz(main_query(Count)).
% How SWISH, the web page of SWI-Prolog, is told to draw answers. Each renderer is taken, and `drawing` knows one.
expand(_, (:- use_rendering(Renderer)), []) :-
    !,
    assertz(rendering(Renderer, [])).
expand(_, (:- use_rendering(Renderer, Options)), []) :-
    !,
    assertz(rendering(Renderer, Options)).
% SWI-Prolog would leave the rest of the program unread, and say no line.
expand(_, (:- include(File)), []) :-
    ground(File),
    \+ exists_source(File),
    !,
    print_message(error, error(existence_error(source_sink, File), _)).
expand(check, (:- Directive), Expansion) :-
    !,
    ( safe_directive(Directive) -> Expansion = (:- Directive) ; Expansion = [] ).
expand(check, Clause, []) :-
    hook_clause(Clause).

record_query(Goal) :-
    prolog_load_context(variable_names, Bindings),
    prolog_load_context(term_position, '$stream_position'(From, _, _, _)),
    prolog_load_context(stream, Stream),
    stream_property(Stream, position('$stream_position'(To, _, _, _))),
    aggregate_all(count, found_query(_, _, _, _), Count),
    N is Count + 1,
    assertz(found_query(N, Goal, Bindings, range(From, To))),
    source_location(Path, _),
    file_base_name(Path, File),
    format(string(Text), '?- ~W.',
           [Goal, [quoted(true), variable_names(Bindings), spacing(next_argument)]]),
    assertz(query_info(N, File, Text)).

                /*******************************
                *     CHECKING RUNS NOTHING    *
                *******************************/

% Checking happens while the reader types, so nothing of the program may
% run. Besides the directives (safe_directive/1), SWI-Prolog calls code of
% the program for
%
%   - a `:- if(Goal)` or `:- elif(Goal)` condition: `$eval_if` is replaced by
%     condition/1, which calls only what library(sandbox) accepts, for a
%     bounded number of inferences, and otherwise takes the condition as false;
%   - a hook the program defines: term_expansion and goal_expansion (in any
%     module), clauses for a predicate of `user`, `system` or `prolog` that
%     is multifile (message_hook, portray, file_search_path, ...), and any
%     clause qualified with another module (`prolog:message//1`).
%     hook_clause/1 drops those clauses.
guard :-
    retractall(hook(_, _)),
    forall(( member(Module, [user, system, prolog]),
             current_predicate(Module:Name/Arity),
             functor(Head, Name, Arity),
             predicate_property(Module:Head, multifile)
           ),
           assertz(hook(Name, Arity))),
    '$expand':redefine_system_predicate('$eval_if'(_)),
    assertz(('$expand':'$eval_if'(Goal) :- pg_playground:condition(Goal))).

condition(Goal) :-
    prolog_load_context(module, Module),
    catch(( use_module(library(sandbox), [safe_goal/1]),
            safe_goal(Module:Goal),
            call_with_inference_limit(Module:Goal, 1000000, Result),
            Result \== inference_limit_exceeded
          ),
          _, fail),
    !.

hook_clause(Clause) :-
    callable(Clause),
    rule_head(Clause, Head0, Extra),
    nonvar(Head0),
    (   Head0 = Module:Head
    ->  (   nonvar(Module), ( Module == user ; prolog_load_context(module, Module) )
        ->  hook_head(Head, Extra)
        ;   true
        )
    ;   hook_head(Head0, Extra)
    ).

% A DCG rule's head has two more arguments than its nonterminal.
rule_head((Head :- _), Head, 0) :- !.
rule_head((Head0 --> _), Head, 2) :-
    !,
    ( nonvar(Head0), Head0 = (Head, _) -> true ; Head = Head0 ).
rule_head(Head, Head, 0).

hook_head(Head, Extra) :-
    callable(Head),
    functor(Head, Name, Arity0),
    Arity is Arity0 + Extra,
    (   memberchk(Name, [term_expansion, goal_expansion])
    ;   hook(Name, Arity)
    ),
    !.

% What may run while the program is only being checked: declarations.
safe_directive((A, B)) :-
    !,
    safe_directive(A),
    safe_directive(B).
safe_directive(Directive) :-
    callable(Directive),
    functor(Directive, Name, _),
    memberchk(Name,
              [ module, use_module, ensure_loaded, dynamic, discontiguous,
                multifile, table, public, op, license, set_prolog_flag,
                style_check, meta_predicate, module_transparent,
                thread_local, volatile, noprofile, det, encoding, set_module
              ]).

                /*******************************
                *           MESSAGES           *
                *******************************/

% Messages of kind error and warning are ours: printed in the toplevel's
% form but without its thread tag, or, when checking, kept as notes. Those of
% the page's tests go into their report.
:- multifile user:message_hook/3.
:- dynamic user:message_hook/3.

user:message_hook(plunit(Event), _, _) :-
    pg_playground:active(test),
    ( stream_property(_, alias(pg_tests)) -> pg_playground:told(Event) ; true ).
user:message_hook(Term, Kind, Lines) :-
    memberchk(Kind, [error, warning]),
    pg_playground:active(Mode),
    pg_playground:on_message(Mode, Term, Kind, Lines).

% Variables of a query or a directive are not clause variables.
on_message(_, singletons(Directive, _), _, _) :-
    nonvar(Directive),
    ( Directive = (?- _) ; Directive = (:- _) ),
    !.
on_message(Mode, Term0, Kind, _) :-
    own_frames(Term0, Term),
    Term \== Term0,
    !,
    message_lines(Term, Lines),
    on_message(Mode, Term, Kind, Lines).
on_message(Mode, Term, Kind, Lines0) :-
    ( Kind == error -> count_error ; true ),
    what_there_is(Term, Lines0, Lines),
    ( location(Term, Loc) -> true ; Loc = none ),
    (   memberchk(Mode, [check, test])
    ->  message_text(Lines, Text),
        note_for(Term, Kind, Loc, Text)
    ;   print_located(Kind, Loc, Lines)
    ).

% A library that is not there: the message also says which the site added.
what_there_is(error(existence_error(source_sink, library(_)), _), Lines0, Lines) :-
    available(Names),
    !,
    append(Lines0, [nl, 'Beside SWI-Prolog\'s own, this playground has ~w'-[Names]], Lines).
% `:=` of library(wasm), which evaluates JavaScript in the page.
what_there_is(error(js_eval_error(_, _), _), _, Lines) :-
    !,
    Lines = ['A program here has no web page, and calls no JavaScript with :='-[]].
what_there_is(_, Lines, Lines).

% The stack that an overflow tells of, up to the reader's outermost goal: what called that is
% this file and SWI-Prolog's loader.
own_frames(initialization_error(Goal, Error0, Place), initialization_error(Goal, Error, Place)) :-
    own_frames(Error0, Error).
own_frames(error(resource_error(What), Context0), error(resource_error(What), Context)) :-
    is_dict(Context0),
    get_dict(stack, Context0, Frames0),
    reverse(Frames0, Outer0),
    without_callers(Outer0, Outer),
    Outer = [_|_],
    reverse(Outer, Frames),
    put_dict(stack, Context0, Frames, Context).

without_callers(Frames0, Frames) :-
    append(_, [frame(_, pg_playground:_, _)|Frames1], Frames0),
    \+ memberchk(frame(_, pg_playground:_, _), Frames1),
    !,
    without_system(Frames1, Frames).
without_callers(Frames0, Frames) :-
    without_system(Frames0, Frames).

without_system([frame(_, Module:Goal, _)|Frames0], Frames) :-
    callable(Goal),
    functor(Goal, Name, _),
    (   memberchk(Module, [solution_sequences, '$syspreds'])
    ;   Module == system,
        (   memberchk(Name, [catch, catch_with_backtrace, setup_call_cleanup])
        ;   sub_atom(Name, 0, _, _, '$')
        )
    ),
    !,
    without_system(Frames0, Frames).
without_system(Frames, Frames).

message_lines(Term, Lines) :-
    phrase('$messages':translate_message(Term), Lines).

count_error :-
    ( retract(errors(N)) -> true ; N = 0 ),
    N1 is N + 1,
    assertz(errors(N1)).

print_located(Kind, Loc, Lines) :-
    msg_prefix(Kind, Prefix),
    message_text(Lines, Text),
    split_string(Text, "\n", "", Rows),
    (   Loc = at(File, Line, _, _),
        Rows = [First|_],
        \+ ( atom_concat(File, ':', Own), sub_string(First, 0, _, _, Own) )
    ->  format(user_error, '~w~w:~d:~n', [Prefix, File, Line]),
        atom_concat(Prefix, '   ', Body)
    ;   Body = Prefix
    ),
    forall(member(Row, Rows), format(user_error, '~w~w~n', [Body, Row])).

msg_prefix(error, 'ERROR: ').
msg_prefix(warning, 'Warning: ').

message_text(Lines, Text) :-
    with_output_to(string(Text0),
                   print_message_lines(current_output, '', Lines)),
    split_string(Text0, "", " \n", [Text1]),
    atomic_list_concat(Parts, '/work/', Text1),
    atomic_list_concat(Parts, Text2),
    atom_string(Text2, Text).

% A position, `at(File, Line, From, To)`: the file's base name, the 1-based
% line and the character offsets. Where the loader is reading, or a syntax
% error's own.
location(error(syntax_error(_), Context), at(File, Line, From, To)) :-
    nonvar(Context),
    (   Context = file(_, Line, _, From)
    ;   Context = stream(_, Line, _, From)
    ),
    !,
    To is From + 1,
    (   source_location(Path, _) -> file_base_name(Path, File) ; File = 'main.pl' ).
location(_, at(File, Line, From, To)) :-
    source_location(Path, _),
    sub_atom(Path, 0, _, _, '/work/'),
    file_base_name(Path, File),
    prolog_load_context(term_position, '$stream_position'(From, Line, _, _)),
    (   prolog_load_context(stream, Stream),
        stream_property(Stream, position('$stream_position'(To, _, _, _)))
    ->  true
    ;   To = From
    ).

note_for(Term, Kind, at(File, _, From, To), Text) :-
    !,
    code(Term, Code, Names),
    assertz(note(d(Kind, Code, Text, File, From, To, Names))).
note_for(Term, Kind, none, Text) :-
    code(Term, Code, Names),
    assertz(note(d(Kind, Code, Text, '', 0, 0, Names))).

% A short code for the warnings the editor can place more exactly.
code(error(syntax_error(_), _), syntax, []) :- !.
code(singletons(_, Names), singletons, Names) :- is_list(Names), !.
code(singletons(Names), singletons, Names) :- is_list(Names), !.
code(Term, Code, []) :-
    (   compound(Term)
    ->  functor(Term, Code, _)
    ;   Code = other
    ).

note_json(d(Kind, Code, Text, File, From, To, Names),
          _{severity: Kind, code: Code, message: Text, file: File,
            from: From, to: To, names: Names}).

                /*******************************
                *            TESTS             *
                *******************************/

tests(File, Json) :-
    open('/dev/pgtests', write, _, [alias(pg_tests), buffer(line), encoding(utf8)]),
    findall(Unit,
            ( plunit:current_test_unit(Unit, _), plunit:unit_file(Unit, File) ),
            Units),
    forall(( member(Unit, Units),
             plunit:current_unit(Unit, _, _, UnitOptions),
             \+ memberchk(blocked(_), UnitOptions),
             plunit:current_test(Unit, Test, Line, _, Options),
             memberchk(blocked(Reason), Options) ),
           assertz(blocked(Line, Unit:Test, Reason))),
    ignore(plunit:run_tests(Units)),
    blocked_before(inf),
    say(end, ''),
    to_json(_{}, Json).

% What plunit says as it goes. A test that leaves a choice point has passed, as
% for plunit, which warns; a blocked one is told in its place among the others.
told(begin(Unit:Test, _:Line, _)) =>
    blocked_before(Line),
    retractall(assertion(_)),
    say(begin, Unit:Test).
told(progress(_, passed, _, _)) =>
    say(ok, '').
told(nondet(_, _, _)) =>
    say(ok, '').
told(progress(Unit:Test, fixme(_), _, _)) =>
    plunit:current_test(Unit, Test, _, _, Options),
    memberchk(fixme(Reason), Options),
    say(skip, Reason).
told(blocked(unit(Unit, Reason))) =>
    say(begin, Unit),
    say(skip, Reason).
told(failed_assertion(Unit:_, _, _, _, Reason, Goal)) =>
    phrase(plunit:assertion_reason(Reason), Failed),
    phrase(plunit:assertion_goal(Unit, Goal), Asserted),
    append(Failed, [nl|Asserted], Lines),
    message_text(['assertion'-[]|Lines], Text),
    assertz(assertion(Text)).
told(failed(_, _, _, assertion, _, _)) =>
    findall(Text, retract(assertion(Text)), Texts),
    atomic_list_concat(Texts, '\n', All),
    say(failed, All).
told(failed(Unit:_, _, _, Failure0, _, _)) =>
    in_tests(Unit, Failure0, Failure),
    phrase(plunit:failure(Failure), Lines),
    message_text(Lines, Text),
    say(failed, Text).
told(timeout(_, _, _, Limit, _)) =>
    phrase(plunit:timeout(Limit), Lines),
    message_text(Lines, Text),
    say(failed, Text).
% None of the unit's tests runs then.
told(error(Where, unit(Unit), _, What0)) =>
    say(begin, Unit),
    in_tests(Unit, What0, What),
    ( What = throw(Error) -> message_to_string(Error, Text) ; Text = failed ),
    format(atom(Said), '~w: ~w', [Where, Text]),
    say(failed, Said).
told(_) =>
    true.

% Tells the blocked tests above this line of the tests' file that were not told yet.
blocked_before(Line) :-
    forall(( blocked(At, Name, Reason), At < Line ),
           ( retract(blocked(At, Name, Reason)), say(begin, Name), say(skip, Reason) )).

% The tests are in a module of their unit's, which the message need not name.
in_tests(Unit, throw(error(existence_error(procedure, Module:PI), _)),
         throw(error(existence_error(procedure, PI), _))) :-
    plunit:unit_module(Unit, Module),
    !.
in_tests(_, Failure, Failure).

say(Event, Term) :-
    format(string(Text), '~w', [Term]),
    replaced(Text, "\\", '\\\\', Text1),
    replaced(Text1, "\n", '\\n', Line),
    format(pg_tests, '~w ~w~n', [Event, Line]).

replaced(Text, From, To, Changed) :-
    split_string(Text, From, "", Parts),
    atomic_list_concat(Parts, To, Changed).

                /*******************************
                *           QUERIES            *
                *******************************/

% Runs the query N for at most Limit inferences and answers: `status` (true, false, error or limit), the
% variables, the rows (one list of texts per answer), the drawings (a list per
% answer too), the residual goals of each, and whether more answers exist.
solve(N, Max, Limit, Json) :-
    found_query(N, Goal, Bindings, _),
    !,
    include(shown, Bindings, Shown),
    maplist(binding, Shown, Names, Vars),
    Max1 is Max + 1,
    (   catch(findall(Res-Row,
                      limit(Max1, answer(Goal, Names, Vars, Limit, Res, Row)),
                      Pairs),
              Error0,
              ( Error0 = unwind(_) -> throw(Error0) ; true ))
    ->  true
    ;   Pairs = []
    ),
    flush,
    (   nonvar(Error0)
    ->  without_context(Error0, Error),
        print_message(error, Error),
        flush,
        Answer = _{status: "error", vars: Names, rows: [], more: false}
    ;   outcome(Pairs, Max, Names, Answer)
    ),
    to_json(Answer, Json).
solve(_, _, _, Json) :-
    to_json(_{status: "error", vars: [], rows: [], more: false}, Json).

binding(Name=Var, Name, Var).

% An unknown procedure in a query is reported against `catch/3`, which
% called it: the message reads better without.
without_context(error(existence_error(procedure, PI), _), error(existence_error(procedure, PI), _)) :- !.
without_context(Error, Error).

shown(Name=_) :-
    \+ sub_atom(Name, 0, _, _, '_').

answer(Goal, Names, Vars, Limit, Res, Row) :-
    call_with_inference_limit(user:Goal, Limit, Res0),
    (   Res0 == inference_limit_exceeded
    ->  Res = limit,
        Row = []
    ;   Res = answer,
        row(Names, Vars, Row)
    ).

outcome(Pairs, Max, Names, Answer) :-
    (   append(Pairs1, [limit-_], Pairs)
    ->  Limited = true
    ;   Pairs1 = Pairs,
        Limited = false
    ),
    length(Pairs1, Count),
    (   Count > Max
    ->  length(Kept, Max),
        append(Kept, _, Pairs1),
        More = true
    ;   Kept = Pairs1,
        More = false
    ),
    pairs_values(Kept, Rows0),
    maplist(row_parts, Rows0, Rows, Drawings, Residuals),
    (   Limited == true
    ->  Status = "limit"
    ;   Kept == []
    ->  Status = "false"
    ;   Status = "true"
    ),
    Answer = _{status: Status, vars: Names, rows: Rows, drawings: Drawings,
               residuals: Residuals, more: More}.

row_parts(row(Values, Drawings, Residual), Values, Drawings, Residual).

% One answer as text. Variables still unbound are named `_A`, `_B`, … (`_`
% when they occur once), the same names in every cell; constraints
% attached to them are listed as goals, and so is a part that contains itself
% and is no variable of the query (`_S1 = f(_S1)`).
row(Names, Vars, Row) :-
    copy_term(Vars, Copy0, Goals0),
    maplist(unqualified, Goals0, Goals1),
    findall(row(Texts, Drawings, Joined),
            ( finite(Names, Copy0-Goals1, Copy, Goals),
              maplist(name_query_variable, Names, Copy),
              name_variables(Copy-Goals),
              maplist(show, Copy, Texts),
              maplist(drawing, Copy, Drawings),
              maplist(show, Goals, GoalTexts),
              atomic_list_concat(GoalTexts, ', ', Joined)
            ),
            [Row]).

% A term that contains itself has no end: as in SWI-Prolog's toplevel, the
% place where it starts again has a name.
finite(_, Values-Goals, Values, Goals) :-
    acyclic_term(Values-Goals),
    !.
finite(Names, Term, Values, Goals) :-
    '$factorize_term'(Term, Skeletons-Goals0, Parts0),
    cycles(Parts0, Parts),
    maplist(named_cycle(Parts), Names, Skeletons, Values),
    foldl(name_part, Parts, 1, _),
    exclude(of_the_query, Parts, Rest),
    append(Goals0, Rest, Goals).

% Parts that only occur twice are written twice.
cycles([], []).
cycles([Var=Value|Parts0], Parts) :-
    (   Var = Value,
        acyclic_term(Value)
    ->  cycles(Parts0, Parts)
    ;   Parts = [Var=Value|Parts1],
        cycles(Parts0, Parts1)
    ).

named_cycle(Parts, Name, Skeleton, Value) :-
    (   var(Skeleton),
        member(Var=Value0, Parts),
        Var == Skeleton
    ->  Var = '$VAR'(Name),
        Value = Value0
    ;   Value = Skeleton
    ).

name_part(Var=_, I0, I) :-
    (   var(Var)
    ->  format(atom(Name), '_S~d', [I0]),
        Var = '$VAR'(Name),
        I is I0 + 1
    ;   I = I0
    ).

of_the_query('$VAR'(Name)=_) :-
    \+ sub_atom(Name, 0, _, _, '_S').

unqualified(_:Goal, Goal) :- !.
unqualified(Goal, Goal).

% A variable the query names and the answer leaves unbound shows as its name.
name_query_variable(Name, Var) :-
    (   var(Var) -> Var = '$VAR'(Name) ; true ).

name_variables(Term) :-
    ( acyclic_term(Term) -> term_singletons(Term, Singles) ; Singles = [] ),
    bind_all(Singles, '_'),
    term_variables(Term, Shared),
    name_shared(Shared, 0).

bind_all([], _).
bind_all([V|Vs], Name) :-
    V = '$VAR'(Name),
    bind_all(Vs, Name).

name_shared([], _).
name_shared([V|Vs], I) :-
    Letter is 0'A + I mod 26,
    Suffix is I // 26,
    char_code(Char, Letter),
    (   Suffix =:= 0
    ->  format(atom(Name), '_~w', [Char])
    ;   format(atom(Name), '_~w~d', [Char, Suffix])
    ),
    V = '$VAR'(Name),
    I1 is I + 1,
    name_shared(Vs, I1).

show(Term, Text) :-
    show(true, Term, Text).

show(Quoted, Term, Text) :-
    format(string(Text), '~W',
           [ Term,
             [ quoted(Quoted), portray(true), numbervars(true), max_depth(30),
               spacing(next_argument)
             ]
           ]).

                /*******************************
                *             TREES            *
                *******************************/

% A value as a tree, where the program has `:- use_rendering(svgtree)`: as SWISH
% does, each term that has arguments, and a list as the terms that it is made
% of. null for any other value, and for one of more than 300 nodes.
drawing(Term, Tree) :-
    rendering(svgtree, Options),
    arguments(Term, Options, _, _),
    length(Room, 300),
    phrase(node(Term, Options, Tree), Room, _),
    !.
drawing(_, null).

% Each node takes a place of those that there are.
node(Term, Options, _{label: Label, children: Children}) -->
    [_],
    {   arguments(Term, Options, Name, Arguments)
    ->  true
    ;   Name = Term,
        Arguments = []
    },
    { show(false, Name, Label) },
    nodes(Arguments, Options, Children).

nodes([], _, []) --> [].
nodes([Term|Terms], Options, [Node|Nodes]) -->
    node(Term, Options, Node),
    nodes(Terms, Options, Nodes).

arguments(Term, Options, Name, Arguments) :-
    compound(Term),
    Term \= '$VAR'(_),
    \+ is_dict(Term),
    \+ ( is_list(Term), is_list(Options), memberchk(list(false), Options) ),
    compound_name_arguments(Term, Name, Arguments),
    Arguments = [_|_].

                /*******************************
                *             PROOFS           *
                *******************************/

% The first answer of the N-th query, with the clauses of the program that
% prove it: a vanilla meta-interpreter. Built-ins and library predicates are
% leaves, called as they are. A cut is taken as `true`, so a program that
% needs its cuts to choose the right clause may show another proof than the
% one it found.
proof(N, Limit, Json) :-
    found_query(N, Goal, _, _),
    query_info(N, _, Text),
    flag(pg_steps, _, 0),
    catch(call_with_inference_limit(prove_query(Goal, Kids), Limit, Result),
          Error, true),
    (   nonvar(Error), Error == pg_too_large
    ->  Answer = _{status: "large"}
    ;   nonvar(Error), Error \= unwind(_)
    ->  asserta(active(run)),
        print_message(error, Error),
        retractall(active(_)),
        flush,
        Answer = _{status: "error"}
    ;   nonvar(Error)
    ->  throw(Error)
    ;   Result == inference_limit_exceeded
    ->  Answer = _{status: "limit"}
    ;   findall(Dict,
                ( name_variables(Kids),
                  maplist(tree_dict, Kids, Children),
                  Dict = _{label: Text, kind: "query", line: -1,
                           children: Children}
                ),
                [Tree]),
        Answer = _{status: "true", tree: Tree}
    ),
    to_json(Answer, Json).
proof(_, _, Json) :-
    to_json(_{status: "false"}, Json).

prove_query(Goal, Kids) :-
    once(body(Goal, 0, Kids)).

body(Goal, _, _) :-
    var(Goal),
    !,
    throw(error(instantiation_error, _)).
body(true, _, []) :- !.
body(!, _, []) :- !.
body((A, B), D, Kids) :-
    !,
    body(A, D, KA),
    body(B, D, KB),
    append(KA, KB, Kids).
body((If -> Then ; Else), D, Kids) :-
    !,
    (   body(If, D, KIf)
    ->  body(Then, D, KThen),
        append(KIf, KThen, Kids)
    ;   body(Else, D, Kids)
    ).
body((If -> Then), D, Kids) :-
    !,
    body(If, D, KIf),
    body(Then, D, KThen),
    append(KIf, KThen, Kids).
body((A ; B), D, Kids) :-
    !,
    (   body(A, D, Kids) ; body(B, D, Kids) ).
body(_:Goal, D, Kids) :-
    !,
    body(Goal, D, Kids).
body(Goal, D, [Tree]) :-
    prove(Goal, D, Tree).

prove(Goal, D, Tree) :-
    flag(pg_steps, Steps, Steps + 1),
    (   Steps >= 300 -> throw(pg_too_large) ; true ),
    (   callable(Goal), program_predicate(Goal)
    ->  ( D < 40 -> true ; throw(pg_too_large) ),
        D1 is D + 1,
        clause(user:Goal, Body, Ref),
        clause_line(Ref, Line),
        body(Body, D1, Kids),
        (   Body == true -> Kind = fact ; Kind = rule ),
        Tree = node(Goal, Kind, Line, Kids)
    ;   call(user:Goal),
        Tree = node(Goal, builtin, -1, [])
    ).

clause_line(Ref, Line) :-
    clause_property(Ref, file('/work/main.pl')),
    clause_property(Ref, line_count(L)),
    !,
    Line is L - 1.
clause_line(_, -1).

tree_dict(node(Goal, Kind, Line, Kids),
          _{label: Label, kind: Kind, line: Line, children: Children}) :-
    finite([], []-[Goal], _, Goals),
    maplist(show, Goals, Texts),
    atomic_list_concat(Texts, ', ', Label0),
    atom_string(Label0, Label),
    maplist(tree_dict, Kids, Children).

                /*******************************
                *         UNDEFINED CALLS      *
                *******************************/

% Calls in the program to predicates that nothing defines (what
% library(check)'s list_undefined finds), each with the character offsets of
% the callee's name in main.pl.
:- dynamic undefined_call/4.

undefined(Json) :-
    flush,
    retractall(undefined_call(_, _, _, _)),
    use_module(library(prolog_codewalk)),
    catch(prolog_walk_code([ undefined(trace),
                             on_trace(pg_playground:found_undefined),
                             module(user),
                             source(true)
                           ]),
          _, true),
    findall(_{name: Name, arity: Arity, module: Module, from: From, to: To},
            undefined_call(Module-Name, Arity, From, To),
            Calls),
    to_json(_{calls: Calls}, Json).

found_undefined(Callee, _Caller, Location) :-
    Location = clause_term_position(Clause, term_position(_, _, From, To, _)),
    clause_property(Clause, file('/work/main.pl')),
    strip_module(Callee, Module0, Head),
    functor(Head, Name, Arity),
    (   Module0 == user -> Module = '' ; Module = Module0 ),
    (   undefined_call(Module-Name, Arity, From, To)
    ->  true
    ;   assertz(undefined_call(Module-Name, Arity, From, To))
    ).

                /*******************************
                *        HOVER, COMPLETION     *
                *******************************/

% What the program or the system knows about Name/Arity (Arity -1: any).
hover(Name, Arity, Json) :-
    findall(Arity1, known_arity(Name, Arity, Arity1), Arities0),
    sort(Arities0, Arities),
    findall(Item, ( member(A, Arities), describe(Name, A, Item) ), Items),
    to_json(_{items: Items}, Json).

known_arity(_, Arity, Arity) :-
    Arity >= 0,
    !.
known_arity(Name, _, Arity) :-
    (   current_predicate(user:Name/Arity)
    ;   current_predicate(system:Name/Arity)
    ;   library_predicate(Name, Arity, _)
    ).

describe(Name, Arity, Item) :-
    functor(Head, Name, Arity),
    (   program_predicate(Head)
    ->  program_item(Head, Name, Arity, Item)
    ;   predicate_property(system:Head, built_in)
    ->  (   predicate_property(system:Head, iso) -> Iso = true ; Iso = false ),
        Item = _{name: Name, arity: Arity, kind: "built-in", iso: Iso}
    ;   predicate_property(user:Head, imported_from(Module))
    ->  Item = _{name: Name, arity: Arity, kind: "library", library: Module}
    ;   library_predicate(Name, Arity, Path)
    ->  file_base_name(Path, Base),
        file_name_extension(Library, _, Base),
        Item = _{name: Name, arity: Arity, kind: "library", library: Library}
    ).

program_predicate(Head) :-
    predicate_property(user:Head, defined),
    \+ predicate_property(user:Head, imported_from(_)),
    (   predicate_property(user:Head, file(File)),
        sub_atom(File, 0, _, _, '/work/')
    ->  true
    ;   predicate_property(user:Head, dynamic),
        \+ predicate_property(user:Head, multifile)
    ).

program_item(Head, Name, Arity, _{name: Name, arity: Arity, kind: "program",
                                   dynamic: Dynamic, clauses: Heads,
                                   total: Total, line: Line}) :-
    (   clause(user:Head, _, Ref) -> clause_line(Ref, Line) ; Line = -1 ),
    (   predicate_property(user:Head, dynamic) -> Dynamic = true ; Dynamic = false ),
    findall(Text, clause_head(Head, Text), All),
    length(All, Total),
    (   Total > 8
    ->  length(Heads, 8),
        append(Heads, _, All)
    ;   Heads = All
    ).

clause_head(Head, Text) :-
    clause(user:Head, _),
    copy_term(Head, Copy),
    numbervars(Copy, 0, _),
    format(string(Text), '~W.',
           [Copy, [quoted(true), numbervars(true), spacing(next_argument)]]).

library_predicate(Name, Arity, Path) :-
    '$autoload':load_library_index(Name, Arity),
    '$autoload':library_index(Head, _, Path0),
    functor(Head, Name, Arity),
    Path = Path0.

% Candidates for the atom being typed: the program's predicates first, then
% built-ins, then library predicates, grouped by name.
complete(Prefix, Json) :-
    findall(Name-Arity-Kind, candidate(Prefix, Name, Arity, Kind), Found0),
    sort(Found0, Found),
    group_candidates(Found, Items1),
    first(60, Items1, Items),
    to_json(_{items: Items}, Json).

first(N, List, Prefix) :-
    length(Prefix, N),
    append(Prefix, _, List),
    !.
first(_, List, List).

candidate(Prefix, Name, Arity, "program") :-
    current_predicate(user:Name/Arity),
    sub_atom(Name, 0, _, _, Prefix),
    functor(Head, Name, Arity),
    program_predicate(Head).
candidate(Prefix, Name, Arity, "built-in") :-
    current_predicate(system:Name/Arity),
    sub_atom(Name, 0, _, _, Prefix),
    \+ sub_atom(Name, 0, _, _, '$'),
    functor(Head, Name, Arity),
    predicate_property(system:Head, built_in),
    \+ program_predicate(Head).
candidate(Prefix, Name, Arity, Kind) :-
    current_predicate(user:Name/Arity),
    sub_atom(Name, 0, _, _, Prefix),
    functor(Head, Name, Arity),
    predicate_property(user:Head, imported_from(Module)),
    format(string(Kind), 'library(~w)', [Module]).
candidate(Prefix, Name, Arity, Kind) :-
    Prefix \== '',
    '$autoload':load_library_index(_, _),
    '$autoload':library_index(Head, _, Path),
    functor(Head, Name, Arity),
    sub_atom(Name, 0, _, _, Prefix),
    file_base_name(Path, Base),
    file_name_extension(Library, _, Base),
    format(string(Kind), 'library(~w)', [Library]).

group_candidates(Found, Items) :-
    findall(Name, member(Name-_-_, Found), Names0),
    sort(Names0, Names),
    findall(Rank-Item,
            ( member(Name, Names),
              findall(Arity-Kind, member(Name-Arity-Kind, Found), Pairs),
              item(Name, Pairs, Rank, Item)
            ),
            Ranked),
    keysort(Ranked, Sorted),
    pairs_values(Sorted, Items).

item(Name, Pairs, Rank, _{name: Name, arities: Arities, kind: Kind}) :-
    findall(A, member(A-_, Pairs), Arities0),
    sort(Arities0, Arities),
    (   member(_-"program", Pairs) -> Rank = 0, Kind = "program"
    ;   member(_-"built-in", Pairs) -> Rank = 1, Kind = "built-in"
    ;   Pairs = [_-Kind|_], Rank = 2
    ).

to_json(Dict, Json) :-
    with_output_to(atom(Json),
                   json_write_dict(current_output, Dict, [width(0)])).
