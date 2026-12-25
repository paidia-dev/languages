# The files the BEAM finds, for the Erlang package and the Elixir package: `otp.tar', with
# Popcorn's boot script, the applications without what only a debugger or a documentation tool
# reads, and the playground's own modules (languages/erlang/beam). The chunk `ExCk' stays: the types
# that Elixir's compiler inferred for a module, by which it checks the calls into it. The modules are
# plain, not compressed one by one: the archive compresses better whole.
{
  pkgs,
  name,
  # The Erlang of the machine that builds.
  erlang,
  # Popcorn's build (./beam.nix), and OTP's source, for the include files of the same release.
  beam,
  otp,
  # languages/erlang/beam
  sources,
  # Directories with an `ebin' each, and `include' if they have one, beside kernel, stdlib and
  # the compiler.
  applications ? [ ],
  tools ? [ ],
  # Shell commands that add to the playground's modules, in the directory of `$ebin'.
  compile ? "",
}:
pkgs.runCommand name { nativeBuildInputs = [ erlang ] ++ tools; } ''
  ebin=$PWD/tree/lib/playground/ebin
  mkdir -p $ebin $out
  cp -r --no-preserve=mode ${beam}/{bin,lib} tree/
  for app in kernel stdlib; do
    cp -r --no-preserve=mode ${otp}/lib/$app/include tree/lib/$app/
  done
  ${pkgs.lib.concatMapStrings (a: ''
    mkdir tree/lib/${baseNameOf a}
    for part in ebin include; do
      [ ! -d ${a}/$part ] || cp -r --no-preserve=mode ${a}/$part tree/lib/${baseNameOf a}/
    done
  '') applications}
  cp ${sources}/playground*.erl ${sources}/popcorn/*.erl .
  erlc +deterministic -o $ebin *.erl
  ${compile}
  erl -noshell -eval '
    Plain = fun(<<31, 139, _/binary>> = Packed) -> zlib:gunzip(Packed); (Bytes) -> Bytes end,
    [begin
        {ok, Whole} = file:read_file(File),
        {ok, {_, Bytes}} = beam_lib:strip(Whole, ["ExCk"]),
        ok = file:write_file(File, Plain(Bytes))
     end || File <- filelib:wildcard("tree/lib/*/ebin/*.beam")],
    halt().'
  tar --format=ustar --sort=name --owner=0 --group=0 --mtime=@1 -C tree -cf $out/otp.tar bin lib
''
