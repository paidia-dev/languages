-module(bank).
-behaviour(gen_server).
-export([main/0, init/1, handle_call/3, handle_cast/2]).

%% OTP's generic server: only what is this server's own is written here.
init(Balance) -> {ok, Balance}.

handle_call({withdraw, N}, _From, Balance) when N > Balance ->
    {reply, {error, {short_of, N - Balance}}, Balance};
handle_call({withdraw, N}, _From, Balance) -> {reply, {ok, Balance - N}, Balance - N};
handle_call(balance, _From, Balance) -> {reply, Balance, Balance}.

handle_cast({deposit, N}, Balance) -> {noreply, Balance + N}.

main() ->
    {ok, Bank} = gen_server:start_link(?MODULE, 100, []),
    gen_server:cast(Bank, {deposit, 50}),
    io:format("~p~n", [gen_server:call(Bank, balance)]),
    io:format("~p~n", [gen_server:call(Bank, {withdraw, 120})]),
    io:format("~p~n", [gen_server:call(Bank, {withdraw, 120})]).
