#!/usr/bin/env bash
#
# Writes Yozora's patches from the source tree they were made in.
#
#   yozora/export-patches.sh "what changed"
#
# Changes to the browser are made in build/src, which is a git repository of
# its own. Its tag `yozora-base` is the source as the build's `patch` stage
# leaves it without Yozora's patches; everything Yozora changes, it changes
# from there. This takes the difference between that tag and the tree as it
# stands, writes it out as the patch files in yozora/patches/yozora (each
# file's changes into the patch that yozora/patches/owners names for it, the
# rest into shell.patch), checks that the patches give back exactly this
# tree, and commits the tree in build/src under the message given.
#
# Two things a patch does not carry are put back to what the patches hold
# before the difference is taken, and restored afterwards: the interface's
# pages, which are built from yozora/ui (the patch has small placeholders in
# their place), and the icon and the logos, which are binary. The picture of
# the icons to choose from, among the pages' files, is binary too and is left
# out.
#
# On a newly fetched source the tag has to be made once: take the yozora/
# lines out of yozora/patches/series, run the build's deps and patch stages,
# commit everything in build/src and tag that commit yozora-base; put the
# lines back, apply Yozora's patches with `git apply`, and commit again.

set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
src="$root/build/src"
patches="$root/yozora/patches"
out="$patches/yozora"
base=yozora-base

message="${1:-}"
[[ -n "$message" ]] || { echo "Say what changed: yozora/export-patches.sh \"...\"" >&2; exit 2; }
cd "$src"
git rev-parse --quiet --verify "$base^{commit}" > /dev/null ||
  { echo "build/src has no tag $base: the top of this script says how it is made." >&2; exit 1; }

pages=chrome/browser/resources/yozora_shell
icons=chrome/app/theme/chromium/mac
# On a new source nothing of Yozora's is committed yet, and the checkout
# below would stop with an error that does not say what to do.
git cat-file -e "HEAD:$pages/shell.html" 2> /dev/null ||
  { echo "build/src has no commit with Yozora's files in it yet. Apply the patches, then commit" >&2
    echo "everything there once (git add -A, git commit), and run this again." >&2; exit 1; }
# Yozora's logos, which the build's icon stage puts over Chromium's: pictures
# too, and so in no patch.
logos=()
while IFS= read -r logo; do
  logos+=("$logo")
done < <(git -C "$root/yozora/icon/logos" ls-files | LC_ALL=C sort)
git checkout HEAD -- \
  "$pages"/{shell,overlay,scrim,tab}.{html,js,css} "$pages"/page-{readable,reader,pip}.js \
  "$icons/Assets.car" "$icons/app.icns" "${logos[@]}"
git add -A
# The picture of the icons to choose from is among the pages' files, put
# there by the build's icon stage. It is a picture, so no patch holds it,
# and it is never committed here.
git reset -q -- "$pages/icons.png"

