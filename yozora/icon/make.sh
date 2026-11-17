#!/usr/bin/env bash
#
# Makes the icons' files from their drawings.
#
#   yozora/icon/make.sh
#
# Yozora has six icons, the same painted disc in six sets of colours. They
# are drawn by draw.py, which writes one drawing for each into drawings/
# (<name>.svg). The drawings use blur and noise, which only a browser draws,
# so a browser built from Chromium turns each into a picture
# (drawings/<name>.png, 1024 points across).
#
# The first, "sunset", is the app's icon. A Mac icon is that picture in
# seven sizes, kept twice: as the pictures of Assets.xcassets, which the
# build compiles into the catalog a newer macOS reads the icon from, and as
# app.icns, which an older one reads. Both are made here from the picture.
#
# Run it after changing draw.py, and commit what it changed;
# `yozora/build.sh icon` then puts the icons into the source.
#
# It needs python3, what a Mac with Xcode's command line tools has (sips,
# iconutil), and Google Chrome, Chromium or Microsoft Edge. To use another
# browser built from Chromium, name its program in YOZORA_ICON_BROWSER.
# Without a browser the pictures that are there are used as they are.

set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
drawings="$here/drawings"
pictures="$here/Assets.xcassets/AppIcon.appiconset"
main=sunset
# The icons in the order they are offered in. Yozora's settings page and the
# browser know them by their place in this row (APP_ICONS in
# yozora/ui/src/model/app-icons.ts, and yozora_app_icon_mac.mm in the patch).
order=(sunset vermilion ember aurora violet ink)

python3 "$here/draw.py"

browser="${YOZORA_ICON_BROWSER:-}"
if [[ -z "$browser" ]]; then
  for candidate in \
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
    "/Applications/Chromium.app/Contents/MacOS/Chromium" \
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"; do
    if [[ -x "$candidate" ]]; then browser="$candidate"; break; fi
  done
fi

made="$(mktemp -d)"
trap 'rm -rf "$made"' EXIT

if [[ -n "$browser" ]]; then
  for drawing in "$drawings"/*.svg; do
    name="$(basename "$drawing" .svg)"
    # A profile of its own, thrown away after: nothing of the user's is touched.
    "$browser" --headless --user-data-dir="$made/profile" \
      --screenshot="$made/$name.png" --window-size=1024,1024 \
      --default-background-color=00000000 --hide-scrollbars \
      "file://$drawing" > /dev/null 2>&1
    [[ -s "$made/$name.png" ]] || { echo "The browser drew no picture of $name." >&2; exit 1; }
    mv "$made/$name.png" "$drawings/$name.png"
  done
  # All of them side by side in one picture, at half their size: what the
  # settings page shows, and what the browser cuts the chosen one out of.
  row="$made/row.svg"
  {
    echo "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"$((${#order[@]} * 512))\" height=\"512\">"
    at=0
    for name in "${order[@]}"; do
      [[ -f "$drawings/$name.png" ]] || { echo "There is no picture of $name." >&2; exit 1; }
      echo "<image href=\"file://$drawings/$name.png\" x=\"$((at * 512))\" y=\"0\" width=\"512\" height=\"512\"/>"
      at=$((at + 1))
    done
    echo "</svg>"
  } > "$row"
  "$browser" --headless --user-data-dir="$made/profile" \
    --screenshot="$made/choices.png" --window-size=$((${#order[@]} * 512)),512 \
    --default-background-color=00000000 --hide-scrollbars \
    "file://$row" > /dev/null 2>&1
  [[ -s "$made/choices.png" ]] || { echo "The browser drew no picture of the row of icons." >&2; exit 1; }
  mv "$made/choices.png" "$here/choices.png"
else
  echo "No browser to draw with: the pictures that are there are used as they are." >&2
fi

[[ -f "$drawings/$main.png" ]] || { echo "There is no picture of $main." >&2; exit 1; }

for size in 16 32 64 128 256 512 1024; do
  sips --resampleHeightWidth "$size" "$size" "$drawings/$main.png" \
    --out "$pictures/appicon_$size.png" > /dev/null
done

# app.icns is made from a folder of the same pictures under other names:
# each size once as itself and once as the double of the size below it.
iconset="$made/app.iconset"
mkdir "$iconset"
for size in 16 32 128 256 512; do
  cp "$pictures/appicon_$size.png" "$iconset/icon_${size}x${size}.png"
  cp "$pictures/appicon_$((size * 2)).png" "$iconset/icon_${size}x${size}@2x.png"
done
iconutil --convert icns --output "$here/app.icns" "$iconset"

echo "The icons' files are made anew. Commit them, then: yozora/build.sh icon"
