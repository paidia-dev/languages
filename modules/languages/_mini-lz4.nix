# The notice of MiniLZ4 (MIT), which Emscripten adds to a program's JavaScript for `-sLZ4', a file
# system from a compressed archive: `import ./_mini-lz4.nix { inherit pkgs; }' is that text. Emscripten's
# own licence does not name it.
{ pkgs }:
pkgs.runCommand "mini-lz4-notice" { } ''
  sed -n '/^MiniLZ4: /p; /^====$/,/^====$/{/^====$/!p}' \
    ${pkgs.emscripten}/share/emscripten/third_party/mini-lz4.js > $out
  grep -q 'Pierre Curto' $out
  grep -q 'THE SOFTWARE IS PROVIDED' $out
''
