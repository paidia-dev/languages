/**
 * Checks that the reader's input reaches an Erlang program, on each of the package's virtual
 * machines: the `run` output takes `stdin` and `argv`, and the program reads the first with
 * `io:get_line`, `io:fread` and `io:read`, the second as the argument of `main/1`; that a run
 * leaves nothing to the next; what each virtual machine does where it is not the ordinary one
 * (behaviours.check.ts); that two at once do not mix; and that many in a row leave no memory taken.
 * Run by the `erlang-input` check:
 *
 *   node languages/erlang/input.check.ts <package-dir>
 */
import { behaviours } from "./behaviours.check.ts";
import {
  checkEditor,
  checkHidden,
  checkInput,
  checkMemory,
  checkTogether,
} from "./input-cases.check.ts";

const dir = process.argv[2];
if (!dir) throw new Error("usage: input.check.ts <package-dir>");

await checkInput(dir, 2, [
  {
    name: "a line of stdin and the arguments reach the program",
    text: 'main(Args) -> io:format("~ts~p~n", [io:get_line(""), Args]).\n',
    stdin: "Zoë\n",
    argv: ["two words", "x"],
    prints: 'Zoë\n["two words","x"]\n',
  },
  {
    name: "io:fread and io:read take terms, io:get_line the rest, then eof",
    text: `main(_) ->
    {ok, [N, M]} = io:fread("", "~d ~f"),
    {ok, Term} = io:read(""),
    io:format("~p ~p ", [N + M, Term]),
    io:format("~p", [[io:get_line("") || _ <- [1, 2, 3]]]).
`,
    stdin: "3 4.5\n{a, [1]}.\nlast\n",
    prints: '7.5 {a,[1]} ["last\\n",eof,eof]',
  },
  {
    name: "with no input the program sees an empty stdin and no arguments",
    text: 'main(Args) -> io:format("~p ~p", [io:get_line("> "), Args]).\n',
    prints: "> eof []",
  },
  {
    name: "without an input text the reader is asked for each line that is needed",
    text: `main(_) ->
    {ok, [N, M]} = io:fread("n m? ", "~d ~d"),
    io:format("~p ~ts|~p ~p", [N + M, io:get_chars("", 6), length(io:get_line("> ")), io:get_line("> ")]).
`,
    // 6 characters are more than the third line has, and the fourth is longer than a part of a message.
    answers: ["1", "2", "Zoë", `é ${"x".repeat(5000)}`],
    prints: "n m? > > 3 Zoë\né |5001 eof",
  },
  {
    name: "a run leaves a process, a persistent term and a level of the logger's",
    text: `main(_) ->
    register(left, spawn(fun() -> receive never -> ok end end)),
    persistent_term:put(left, 1),
    logger:set_primary_config(level, none),
    io:format("left").
`,
    stdin: "unread\n",
    prints: "left",
  },
  {
    name: "the next run sees nothing of them, or of the last one's input",
    text: `main(_) ->
    Level = maps:get(level, logger:get_primary_config()),
    io:format("~p ~p ~p ~p", [io:get_line(""), whereis(left), persistent_term:get(left, none), Level]).
`,
    stdin: "again\n",
    prints: '"again\\n" undefined none notice',
  },
  ...behaviours,
]);

await checkHidden(dir, 2, [
  {
    name: "an exception and a crash report after hidden lines",
    text: `help(X) ->
    io:nl(), hd(X).
main(None) ->
    {_, R} = spawn_monitor(fun() -> 1 = length(R0 = [1, 2]), R0 end),
    receive {'DOWN', R, _, _, _} -> io:format("~s:~p~n", [?FILE, ?LINE]) end,
    help(None),
    ok.
`,
    says: [
      "main.erl:3\n",
      '{file,"main.erl"},{line,2}',
      "exception error: bad argument",
      "hidden.erl:2",
      "in call from main:main/1 (main.erl:4)",
    ],
    places: [[5, "exception error: bad argument"]],
  },
  {
    name: "errors of the compiler's after hidden lines",
    text: "help(X) ->\n    Y.\nmain(_) ->\n    Z.\n",
    says: ["hidden.erl:2:5: variable 'Y' is unbound\n", "main.erl:2:5: variable 'Z' is unbound\n"],
    places: [
      [1, "hidden.erl: variable 'Y' is unbound"],
      [3, "variable 'Z' is unbound"],
    ],
  },
  {
    name: "a missing parenthesis is one error",
    text: 'help() ->\n    ok.\nmain(_) ->\n    io:format("a".\n',
    says: ["main.erl:2:18: syntax error before: '.'\n"],
    places: [[3, "syntax error before: '.'"]],
  },
]);

await checkTogether(dir, 2, {
  waits: (first, ms, last) =>
    [
      "main(_) ->",
      `    register(same, self()), io:format("${first}~n"),`,
      `    timer:sleep(${ms}), true = whereis(same) =:= self(), io:format("${last}~n").`,
      "",
    ].join("\n"),
  forever: 'main(_) -> register(same, self()), io:format("ready~n"), receive never -> ok end.\n',
  busy: {
    prints: 'main(_) -> loop(0).\nloop(N) -> io:format("~p~n", [N]), loop(N + 1).\n',
    computes: 'main(_) -> io:format("ready~n"), loop(0).\nloop(N) -> loop(N + 1).\n',
    "sorts long lists": `main(_) -> io:format("ready~n"), loop().
loop() -> lists:sort([N * 7919 rem 300007 || N <- lists:seq(1, 300000)]), loop().
`,
    "sends to itself": `main(_) -> io:format("ready~n"), loop(0).
loop(N) -> self() ! {n, N}, loop(N + 1).
`,
    "starts processes": `main(_) -> io:format("ready~n"), loop().
loop() -> spawn(fun() -> receive never -> ok end end), loop().
`,
  },
});

await checkEditor(dir, 2);

const plain = 'main(_) -> io:format("done").\n';
const timed = 'main(_) -> erlang:send_after(3_600_000, self(), late), io:format("done").\n';
await checkMemory(dir, 0, 30, timed);
await checkMemory(dir, 1, 200, plain);
await checkMemory(dir, 1, 100, timed);
