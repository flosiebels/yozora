<div align="center">
    <img src="yozora/icon/Assets.xcassets/AppIcon.appiconset/appicon_256.png" width="120" alt="Yozora icon">
    <h1>Yozora</h1>
    <p>A Chromium browser for macOS with spaces, vertical tabs and whiteboards.</p>
    <a href="https://github.com/flosiebels/yozora/releases/latest">Download for Apple silicon</a>
</div>

## Download

> [!NOTE]
> Yozora is still in development. If something breaks, please check
> [existing issues](https://github.com/flosiebels/yozora/issues) before opening a new one.

Yozora requires an Apple silicon Mac running macOS 13 or later.
[Download the latest release](https://github.com/flosiebels/yozora/releases/latest),
open the archive and drag Yozora into Applications.

Yozora checks for updates automatically and installs them when you quit.
The card at the bottom of the sidebar shows download and preparation progress.
When the update is ready, click the card to restart Yozora and install it right away.
**Check for Updates…** in the Yozora menu answers on the same card.
You can turn automatic updates off in **Settings → About Yozora**.

After an update, **What’s New** opens once and lists the changes of every version.
You can open it again from **Settings → About Yozora** or at `yozora://changelog`.

## Settings

Press **⌘,** or open `yozora://settings` to search Yozora and Chromium
settings together. **Appearance and tabs** includes the theme, the Dock icon,
the tab layout, tab archiving and rules for opening links in specific spaces.
Find search suggestions under **Search engine** and uBlock Origin list
updates under **Privacy and security**. **Experimental** has features that
are still being tested, such as 3D sound on headphones on macOS 27 or later.

## What connects to the internet

| Feature | What it does |
| --- | --- |
| Content blocking | uBlock Origin refreshes its filter lists about once a day. You can disable these updates. |
| Search suggestions | When enabled, sends what you type to your search engine. Off by default. |
| Extensions | Checks for updates to extensions you installed from the Chrome Web Store every few hours. |
| Browser updates | Checks GitHub at startup and once an hour when automatic updates are enabled. |

Yozora sends no usage statistics or crash reports.

## Repositories

- [yozora](https://github.com/flosiebels/yozora) contains the browser interface,
  [Chromium source files](chromium) and [patches](patches/series).
- [yozora-macos](https://github.com/flosiebels/yozora-macos) builds and packages the macOS app.

## Contributing

The [release notes](https://github.com/flosiebels/yozora/releases/latest)
link to the matching macOS checkout. Start with `docs/building.md` there.
For browser changes, edit Yozora’s files under `chromium/` or add a patch
for an existing Chromium file. Run `./dev validate` to check the source tree.
Describe what people will notice in
[changelog.ts](chromium/chrome/browser/resources/yozora_shell/changelog.ts), for **What’s New**.

Yozora’s own texts are translated in
[one file per language](chromium/chrome/browser/ui/yozora/translations).
Corrections from native speakers are welcome. After adding or changing a text,
run `python3 devutils/translations.py` to see which languages still need it.

## Credits and license

Yozora builds on [Chromium](https://www.chromium.org/) and
[ungoogled-chromium](https://github.com/ungoogled-software/ungoogled-chromium).
[uBlock Origin](https://github.com/gorhill/uBlock) provides content blocking.

Yozora’s own code and patches use the [GPLv3](yozora/LICENSE).
The original ungoogled-chromium files retain their [BSD license](LICENSE).
