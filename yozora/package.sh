#!/usr/bin/env bash
#
# Makes a build into something to install: signs the app, has Apple notarize
# it, and puts it in a disk image.
#
#   yozora/package.sh [path/to/Yozora.app]
#
# Without a path it takes the release build (build/src/out/Release). The app
# is copied before anything is done to it, so the build stays as it was. What
# comes out is build/package/Yozora.app and build/Yozora-<version>-<arch>.dmg.
#
# The app is given Yozora's own version, the one in yozora/version.txt: the
# build gives it Chromium's, and two releases made on one Chromium would
# carry the same number. Chromium's version is not lost by that. It is
# compiled into the browser, which shows both wherever it says its version,
# and it is kept in the app's Info.plist as ChromiumVersion.
#
# It is also made to keep itself up to date: Sparkle is put into it
# (yozora/sparkle.sh fetches it), with the address of the feed it asks for
# newer versions and the public half of the key a release is signed with,
# yozora/update-key.pub (yozora/release.sh says how a release is made). An
# app signed ad hoc is for one Mac and is left without all that, and so is
# any app when there is no key or with YOZORA_UPDATES=0.
#
# Who signs it:
#
#   YOZORA_SIGN_IDENTITY   the certificate to sign with, by name or hash.
#                          Without it, the one "Developer ID Application"
#                          certificate in the keychain; "-" signs ad hoc, for
#                          this Mac only, and nothing is sent to Apple.
#   YOZORA_NOTARY_PROFILE  the keychain profile notarytool signs in with
#                          (`xcrun notarytool store-credentials`). Without it,
#                          "yozora-notary". No credentials are kept here.
#   YOZORA_NOTARIZE=0      sign, but send nothing to Apple.
#
# The signing itself follows upstream's sign_and_package_app.sh: every bundle
# under its own identifier, with upstream's entitlements.

set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
built="${1:-$root/build/src/out/Release/Yozora.app}"
[[ -d "$built" ]] || { echo "No app at $built: build the release configuration first." >&2; exit 1; }

name="$(basename "$built" .app)"
stage="$root/build/package"
app="$stage/$name.app"
entitlements="$root/entitlements"

identity="${YOZORA_SIGN_IDENTITY:-}"
if [[ -z "$identity" ]]; then
  found="$(security find-identity -v -p codesigning | sed -n 's/^ *[0-9]*) \([0-9A-F]\{40\}\) "Developer ID Application: .*/\1/p')"
  if [[ "$(wc -l <<< "$found" | tr -d ' ')" != 1 || -z "$found" ]]; then
    echo "Expected one Developer ID Application certificate in the keychain." >&2
    echo "Name the one to use with YOZORA_SIGN_IDENTITY, or sign ad hoc with YOZORA_SIGN_IDENTITY=-" >&2
    exit 1
  fi
  identity="$found"
fi
ad_hoc=0
[[ "$identity" == "-" ]] && ad_hoc=1
notarize="${YOZORA_NOTARIZE:-1}"
(( ad_hoc )) && notarize=0
profile="${YOZORA_NOTARY_PROFILE:-yozora-notary}"
updates="${YOZORA_UPDATES:-1}"
(( ad_hoc )) && updates=0
[[ -f "$root/yozora/update-key.pub" ]] || updates=0
# Where an installed browser asks for newer versions: a file of the newest
# release, which yozora/release.sh uploads with it.
feed="https://github.com/${YOZORA_REPO:-flosiebels/yozora}/releases/latest/download/appcast.xml"

echo "==> copy"
rm -rf "$stage"
mkdir -p "$stage"
ditto "$built" "$app"

