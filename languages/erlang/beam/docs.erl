%% SPDX-License-Identifier: MIT OR Apache-2.0
%%
%% What the editor knows of OTP's library (languages/erlang/docs.ts), as one JSON file:
%% for each documented module its first paragraph, and for each documented function its
%% arguments, its `-spec' and its documentation, from OTP's own documentation chunks;
%% and the functions of `erlang' that a program calls without naming the module.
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
    case beam_lib:chunks(Beam, ["Docs", abstract_code]) of
        {ok, {Module, [{"Docs", Chunk}, {abstract_code, {_, Forms}}]}} ->
            {docs_v1, _, _, _, About, _, Entries} = binary_to_term(Chunk),
            Specs = #{local(Of) => spec(local(Of), S) || {attribute, _, spec, {Of, S}} <- Forms},
            Functions = #{
                name(F, A) => [signature(Signature, F, A), maps:get({F, A}, Specs, ~""), markdown(maps:get(~"en", Doc, ~""))]
             || {{function, F, A}, _, Signature, #{} = Doc, _} <- Entries
            },
            case About of
                #{~"en" := Text} when map_size(Functions) > 0 ->
                    [{Module, #{doc => first(markdown(Text)), functions => Functions}}];
                _ -> []
            end;
        _ -> []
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
