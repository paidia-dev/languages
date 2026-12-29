%% A machine that sells drinks, as a server of OTP: it takes orders from any
%% process, one after the other, and only its own rules are written here.
-module(machine).
-behaviour(gen_server).
-export([main/0, init/1, handle_call/3, handle_cast/2]).

init(Prices) -> {ok, {0, Prices}}.

%% Its state is the money in it and what each drink costs.
handle_cast({coin, Cents}, {Money, Prices}) -> {noreply, {Money + Cents, Prices}}.

handle_call({press, Drink}, _From, {Money, Prices} = State) ->
    case Prices of
        #{Drink := Price} when Price =< Money ->
            {reply, {Drink, {change, Money - Price}}, {0, Prices}};
        #{Drink := Price} ->
            {reply, {missing, Price - Money}, State};
        _ ->
            {reply, {no, Drink}, State}
    end.

main() ->
    {ok, Machine} = gen_server:start_link(?MODULE, #{tea => 120, cocoa => 180}, []),
    Press = fun(Drink) -> io:format("~p~n", [gen_server:call(Machine, {press, Drink})]) end,
    gen_server:cast(Machine, {coin, 100}),
    Press(lemonade),
    Press(cocoa),
    gen_server:cast(Machine, {coin, 100}),
    Press(cocoa),
    Press(tea).
