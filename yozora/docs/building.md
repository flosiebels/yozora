# Building Yozora

There is no ready-made download yet: Yozora is built from this repository.
This page has the build, the build to install, checking a build, and what
someone changing the browser needs: working on the interface, working on a
patch, and moving to a newer Chromium.

## The build

Needs a Mac with Xcode, about 100 GB of free disk, and patience: a first build
is around two hours on a fast machine.

Once, with [Homebrew](https://brew.sh):

```sh
brew install ninja coreutils esbuild typescript python@3.13 go node
xcodebuild -downloadComponent MetalToolchain
```

Then:

```sh
git clone --recurse-submodules https://github.com/flosiebels/yozora.git
cd yozora
yozora/build.sh all
```

That is the development configuration, and leaves `build/src/out/Dev/Yozora.app`.

`yozora/build.sh -h` lists the stages; any of them can be run by itself, and
`compile` can be run again after a change or after it was stopped.

To use what was built:

```sh
yozora/build.sh run
```

starts it on a profile of its own, kept next to the build
(`build/profiles/dev`), so that it shares nothing with a browser that is
installed. The development build is run without the keychain, as Chromium's
own developers run theirs: macOS takes it for a different program after every
rebuild and would ask about the keychain each time. What that profile saves
is therefore not protected by it. It is for trying the browser, not for real
logins.

## A build to install

The development build only runs where it was built. The one to install is
the release configuration, which takes about two hours to compile:

```sh
yozora/build.sh -m release configure compile
yozora/build.sh -m release package
```

`package` copies the app, signs it, has Apple notarize it and makes a disk
image: `build/package/Yozora.app` and `build/Yozora-<version>-<arch>.dmg`.
It signs with the Developer ID Application certificate in your keychain and
signs in to Apple's notary service with a keychain profile, by default one
called `yozora-notary` (`xcrun notarytool store-credentials yozora-notary`).
No credentials are kept in this repository. Without a certificate,

```sh
YOZORA_SIGN_IDENTITY=- yozora/build.sh -m release package
```

signs ad hoc and sends nothing to Apple: an app for the Mac it was built on.
[`yozora/package.sh`](../package.sh) has the details.

The installed app is called Yozora (`com.siebels.yozora`). It keeps its
profile in `~/Library/Application Support/Yozora` and its key in the keychain
as "Yozora Safe Storage", so that it shares neither with another browser
built from Chromium.

## Checking a build

```sh
node yozora/check.mjs                                   # the development build
node yozora/check.mjs build/src/out/Release/Yozora.app
```

starts the browser on a profile made for the occasion and checks what this
fork adds: that it is the Chromium it should be, that uBlock Origin is there,
ready and blocking, that blocking can be switched off for a site and on
again, that the shell is part of the window, shows the window's
tabs, follows them, has the web page laid into it, and cannot be sent to
another address, and that an address which is typed opens in the tab in
front. It works with the stand-in interface and with Yozora's own. It needs
Node 22 or newer and nothing else, not even a network. Run it on a Mac that is
not busy with something else: on one that is compiling, uBlock Origin takes
minutes to get ready, and the check does not wait that long. It opens a
browser window for half a minute; leave the keyboard alone while it is up, or
what you type goes to that window.

Every line of its report says how long that step took. When a check fails,
what the browser itself wrote during the run is kept, with the steps and what
was open at the end, in `build/logs/check-<time>.log`, and the check says so.

The first start after the browser has been linked anew is the slowest, and
the one to try after a change to the window or the menu bar:

```sh
node yozora/check.mjs --after-relink 5
```

links the development build anew and checks it, five times over.

## The macOS SDK

Upstream builds with the SDK of the Xcode its CI uses, which is usually not
the newest. If your Xcode is newer than that and the build fails in ways that
have nothing to do with a change of yours, build against the older SDK:

```sh
yozora/build.sh -s /Library/Developer/CommandLineTools/SDKs/MacOSX26.5.sdk all
```

The sign of it is a linker error early in the compile, such as
`could not load TAPI file ... libSystem.tbd: malformed file`.

Each configuration (development, release) remembers the SDK it was given, so
`-s` is needed once for each and not again. To go back to Xcode's own SDK,
delete `build/src/out/<Dev or Release>/sdk/selected_macos_sdk` and run the
`configure` stage.

## Working on the interface

The interface is in [`yozora/ui`](../ui), a TypeScript and React project
of its own. The `ui` stage builds it and puts it into the source, and the
compile after it is short:

```sh
yozora/build.sh ui compile
```

In `yozora/ui`, `npm run check` checks the types, lints and runs the unit
tests; none of that needs the browser's source. How the interface is laid out
and how it sits on Chromium is in [its own README](../ui/README.md).

## How old a build may get

Chromium's stable channel gets a release with security fixes about every
week or two, and what was fixed is published with it. A browser that stays
on an older release has bugs that are publicly known.

The rule for Yozora: **a build is good for four weeks** from the date of the
Chromium release it was built from. Between four and eight weeks it should
be replaced when convenient; after eight it should not be used on the open
web. The browser says both by itself (it knows its date, and asks nobody),
so nobody has to remember this.

For whoever makes the builds, that means a new build at least once a month,
on the Chromium that is then current.

## Moving to a newer Chromium

These are the steps. **They have not been carried out yet**: Yozora is still
on the Chromium it started on (156.0.8078.79), and the first move will show
what is missing here. Put down how long it took, and what broke, when it is
done.

1. **Take upstream's new release.** Merge the tag of
   [ungoogled-chromium-macos](https://github.com/ungoogled-software/ungoogled-chromium-macos)
   for the new Chromium into this repository, with its `ungoogled-chromium`
   submodule. What Yozora adds is in `yozora/`, so the merge has little to
   resolve: `README.md`, and upstream's own release workflow, which this
   repository does not have (`.github/workflows/build.yml` and
   `building.yml`, `.github/scripts/`, `announcements.md`). Where the merge
   brings a change to one of those, delete the file again with `git rm`.
2. **Look for a newer uBlock Origin.** Its version is `ublock_version` in
   `yozora/build.sh`, with the checksum of its file beside it.
3. **Fetch the new source into a new tree**, not into the one that has a
   build in it: move `build/` aside first (the `fetch` stage empties the
   tree it is run on, and refuses to unless told to). Then make the base
   tag as [Working on a patch](#working-on-a-patch) says: the `deps` and
   `patch` stages without Yozora's patches, commit, tag `yozora-base`.
4. **Apply Yozora's patches, one at a time**, in the order of
   `yozora/patches/series`, with `git apply --reject`. That puts in every
   part of a patch that still fits, and writes each part that does not
   into a `.rej` file beside the file it is for. (`git apply --3way`,
   which would mark the conflict in the file itself, cannot work here: it
   needs the old Chromium's version of the file, and the new tree does
   not have it.) `shell.patch` holds only files Yozora adds, and always
   applies. The others are short and each is about one thing, so one that
   does not apply says by its name what has moved in Chromium:

   | Patch | What it changes in Chromium | What tends to move |
   |---|---|---|
   | `wiring.patch` | Lists of what is built, the shell's address, registered settings | Lines added next to ours in the same lists |
   | `window.patch` | The browser window's layout and frame | `browser_view*`, `multi_contents_view*`, the Mac frame |
   | `menus.patch` | Commands, the menu bar, keys | `main_menu_builder.mm`, new command numbers |
   | `tabs.patch` | What is saved with a tab, unloading | The session's code |
   | `pages.patch` | Peek, the link under the pointer, links from other apps | Seldom |
   | `bubbles.patch` | Where the browser's bubbles and extension panels hang, and what they look like | The bubbles' own classes (`extension_popup*`), the list of colour mixers |
   | `defaults.patch`, `store.patch`, `ublock.patch`, `name.patch` | Settings' starting values, the Web Store, the bundled extension, the name | ungoogled-chromium's own patches to the same files |

   `git apply --reject` prints a line starting with `error:` for every
   part that did not fit: read all of them, not only the last. A file that
   Chromium has moved or deleted gets no `.rej` file at all, only such a
   line, so find where its code went and put the change in there.

   Put in by hand what the `.rej` files hold, delete them, and commit the
   tree in `build/src` (`git add -A`, then `git commit`). A change that was
   neither applied nor put in by hand is not in the patches that are
   written out, and nothing warns you. Then write the patches out again with
   `yozora/export-patches.sh`, which reads the committed tree.
5. **Compare the interfaces the shell's pages use.** The TypeScript in
   `yozora/ui` knows Chromium's tab strip interface (`tab_strip_api`)
   through declarations written by hand, `yozora/ui/src/chromium.d.ts`. A
   change there fails no build: read the new `.mojom` files against the
   declarations. A mismatch shows only when the page runs.
6. **Build and check**: the development build first (it compiles faster
   after a change), `node yozora/check.mjs`, then the things a script cannot
   do: the keys and the menu bar, dragging (a tab, the sidebar's edge, the
   divider of a split), the window's own buttons, fullscreen, and a real
   site or two with a login, a video and a download. Then the release
   build and its disk image.

## Working on a patch

Changes to the browser itself are made in `build/src`, which is a git
repository of its own, and then written out as the patch files in
`yozora/patches/yozora`.

`build/src` has a tag, `yozora-base`: the source as the `patch` stage leaves
it without Yozora's patches. Everything Yozora changes, it changes from
there. After editing and compiling,

```sh
yozora/export-patches.sh "what changed"
```

takes the difference between that tag and the tree as it stands and writes
the patches from it. Each file's changes go into the patch that
[`yozora/patches/owners`](../patches/owners) names for it, and into
`shell.patch` if it names none. `shell.patch` is meant for the files Yozora
adds; a change to one of Chromium's own files belongs in a patch named for
what it is about, and the script says so when one is not listed yet. The script checks that the patches, applied
to the base in order, give back exactly the tree that was built, and commits
the tree in `build/src`. Commit the changed patch files here with the rest
of the change.

On a newly fetched source the tag has to be made once: take the `yozora/`
lines out of `yozora/patches/series`, run the `deps` and `patch` stages,
commit everything in `build/src` and tag that commit `yozora-base`; put the
lines back, apply Yozora's patches with `git apply`, and commit again.

Never run the `fetch` stage on a tree you have worked in: it puts the source
back to how Chromium published it and deletes everything else, a build
included. The script refuses unless told otherwise.
