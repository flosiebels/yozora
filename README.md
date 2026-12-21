<div align="center">
    <img src="yozora/icon/Assets.xcassets/AppIcon.appiconset/appicon_256.png" width="128" alt="Yozora icon">
    <h1>Yozora</h1>
    <p><b>Yozora is a WIP and is not meant for general use!</b></p>
    <br>
</div>

## Development

[yozora-macos](https://github.com/flosiebels/yozora-macos) builds and packages the
browser on macOS. Clone it recursively for a pinned, reproducible checkout. The
browser code lives here.

- `chromium/` mirrors Chromium paths for files we own. Edit them directly.
- `patches/series` orders the changes to existing Chromium files. Use quilt
  from the platform checkout to refresh them before branding.
- `ungoogled-chromium/` pins the underlying Chromium release and privacy patches.
- `yozora/` holds the WebUI project, branding, and runtime checks.

Run `./dev validate` and `python3 -m unittest discover devutils/tests` without a
Chromium checkout. From a platform submodule or with `YOZORA_PLATFORM` set to
a platform checkout, `./dev mount` syncs owned files and `./dev -m dev configure`
regenerates the build graph. The mount refuses to overwrite local edits.

## What it fetches by itself

| | |
| --- | --- |
| uBlock Origin | Fetches newer block lists about once a day, so it keeps blocking new ads and trackers. Can be switched off. |
| Search suggestions | Sends what you type to your search engine for better recommendations. Turned off by default. |
| Chrome Extensions | Checked for updates every few hours, only for extensions you installed from the Chrome Web Store. |
| Yozora itself | Asks GitHub for a newer version when it starts and every hour, and installs it when you quit. Can be switched off. |
| Telemetry | No usage statistics or crash reports are ever sent. |

## Download

[macOS (Apple Silicon)](https://github.com/flosiebels/yozora/releases/latest)

## Credits

- [chromium](https://github.com/chromium/chromium)
- [ungoogled-chromium](https://github.com/ungoogled-software/ungoogled-chromium)
- [uBlock Origin](https://github.com/gorhill/uBlock)

## License

Yozora's own code, including [owned source files](chromium), [patches](patches/yozora) and [WebUI](yozora), is licensed under the
[GNU General Public License v3.0](yozora/LICENSE).

The ungoogled-chromium
files it builds on remain under the [BSD 3-Clause License](LICENSE).
