#!/usr/bin/env bash
#
# Makes Yozora's logo in the shapes the browser's own pages show a logo in.
#
#   yozora/icon/logos.sh
#
# Chromium's pages (the settings, the page about the browser, a page that
# could not be loaded) show the browser's logo from a handful of pictures in
# the source: the mark by itself in several sizes, and the mark with the
# name beside it. Yozora's are made here from the app's icon
# (drawings/sunset.png) and kept in logos/, each under the path it has in the
# Chromium source. `yozora/build.sh icon` copies them over Chromium's.
#
# Run it after make.sh has made a new icon, and commit what it changed.
#
# The pictures with the name are drawn by a browser, like the icons: see
# make.sh for which one is used and how to name another.

set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
icon="$here/drawings/sunset.png"
logos="$here/logos"
name=Yozora

[[ -f "$icon" ]] || { echo "There is no picture of the icon: run make.sh first." >&2; exit 1; }

browser="${YOZORA_ICON_BROWSER:-}"
if [[ -z "$browser" ]]; then
  for candidate in \
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
    "/Applications/Chromium.app/Contents/MacOS/Chromium" \
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"; do
    if [[ -x "$candidate" ]]; then browser="$candidate"; break; fi
  done
fi
[[ -n "$browser" ]] || { echo "No browser to draw with: name one in YOZORA_ICON_BROWSER." >&2; exit 1; }

made="$(mktemp -d)"
trap 'rm -rf "$made"' EXIT

# The icon without the empty margin an app's icon has around its tile: a
# small logo is all tile.
mark="$made/mark.png"
sips --cropToHeightWidth 824 824 "$icon" --out "$mark" > /dev/null

# The mark by itself: <path in the Chromium source> <pixels a side>.
while read -r path size; do
  mkdir -p "$logos/$(dirname "$path")"
  sips --resampleHeightWidth "$size" "$size" "$mark" --out "$logos/$path" > /dev/null
done << 'EOF'
chrome/app/theme/chromium/product_logo_16.png 16
chrome/app/theme/chromium/product_logo_24.png 24
chrome/app/theme/chromium/product_logo_48.png 48
chrome/app/theme/chromium/product_logo_64.png 64
chrome/app/theme/chromium/product_logo_128.png 128
chrome/app/theme/chromium/product_logo_256.png 256
chrome/app/theme/default_100_percent/chromium/product_logo_16.png 16
chrome/app/theme/default_100_percent/chromium/product_logo_32.png 32
chrome/app/theme/default_200_percent/chromium/product_logo_16.png 32
chrome/app/theme/default_200_percent/chromium/product_logo_32.png 64
EOF

# The mark with the name beside it: <path> <width> <height> <colour of the
# letters>. The sizes are those of Chromium's pictures, which the pages are
# laid out for.
while read -r path width height ink; do
  drawing="$made/named.svg"
  cat > "$drawing" << EOF
<svg xmlns="http://www.w3.org/2000/svg" width="$width" height="$height">
<image href="file://$mark" x="0" y="0" width="$height" height="$height"/>
<text x="$((height + height / 4))" y="$((height / 2))" dominant-baseline="central"
  font-family="-apple-system, system-ui, sans-serif" font-weight="500"
  font-size="$((height * 2 / 3))" fill="$ink">$name</text>
</svg>
EOF
  mkdir -p "$logos/$(dirname "$path")"
  "$browser" --headless --user-data-dir="$made/profile" \
    --screenshot="$made/named.png" --window-size="$width,$height" \
    --default-background-color=00000000 --hide-scrollbars \
    --force-device-scale-factor=1 --allow-file-access-from-files \
    "file://$drawing" > /dev/null 2>&1
  [[ -s "$made/named.png" ]] || { echo "The browser drew no picture for $path." >&2; exit 1; }
  mv "$made/named.png" "$logos/$path"
done << 'EOF'
chrome/app/theme/default_100_percent/chromium/product_logo_name_22.png 97 22 #3c4043
chrome/app/theme/default_100_percent/chromium/product_logo_name_22_white.png 97 22 #ffffff
chrome/app/theme/default_200_percent/chromium/product_logo_name_22.png 194 44 #3c4043
chrome/app/theme/default_200_percent/chromium/product_logo_name_22_white.png 194 44 #ffffff
components/resources/default_100_percent/chromium/product_logo.png 171 32 #3c4043
components/resources/default_100_percent/chromium/product_logo_white.png 171 32 #ffffff
components/resources/default_200_percent/chromium/product_logo.png 342 64 #3c4043
components/resources/default_200_percent/chromium/product_logo_white.png 342 64 #ffffff
EOF

# The mark as a drawing, for the pages that want one that can be any size:
# the picture, held in a drawing of the size Chromium's has.
sips --resampleHeightWidth 256 256 "$mark" --out "$made/256.png" > /dev/null
for path in chrome/app/theme/chromium/product_logo.svg chrome/app/theme/chromium/product_logo_animation.svg; do
  {
    printf '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">'
    printf '<image width="256" height="256" href="data:image/png;base64,'
    base64 < "$made/256.png" | tr -d '\n'
    printf '"/></svg>\n'
  } > "$logos/$path"
done

echo "The logos are made anew. Commit them, then: yozora/build.sh icon"
