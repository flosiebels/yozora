<div align="center">
    <img src="yozora/icon/Assets.xcassets/AppIcon.appiconset/appicon_256.png" width="128" alt="Yozora icon">
    <h1>Yozora</h1>
    <p><b>Yozora is a WIP and is not meant for general use!</b></p>
    <br>
</div>

## Development

[yozora-macos](https://github.com/flosiebels/yozora-macos) builds and packages the
browser on macOS. For a released version, check out the macOS tooling commit
linked in its release notes and run `git submodule update --init --recursive`.
That pins the browser source and its Chromium dependencies together.

- `chromium/` mirrors Chromium paths for files we own. Edit them directly.
- `patches/series` orders the changes to existing Chromium files. Use quilt
  from the platform checkout to refresh them before branding.
- `ungoogled-chromium/` pins the underlying Chromium release and privacy patches.
- `yozora/` holds the branding, version, and runtime checks.

Run `./dev validate` and `python3 -m unittest discover devutils/tests` without a
Chromium checkout. From a platform submodule or with `YOZORA_PLATFORM` set to
a platform checkout, `./dev mount` syncs owned files and `./dev -m dev configure`
regenerates the build graph. The mount refuses to overwrite local edits.

The browser window is implemented in C++ under
`chromium/chrome/browser/ui/yozora/` and `ui/webui/yozora/`. It observes
Chromium's tab strip and constructs the sidebar, overlays, commands, and menus.
The embedded surfaces use Blink to paint those controls with Yozora's styles,
icons, and animations. Settings, Welcome, Archive, and Whiteboards use
Chromium's WebUI tools. GN builds these resources with the browser.

With Node 24 and Chrome installed, run the page and drawing tests independently.

```sh
node --import ./devutils/tests/webui-imports.mjs --test devutils/tests/*.test.ts
node devutils/tests/pages.mjs
```

After configuring the macOS checkout, `./dev -m release check` builds the
native tests and the window preview, compiles the browser integration, and
checks the WebUI resources. `./dev -m release compile` builds the complete
app. Run `node yozora/check.mjs /path/to/Yozora.app` with a built app to
exercise the browser using a disposable profile.

### Compare the interface

Run `./dev -m release check compare` with Chrome and Node 24 installed. The
comparison uses the pre-migration interface from commit `e62f4f7` in Git
history. Use a full checkout. The test extracts that revision into a temporary
directory, installs its locked dependencies with lifecycle scripts disabled,
and removes them after bundling the reference. The app never loads this code.

The test renders both implementations with synthetic data in the same Chrome
process. It checks PNGs, animation timing, easing and keyframes, including
intermediate frames, hover, presses, typing, live drawing, and compact,
private, and Retina layouts. Differences are saved under
`build/visual-diffs` in the platform checkout. The separate `yozora/check.mjs`
test covers real browser and profile integration.

To compare both implementations on a specific Chromium engine, set
`CHROME_BIN` to an absolute path to the executable inside a Yozora or Chrome
bundle. The test starts its own headless process with a disposable profile,
a local-only server and background networking disabled.

## What it fetches by itself

| | |
| --- | --- |
| uBlock Origin | Fetches newer block lists about once a day, so it keeps blocking new ads and trackers. Can be switched off. |
| Search suggestions | Sends what you type to your search engine for better recommendations. Turned off by default. |
| Chrome Extensions | Checked for updates every few hours, only for extensions you installed from the Chrome Web Store. |
| Yozora itself | Asks GitHub for a newer version when it starts and every hour, and installs it when you quit. Can be switched off. |
| Telemetry | No usage statistics or crash reports are ever sent. |

## Download

[macOS releases for Apple Silicon](https://github.com/flosiebels/yozora/releases)

Standalone downloads are listed alongside automatic updates. Look for the
version number in the release title. The Latest badge tracks the automatic
update feed.

## Credits

- [chromium](https://github.com/chromium/chromium)
- [ungoogled-chromium](https://github.com/ungoogled-software/ungoogled-chromium)
- [uBlock Origin](https://github.com/gorhill/uBlock)

## License

Yozora's own code, including [owned source files](chromium), [patches](patches/yozora) and [WebUI](chromium/chrome/browser/resources/yozora_shell), is licensed under the
[GNU General Public License v3.0](yozora/LICENSE).

The ungoogled-chromium
files it builds on remain under the [BSD 3-Clause License](LICENSE).
