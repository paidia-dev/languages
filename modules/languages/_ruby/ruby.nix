# The release of Ruby that the package is built from: nixpkgs' `ruby_4_1`, or the same made here with
# nixpkgs' own function for as long as nixpkgs has none. Its `gems` are then what `rubyPackages_4_1` is.
#
# Without the JIT compilers: only tools of the build run it, and their crates would be one more hash.
{ pkgs }:
pkgs.ruby_4_1 or (
  (
    (pkgs.mkRuby {
      version = pkgs.mkRubyVersion "4" "1" "0" "";
      hash = "sha256-JtcTdzR7fYxgi1YmhOvc0FJzdYbaGwiRxHZuxlpr4tM=";
    }).override
      {
        jitSupport = false;
        yjitSupport = false;
      }
  ).overrideAttrs
    (old: {
      # nixpkgs' takes a line out of configure.ac that is no line of its own in 4.1.
      postPatch = "";
      # nixpkgs' cleans up with each Makefile of a gem; prism's is the one it is developed with.
      # The compiler that its `rbconfig.rb' takes from the environment is a frozen string in 4.1.
      postInstall = ''
        rm -f $out/lib/ruby/gems/*/gems/prism-*/Makefile
        ${old.postInstall}
        sed -i 's/else ENV\["\(CC\|CXX\)"\] end/else ENV["\1"].dup end/' $rbConfig
        grep -q 'ENV\["CC"\]\.dup' $rbConfig
      '';
    })
)
