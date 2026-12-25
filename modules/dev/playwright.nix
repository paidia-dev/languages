# Playwright's browsers come from nixpkgs (`playwright-driver'): its own
# download does not run on NixOS. One set, defined here, for the dev shell
# and the e2e checks alike: Chromium, Firefox and WebKit, since sandboxing
# and WebAssembly support differ between them (the framework's docs/plan.md D20).
# `playwrightEnv' is what a check that opens one takes (e2e.nix, npm.nix).
#
# The npm @playwright/test version must equal nixpkgs' playwright-driver
# version, or Playwright looks for a browser revision that is not there and
# fails at launch with an error that does not say why. `playwright-version'
# fails at evaluation instead, with the fix spelled out, when a lock or
# nixpkgs update moves one without the other.
{ lib, ... }:
{
  perSystem =
    { config, pkgs, ... }:
    let
      lock = lib.importJSON ../../package-lock.json;
      playwrightNpm = lock.packages."node_modules/@playwright/test".version;
      playwrightNix = pkgs.playwright-driver.version;

      # DejaVu, and fontconfig's own rules that map `serif', `sans-serif', `monospace'
      # and `system-ui' to an installed family (`makeFontsConf' leaves them out, as the
      # sandbox has no /etc/fonts/conf.d). Without the rules WebKit gives a generic
      # family a font with no ascent or descent: text has a width and no height, a
      # label cannot be clicked, and Playwright calls it hidden.
      fontsConf = pkgs.writeText "fonts.conf" ''
        <?xml version="1.0"?>
        <!DOCTYPE fontconfig SYSTEM "urn:fontconfig:fonts.dtd">
        <fontconfig>
          <include>${pkgs.fontconfig.out}/etc/fonts/conf.d</include>
          <dir>${pkgs.dejavu_fonts}</dir>
          <cachedir prefix="xdg">fontconfig</cachedir>
        </fontconfig>
      '';
    in
    {
      options.playwrightBrowsers = lib.mkOption {
        type = lib.types.package;
        default = pkgs.playwright-driver.selectBrowsers {
          withChromium = true;
          withFirefox = true;
          withWebkit = true;
          withFfmpeg = false;
        };
        defaultText = lib.literalExpression "Chromium, Firefox and WebKit from pkgs.playwright-driver";
        description = "The browsers Playwright runs, as PLAYWRIGHT_BROWSERS_PATH.";
      };

      options.playwrightEnv = lib.mkOption {
        type = lib.types.attrsOf lib.types.str;
        readOnly = true;
        default = {
          CI = "1";
          PLAYWRIGHT_BROWSERS_PATH = "${config.playwrightBrowsers}";
          PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD = "1";
          PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS = "true";
          # Without a fontconfig, headless browsers in the sandbox render no
          # text and may close mid-test.
          FONTCONFIG_FILE = "${fontsConf}";
          # WebKit (WebKitGTK) needs an EGL display even headless, and the
          # sandbox has no GPU driver: Mesa's software renderer, surfaceless.
          __EGL_VENDOR_LIBRARY_FILENAMES = "${pkgs.mesa}/share/glvnd/egl_vendor.d/50_mesa.json";
          LD_LIBRARY_PATH = "${pkgs.mesa}/lib";
          EGL_PLATFORM = "surfaceless";
          LIBGL_ALWAYS_SOFTWARE = "1";
        };
        defaultText = lib.literalMD "the environment of `modules/dev/playwright.nix`";
        description = "What a browser needs in the sandbox of a check: `env` of a `config.npmTask`.";
      };

      config = {
        # The same set as a package: a project that tests its own site with
        # Playwright sets PLAYWRIGHT_BROWSERS_PATH to it, without this dev shell.
        packages.playwright-browsers = config.playwrightBrowsers;

        devshells.default.env = [
          {
            name = "PLAYWRIGHT_BROWSERS_PATH";
            value = config.playwrightBrowsers;
          }
          {
            name = "PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD";
            value = "1";
          }
          {
            name = "PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS";
            value = "true";
          }
        ];

        checks.playwright-version =
          pkgs.runCommand "check-playwright-version"
            {
              inherit playwrightNpm playwrightNix;
            }
            ''
              if [ "$playwrightNpm" != "$playwrightNix" ]; then
                echo "@playwright/test is $playwrightNpm in package-lock.json, but nixpkgs'" >&2
                echo "playwright-driver (whose browsers the dev shell and e2e use) is $playwrightNix." >&2
                echo "Fix: npm install --save-dev @playwright/test@$playwrightNix --min-release-age=0" >&2
                exit 1
              fi
              touch $out
            '';
      };
    };
}
