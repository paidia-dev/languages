/**
 * The behaviours the input check runs on each virtual machine: OTP's own (a supervisor, a state
 * machine, an event manager), what AtomVM needed a patch or a module of ours for, and what each
 * of the two says where it cannot do something.
 */
import type { Case } from "./input-cases.check.ts";

const BEAM = 0;
const ATOMVM = 1;

export const behaviours: Case[] = [
  {
    name: "a supervisor starts its killed server again",
    text: `-export([start_link/0, init/1, handle_call/3, handle_cast/2]).
main(_) ->
    logger:set_primary_config(level, none),
    {ok, Sup} = supervisor:start_link(?MODULE, supervisor),
    [{counter, First, worker, [?MODULE]}] = supervisor:which_children(Sup),
    [1, 2] = [gen_server:call(First, next) || _ <- "ab"],
    exit(First, kill),
    Second = wait(Sup, First),
    ok = io:format("~p ~p ", [gen_server:call(Second, next), supervisor:count_children(Sup)]),
    ok = supervisor:terminate_child(Sup, counter),
    io:format("~p", [is_process_alive(Second)]).
wait(Sup, Old) ->
    case supervisor:which_children(Sup) of
        [{counter, Pid, _, _}] when is_pid(Pid), Pid =/= Old -> Pid;
        _ -> timer:sleep(5), wait(Sup, Old)
    end.
start_link() -> gen_server:start_link(?MODULE, counter, []).
init(supervisor) ->
    Counter = #{id => counter, start => {?MODULE, start_link, []}},
    {ok, {#{strategy => one_for_one, intensity => 2, period => 5}, [Counter]}};
init(counter) -> {ok, 0}.
handle_call(next, _, N) -> {reply, N + 1, N + 1}.
handle_cast(_, N) -> {noreply, N}.
`,
    prints: "1 [{specs,1},{active,1},{supervisors,0},{workers,1}] false",
  },
  {
    name: "a gen_statem postpones an event, and its timeouts, one at a point in time, come",
    text: `-export([init/1, callback_mode/0, handle_event/4]).
main(_) ->
    {ok, Door} = gen_statem:start_link(?MODULE, self(), []),
    gen_statem:cast(Door, knock),
    opened = gen_statem:call(Door, open),
    [io:format("~p ", [receive {door, Said} -> Said end]) || _ <- "abc"],
    gen_statem:stop(Door).
callback_mode() -> [handle_event_function, state_enter].
init(To) -> {ok, closed, To}.
handle_event(enter, open, closed, To) -> To ! {door, closed}, keep_state_and_data;
handle_event(enter, _, _, _) -> keep_state_and_data;
handle_event(cast, knock, closed, _) -> {keep_state_and_data, postpone};
handle_event(cast, knock, open, To) ->
    To ! {door, knocked},
    At = erlang:monotonic_time(millisecond) + 20,
    {keep_state_and_data, [{{timeout, greet}, At, hello, {abs, true}}]};
handle_event({timeout, greet}, hello, open, To) ->
    To ! {door, hello},
    {keep_state_and_data, {state_timeout, 10, close}};
handle_event(state_timeout, close, open, To) -> {next_state, closed, To};
handle_event({call, From}, open, closed, To) -> {next_state, open, To, {reply, From, opened}}.
`,
    prints: "knocked hello closed ",
  },
  {
    name: "a gen_event has two handlers",
    text: `-export([init/1, handle_event/2, handle_call/2, terminate/2]).
main(_) ->
    {ok, Bus} = gen_event:start_link(),
    ok = gen_event:add_handler(Bus, ?MODULE, 0),
    ok = gen_event:add_handler(Bus, {?MODULE, second}, 100),
    gen_event:notify(Bus, {add, 2}),
    ok = gen_event:sync_notify(Bus, {add, 3}),
    Sums = [gen_event:call(Bus, H, sum) || H <- gen_event:which_handlers(Bus)],
    io:format("~p ~p", [Sums, gen_event:delete_handler(Bus, {?MODULE, second}, done)]),
    gen_event:stop(Bus).
init(N) -> {ok, N}.
handle_event({add, N}, Sum) -> {ok, Sum + N}.
handle_call(sum, Sum) -> {ok, Sum, Sum}.
terminate(Why, Sum) -> {Why, Sum}.
`,
    prints: "[105,5] {done,105}",
  },
  {
    name: "a call that asks another process, the last of its function, returns to the caller",
    text: `queued(P) -> io:format("a "), process_info(P, message_queue_len).
quiet(P) -> R = monitor(process, P), io:format("b "), demonitor(R, [flush]).
applied(P, F) -> io:format("c "), apply(erlang, F, [P, message_queue_len]).
main(_) ->
    P = spawn(fun() -> receive stop -> ok end end),
    P ! one,
    timer:sleep(5),
    io:format("~p", [{queued(P), quiet(P), applied(P, process_info)}]).
`,
    prints: "a b c {{message_queue_len,1},true,{message_queue_len,1}}",
  },
  {
    name: "timers say what was left, or nothing, and wait until a point in time",
    text: `main(_) ->
    Timer = fun() -> erlang:send_after(60_000, self(), never) end,
    ok = erlang:cancel_timer(Timer(), [{info, false}]),
    ok = erlang:cancel_timer(Timer(), [{async, true}]),
    Left = [erlang:cancel_timer(Timer()), receive {cancel_timer, _, N} -> N end],
    Now = erlang:monotonic_time(millisecond),
    erlang:send_after(Now + 10, self(), soon, [{abs, true}]),
    Later = erlang:start_timer(Now + 20, self(), later, [{abs, true}]),
    receive soon -> io:format("soon ") end,
    receive {timeout, Later, later} -> io:format("later ") end,
    io:format("~p", [[L > 50_000 || L <- Left]]).
`,
    prints: "soon later [true,true]",
  },
  {
    name: "a missing key and a missing function are named",
    text: `main(_) ->
    try #{a => 1}#{q := 1} catch error:{badkey, K} -> io:format("~p ", [K]) end,
    Calls = [fun() -> foo:bar(1, 2), ok end, fun() -> foo:bar(1, 2) end, fun foo:baz/0,
        fun() -> apply(list_to_atom("lists"), nothing, [1]) end],
    Name = fun([{Module, Function, _, _} | _]) -> io:format("~p:~p ", [Module, Function]) end,
    [try F() catch error:undef:Stack -> Name(Stack) end || F <- Calls],
    foo:last().
`,
    prints:
      "q foo:bar foo:bar foo:baz lists:nothing ** exception error: undefined function foo:last/0\n",
    status: "error",
  },
  {
    name: "a run loads a module, keeps a setting, and ends what answers the page",
    text: `main(_) ->
    Function = {function, 1, f, 0, [{clause, 1, [], [], [{atom, 1, extra}]}]},
    Forms = [{attribute, 1, module, extra}, {attribute, 1, export, [{f, 0}]}, Function],
    {ok, extra, Beam} = compile:forms(Forms),
    {module, extra} = code:load_binary(extra, "extra.beam", Beam),
    application:set_env(stdlib, left, 1),
    io:format("~p", [extra:f()]),
    exit(whereis(playground), kill),
    receive never -> ok end.
`,
    prints: "extraThe program ended with status 1.\n",
    status: "error",
  },
  {
    name: "the next run finds none of it",
    text: `main(_) ->
    Module = try extra:f() catch error:undef -> none end,
    io:format("~p ~p", [Module, application:get_env(stdlib, left)]).
`,
    prints: "none undefined",
  },
  {
    name: "the headers of the library, eunit, and a machine with no network",
    variant: BEAM,
    text: `-include_lib("stdlib/include/ms_transform.hrl").
-include_lib("kernel/include/logger.hrl").
-include_lib("eunit/include/eunit.hrl").
main(_) ->
    ?LOG_DEBUG("unseen"),
    Squares = ets:new(squares, []),
    ets:insert(Squares, [{I, I * I} || I <- [1, 2, 3]]),
    Large = ets:select(Squares, ets:fun2ms(fun({A, B}) when B > 5 -> A end)),
    io:format("~p ~p ", [Large, gen_tcp:connect("localhost", 80, [])]),
    eunit:test(?MODULE).
adds_test() -> ?assertEqual(3, 1 + 2).
`,
    prints: "[3] {error,nxdomain}   Test passed.\n",
  },
  {
    name: "a file and a variable of the environment are gone in the next run: they are written",
    variant: BEAM,
    text: `main(_) ->
    ok = file:write_file("/tmp/left", "x"),
    os:putenv("LEFT", "x"),
    io:format("~p", [filelib:is_file("/tmp/left")]).
`,
    prints: "true",
  },
  {
    name: "they are gone",
    variant: BEAM,
    text: 'main(_) -> io:format("~p ~p", [filelib:is_file("/tmp/left"), os:getenv("LEFT")]).\n',
    prints: "false false",
  },
  {
    name: "what AtomVM does not do is an error that says so",
    variant: ATOMVM,
    text: `main(_) ->
    Calls = [fun() -> ets:new(t, [ordered_set]) end, fun() -> os:putenv("a", "b") end,
        fun() -> file:open("a", [ram]) end, fun() -> erlang:send(self(), a, [priority]) end,
        fun() -> logger:set_primary_config(filters, []) end],
    [try io:format("~p", [F()]) catch error:{not_supported_by_atomvm, What} -> io:format("~0p\\n", [What]) end || F <- Calls],
    re:run("a", "a").
`,
    prints: `{ets,new,ordered_set}
{os,putenv,2}
{file,open,ram}
priority
{logger,set_primary_config,filters}
** exception error: undefined function re:run/2
`,
    status: "error",
  },
  {
    name: "a number AtomVM has not, in the text",
    variant: ATOMVM,
    text: "main(_) ->\n    1234567890123456789012345678901234567890123456789012345678901234567890123456789012345678901234567890.\n",
    prints:
      /^main\.erl:.* a number may be too large, as AtomVM, .* has integers of at most 256 bits\n$/,
    status: "error",
  },
];