echo "==> version"
yozora_version="$(tr -d '[:space:]' < "$root/yozora/version.txt")"
[[ "$yozora_version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] ||
  { echo "yozora/version.txt must hold three numbers, like 0.1.0" >&2; exit 1; }
chromium_version="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$app/Contents/Info.plist")"
/usr/libexec/PlistBuddy \
  -c "Add :ChromiumVersion string $chromium_version" \
  -c "Set :CFBundleShortVersionString $yozora_version" \
  -c "Set :CFBundleVersion $yozora_version" \
  "$app/Contents/Info.plist"

sparkle="$app/Contents/Frameworks/Sparkle.framework"
if (( updates )); then
  echo "==> updater"
  update_key="$(tr -d '[:space:]' < "$root/yozora/update-key.pub")"
  ditto "$("$root/yozora/sparkle.sh")/Sparkle.framework" "$sparkle"
  # Sparkle's two services are for apps in Apple's sandbox, which a browser
  # is not.
  rm -rf "$sparkle/Versions/B/XPCServices" "$sparkle/XPCServices"
  # The browser starts the updater when its app names a feed
  # (yozora_updater_mac.mm). Looked for when the browser starts and every
  # hour; what is found is fetched and put in place when the browser quits.
  /usr/libexec/PlistBuddy \
    -c "Add :SUFeedURL string $feed" \
    -c "Add :SUPublicEDKey string $update_key" \
    -c "Add :SUEnableAutomaticChecks bool true" \
    -c "Add :SUScheduledCheckInterval integer 3600" \
    -c "Add :SUAutomaticallyUpdate bool true" \
    "$app/Contents/Info.plist"
else
  echo "==> no updater: this app will not update itself"
fi
# Extended attributes left on the files make macOS ask about incoming
# connections (ungoogled-chromium-macos issue 17).
xattr -cr "$app"

framework="$app/Contents/Frameworks/$name Framework.framework"
helpers="$framework/Helpers"
libraries="$framework/Libraries"

sign() {
  if (( ad_hoc )); then
    codesign --sign - --force "$@"
  else
    codesign --sign "$identity" --force --timestamp "$@"
  fi
}

identifier_of() {
  /usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$1"
}

echo "==> sign"
bundle_id="$(identifier_of "$app/Contents/Info.plist")"

# From the inside out: a bundle's signature covers what is inside it.
for tool in chrome_crashpad_handler app_mode_loader web_app_shortcut_copier; do
  [[ -e "$helpers/$tool" ]] || continue
  sign --identifier "$tool" --options restrict,library,runtime,kill "$helpers/$tool"
done

# Each helper under the identifier its own Info.plist gives it: signed as
# anything else, the permissions macOS grants do not reach it
# (ungoogled-chromium-macos issue 361).
for helper in "$helpers"/*.app; do
  id="$(identifier_of "$helper/Contents/Info.plist")"
  case "$helper" in
    *"Renderer).app")
      sign --identifier "$id" --options restrict,kill,runtime \
        --entitlements "$entitlements/helper-renderer-entitlements.plist" "$helper" ;;
    *"GPU).app")
      sign --identifier "$id" --options restrict,kill,runtime \
        --entitlements "$entitlements/helper-gpu-entitlements.plist" "$helper" ;;
    *)
      sign --identifier "$id" --options restrict,library,runtime,kill "$helper" ;;
  esac
done

# Which libraries there are changes with Chromium's releases: all that are.
for library in "$libraries"/*.dylib; do
  [[ -e "$library" ]] || continue
  sign --identifier "$(basename "$library" .dylib)" "$library"
done

sign --identifier "$(identifier_of "$framework/Resources/Info.plist")" "$framework"

if (( updates )); then
  # Sparkle, from the inside out: its two programs, then the framework.
  sign --options runtime "$sparkle/Versions/B/Autoupdate"
  sign --options runtime "$sparkle/Versions/B/Updater.app"
  sign "$sparkle"
fi

if (( ad_hoc )); then
  sign --identifier "$bundle_id" --options restrict,library,runtime,kill \
    --entitlements "$entitlements/app-entitlements.plist" "$app"
else
  sign --identifier "$bundle_id" --options restrict,library,runtime,kill \
    --entitlements "$entitlements/app-entitlements.plist" \
    --requirements "=designated => identifier \"$bundle_id\" and anchor apple generic and certificate 1[field.1.2.840.113635.100.6.2.6] /* exists */ and certificate leaf[field.1.2.840.113635.100.6.1.13] /* exists */" \
    "$app"
fi

echo "==> verify"
codesign --verify --deep --strict "$app"
for bundle in "$app" "$helpers"/*.app; do
  signed_as="$(codesign -dv "$bundle" 2>&1 | sed -n 's/^Identifier=//p')"
  wanted="$(identifier_of "$bundle/Contents/Info.plist")"
  [[ "$signed_as" == "$wanted" ]] || {
    echo "$bundle is signed as $signed_as, but its bundle identifier is $wanted" >&2
    exit 1
  }
done
if (( ! ad_hoc )); then
  for signed in "$app" "$libraries"/*.dylib; do
    [[ -e "$signed" ]] || continue
    details="$(codesign -dvvv "$signed" 2>&1)"
    grep -q '^Authority=Developer ID Application:' <<< "$details" ||
      { echo "$signed is not signed with a Developer ID Application certificate" >&2; exit 1; }
    grep -q '^Timestamp=' <<< "$details" ||
      { echo "$signed has no signing timestamp" >&2; exit 1; }
  done
fi

if (( notarize )); then
  echo "==> notarize (this waits for Apple, usually a few minutes)"
  archive="$stage/notarize.zip"
  result="$stage/notary-result.json"
  ditto -c -k --keepParent "$app" "$archive"
  xcrun notarytool submit --wait --output-format json --keychain-profile "$profile" "$archive" \
    > "$result" || true
  status="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1])).get("status", ""))' "$result" 2> /dev/null || true)"
  submission="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1])).get("id", ""))' "$result" 2> /dev/null || true)"
  if [[ "$status" != "Accepted" ]]; then
    echo "Apple did not accept the app (status: ${status:-none})." >&2
    [[ -z "$submission" ]] ||
      xcrun notarytool log --keychain-profile "$profile" "$submission" >&2 || true
    exit 1
  fi
  rm -f "$archive" "$result"
  xcrun stapler staple "$app"
  xcrun stapler validate "$app"
  spctl --assess --type execute --verbose=2 "$app"
else
  echo "==> not notarized"
fi

echo "==> disk image"
version="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$app/Contents/Info.plist")"
arch="$(lipo -archs "$app/Contents/MacOS/$name" | tr ' ' '-')"
image="$root/build/$name-$version-$arch.dmg"
folder="$stage/image"
mkdir -p "$folder"
ditto "$app" "$folder/$name.app"
ln -s /Applications "$folder/Applications"
rm -f "$image"
hdiutil create -quiet -volname "$name" -srcfolder "$folder" -format UDZO -ov "$image"
rm -rf "$folder"
if (( ! ad_hoc )); then
  codesign --sign "$identity" --timestamp "$image"
fi
if (( notarize )); then
  xcrun notarytool submit --wait --keychain-profile "$profile" "$image" > /dev/null
  xcrun stapler staple "$image"
fi

echo "Version:    $yozora_version (Chromium $chromium_version)"
echo "App:        $app"
echo "Disk image: $image"
