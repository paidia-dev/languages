%% SPDX-License-Identifier: MIT OR Apache-2.0
%% Fills a gap of AtomVM 0.7.0, whose `file' has part of these. There are no files: a program's reads and writes, and an `-include', fail as they do
%% for a file that is not there. Two of OTP's headers are here for a page's tests, as text (atomvm.nix).
-module(avm_file).
-export([open/2, path_open/3, read_file/1, read_file/2, write_file/2, write_file/3, consult/1, path_consult/2, list_dir/1, delete/1,
    rename/2, copy/2, make_dir/1, del_dir/1, get_cwd/0, set_cwd/1, read_file_info/1, read_file_info/2, read_link_info/1]).
open(_, M) ->
    Modes = case is_list(M) of true -> M; false -> [M] end,
    lists:member(ram, Modes) andalso erlang:error({not_supported_by_atomvm, {file, open, ram}}),
    case lists:member(write, Modes) of true -> {error, eacces}; false -> {error, enoent} end.
path_open(_, Path, _) ->
    Name = unicode:characters_to_list(Path),
    case playground_headers:text(Name) of
        none -> {error, enoent};
        Text -> {ok, playground_io:open(Text), Name}
    end.
read_file(_) -> {error, enoent}.
read_file(_, _) -> {error, enoent}.
write_file(_, _) -> {error, eacces}.
write_file(_, _, _) -> {error, eacces}.
consult(_) -> {error, enoent}.
path_consult(_, _) -> {error, enoent}.
list_dir(_) -> {error, enoent}.
delete(_) -> {error, enoent}.
rename(_, _) -> {error, enoent}.
copy(_, _) -> {error, enoent}.
make_dir(_) -> {error, eacces}.
del_dir(_) -> {error, enoent}.
get_cwd() -> {ok, "/"}.
set_cwd(_) -> {error, enoent}.
read_file_info(_) -> {error, enoent}.
read_file_info(_, _) -> {error, enoent}.
read_link_info(_) -> {error, enoent}.