# The patches, in the order the series applies them.
order=()
while IFS= read -r line; do
  [[ "$line" == yozora/*.patch ]] && order+=("$(basename "$line" .patch)")
done < "$patches/series"

owned=()
for name in "${order[@]}"; do
  [[ "$name" == shell ]] && continue
  files=()
  while read -r patch file; do
    [[ "$patch" == "$name" ]] && files+=("$file")
  done < <(grep -v '^#' "$patches/owners" | grep -v '^[[:space:]]*$')
  (( ${#files[@]} )) || { echo "yozora/patches/owners names no file for $name.patch" >&2; exit 1; }
  git diff --cached "$base" -- "${files[@]}" > "$out/$name.patch"
  for file in "${files[@]}"; do owned+=(":(exclude)$file"); done
done
git diff --cached "$base" -- . "${owned[@]}" > "$out/shell.patch"

for name in "${order[@]}"; do
  patch="$out/$name.patch"
  [[ -s "$patch" ]] || { echo "$name.patch came out empty" >&2; exit 1; }
  # On a fresh source the patches are applied before domains are
  # substituted, so a patch must not hold a substituted name.
  if grep -q qjz9zk "$patch"; then
    echo "$name.patch holds a substituted domain name (qjz9zk); it would not apply to a fresh source." >&2
    exit 1
  fi
  if grep -q '^Binary files\|^GIT binary patch' "$patch"; then
    echo "$name.patch holds a binary file, which a patch cannot carry." >&2
    exit 1
  fi
  # The texts that name the browser are rewritten by yozora/rename-strings.py
  # after the patches are applied. A patch of one of them is made against
  # the rewritten text, and would not apply to a fresh source. It shows up
  # here when the tag was made before the script ran, or ran as it was
  # before a change to it: then the tag is to be made anew.
  if grep -q '^diff --git a/[^ ]*\(chromium_strings\|extensions/strings/extensions_strings\)[^ ]*\.\(grd\|grdp\|xtb\) ' "$patch"; then
    echo "$name.patch changes the texts that yozora/rename-strings.py rewrites." >&2
    echo "Make the tag $base anew from the source as the patch stage leaves it, or" >&2
    echo "change the sentence in yozora/rename-strings.py instead of in the source." >&2
    exit 1
  fi
  # The script also rewrites a few sentences in files Yozora adds sentences
  # of its own to (generated_resources.grd). A patch is applied to a fresh
  # source before the script runs: so no line of such a file that a patch
  # leaves as it was, or takes out, may be one the script has rewritten.
  if awk '
      /^diff --git / { texts = ($0 ~ /\.(grd|grdp|xtb)$/) }
      texts && /^[ -]/ && !/^---/ && /Yozora/ { found = 1 }
      END { exit !found }' "$patch"; then
    echo "$name.patch goes by a sentence that yozora/rename-strings.py rewrites: on a fresh source," >&2
    echo "where the patch is applied first, that sentence still says Chromium. Put Yozora's own" >&2
    echo "sentences further from it." >&2
    exit 1
  fi
  printf '%-22s %6s lines, %3s files\n' "$name.patch" \
    "$(wc -l < "$patch" | tr -d ' ')" "$(grep -c '^diff --git' "$patch")"
done

# Do the patches, applied to the base in order, give this tree?
verify="$(mktemp)"
rm -f "$verify"
GIT_INDEX_FILE="$verify" git read-tree "$base"
for name in "${order[@]}"; do
  GIT_INDEX_FILE="$verify" git apply --cached "$out/$name.patch"
done
made="$(GIT_INDEX_FILE="$verify" git write-tree)"
rm -f "$verify"
if [[ "$made" != "$(git write-tree)" ]]; then
  echo "The patches do not give back this tree. Nothing was committed." >&2
  exit 1
fi
echo "The patches, applied to $base in order, give exactly this tree."

# shell.patch is for files Yozora adds. A file of Chromium's that got into
# it is one yozora/patches/owners does not name yet: it still builds, but a
# change to Chromium's own file belongs in a patch that says what it is for.
strays=()
while IFS= read -r file; do
  git cat-file -e "$base:$file" 2> /dev/null && strays+=("$file")
done < <(git diff --cached --name-only "$base" -- . "${owned[@]}")
if (( ${#strays[@]} )); then
  echo "In shell.patch, though they are Chromium's own files (name a patch for each in yozora/patches/owners):"
  printf '  %s\n' "${strays[@]}"
fi

# Nothing to commit when only the way the patches are divided has changed.
if git diff --cached --quiet HEAD; then
  echo "The source is as it was committed: nothing new to commit there."
else
  git commit --quiet -m "$message"
  git log --oneline -1
fi

# The interface and the icon back in, for the next compile.
"$root/yozora/build.sh" icon ui > /dev/null 2>&1 ||
  { echo "yozora/build.sh icon ui failed: run it to see why." >&2; exit 1; }
echo "The interface and the icon are back in the source: compile to use them."
