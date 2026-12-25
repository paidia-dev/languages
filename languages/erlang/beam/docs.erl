%% SPDX-License-Identifier: MIT OR Apache-2.0
%%
%% What the editor knows of OTP's library (languages/erlang/docs.ts), as one JSON file:
%% for each documented module its first paragraph, and for each of its functions that OTP does
%% not hide the arguments, the `-spec' and the documentation, or that of the function it stands
%% for, from OTP's own documentation chunks; and the functions of `erlang' that a program calls
%% without naming the module.
%%
%%   erl -noshell -s docs main -extra OUT.json BEAM…
-module(docs).
-export([main/0]).

main() ->
    [Out | Beams] = init:get_plain_arguments(),
    Modules = lists:append([module(B) || B <- Beams]),
    Imported = lists:usort([name(F, A) || {F, A} <- erlang:module_info(exports), erl_internal:bif(F, A)]),
    ok = file:write_file(Out, json:encode(#{modules => maps:from_list(Modules), imported => Imported})),
    halt().

module(Beam) ->
    case beam_lib:chunks(Beam, ["Docs", abstract_code, exports]) of
        {ok, {Module, [{"Docs", Chunk}, {abstract_code, {_, Forms}}, {exports, Exports}]}} ->
            {docs_v1, _, _, _, About, _, Entries} = binary_to_term(Chunk),
            Specs = #{local(Of) => spec(local(Of), S) || {attribute, _, spec, {Of, S}} <- Forms},
            Known = #{{F, A} => {Signature, Doc, Meta} || {{function, F, A}, _, Signature, Doc, Meta} <- Entries},
            Functions = #{
                name(F, A) => [signature(Signature, F, A), maps:get(FA, Specs, ~""), documentation(FA, Known)]
             || {F, A} = FA := {Signature, Doc, _} <- Known, Doc =/= hidden
            },
            case About of
                #{~"en" := Text} when map_size(Functions) > 0 ->
                    %% None that a program can call is left out in silence.
                    [] = [{Module, F, A} || {F, A} = FA <- Exports, F =/= module_info, F =/= behaviour_info,
                        not is_map_key(name(F, A), Functions), not is_hidden(FA, Known)],
                    [{Module, #{doc => first(markdown(Text)), functions => Functions}}];
                _ -> []
            end;
        _ -> []
    end.

is_hidden(FA, Known) -> case Known of #{FA := {_, hidden, _}} -> true; _ -> false end.

%% A function without a text of its own names the call that it stands for, whose text follows.
documentation(FA, Known) ->
    case Known of
        #{FA := {_, none, #{equiv := Call}}} ->
            iolist_to_binary(string:trim(["Equivalent to `", Call, "`.\n\n", text(FA, Known)]));
        _ -> text(FA, Known)
    end.
text(FA, Known) ->
    case Known of
        #{FA := {_, #{~"en" := Text}, _}} -> markdown(Text);
        #{FA := {_, _, #{equiv := Call}}} -> text(called(Call), maps:remove(FA, Known));
        _ -> ~""
    end.

%% `format(standard_io, Format, Data)', `erlang:phash2(Term, Range)' or `subgraph/3'.
called(Call) ->
    {ok, Tokens, _} = erl_scan:string(unicode:characters_to_list([Call, "."])),
    case erl_parse:parse_exprs(Tokens) of
        {ok, [{call, _, {atom, _, F}, Args}]} -> {F, length(Args)};
        {ok, [{call, _, {remote, _, _, {atom, _, F}}, Args}]} -> {F, length(Args)};
        {ok, [{op, _, '/', {atom, _, F}, {integer, _, A}}]} -> {F, A}
    end.

name(F, A) -> iolist_to_binary(io_lib:format("~ts/~w", [F, A])).
signature([S | _], _, _) -> S;
signature([], F, A) -> name(F, A).

local({_, F, A}) -> {F, A};
local(FA) -> FA.

spec({F, A}, Clauses) ->
    Text = erl_pp:attribute({attribute, erl_anno:new(0), spec, {{F, A}, Clauses}}, [{encoding, unicode}]),
    string:trim(unicode:characters_to_binary(Text)).

%% The first paragraph.
first(Text) -> hd(string:split(string:trim(Text), "\n\n")).

%% A link of ex_doc's to another entry is no address: its text stays.
markdown(Text) ->
    re:replace(Text, ~B"\[((?:[^\[\]]|\[[^\[\]]*\])*)\]\(`[^`]*`\)|\[((?:[^\[\]]|\[[^\[\]]*\])*)\]\((?!http)[^)]*\)", ~B"\1\2", [global, unicode, {return, binary}]).
