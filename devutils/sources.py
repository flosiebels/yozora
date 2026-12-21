#!/usr/bin/env python3
"""Check the Yozora patch stack and sync owned files into a Chromium checkout."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
MANIFEST = ".yozora-sources.json"


def safe_path(root, name):
    """Refuse path traversal, including symlinks inside the source tree."""
    target = root / name
    if not name or Path(name).is_absolute() or ".." in Path(name).parts:
        raise ValueError(f"Invalid source path: {name!r}")
    if target.resolve() != target or target == root:
        raise ValueError(f"Expected a regular path under {root}: {name!r}")
    return target


def inventory(root):
    overlay = root / "chromium"
    if not overlay.is_dir():
        raise ValueError(f"Missing overlay: {overlay}")
    files = {}
    for path in sorted(overlay.rglob("*")):
        if path.is_symlink():
            raise ValueError(f"Symlink in overlay: {path}")
        if path.is_file() and path.name != ".DS_Store":
            files[path.relative_to(overlay).as_posix()] = path
    return files


def series(folder):
    result = []
    for line in (folder / "series").read_text().splitlines():
        name = line.split("#", 1)[0].strip()
        if not name:
            continue
        path = safe_path(folder, name)
        if path in result or path.suffix != ".patch" or not path.is_file():
            raise ValueError(f"Duplicate or missing patch: {name}")
        result.append(path)
    extra = set(folder.rglob("*.patch")) - set(result)
    if extra:
        raise ValueError(f"Unlisted patch: {min(extra)}")
    return result


def validate(root, files):
    patches = series(root / "patches")
    for patch in patches:
        patch_data = patch.read_bytes()
        if b"--- /dev/null" in patch_data or b"new file mode " in patch_data:
            raise ValueError(f"Move new files in {patch} into chromium/ instead")
        if b"qjz9zk" in patch_data:
            raise ValueError(f"Restore original domains before refreshing {patch}")
        paths = subprocess.check_output(
            ["git", "apply", "--numstat", "-z", "-"], input=patch_data, cwd=root
        )
        for item in paths.rstrip(b"\0").split(b"\0"):
            name = item.split(b"\t", 2)[-1].decode()
            safe_path(root / "chromium", name)
            if name in files:
                raise ValueError(f"{name} belongs to both {patch} and chromium/")
    print(f"Checked {len(patches)} patches and {len(files)} owned files.")


def digest(data):
    return hashlib.sha256(data).hexdigest()


def write(path, data, mode):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as f:
        f.write(data)
    try:
        os.chmod(f.name, mode)
        os.replace(f.name, path)
    finally:
        Path(f.name).unlink(missing_ok=True)


def mount(tree, files):
    """Preflight every change. Never replace local edits or an upstream addition."""
    tree = tree.resolve(strict=True)
    if not (tree / ".gn").is_file() or not (tree / "chrome/VERSION").is_file():
        raise ValueError(f"Not a Chromium checkout: {tree}")
    manifest = safe_path(tree, MANIFEST)
    previous = json.loads(manifest.read_text()) if manifest.is_file() else {}
    current = {}
    changes = []
    for name in sorted(files.keys() | previous.keys()):
        dest = safe_path(tree, name)
        actual = digest(dest.read_bytes()) if dest.exists() else None
        src = files.get(name)
        if src:
            current[name] = digest(src.read_bytes())
        if actual == current.get(name):
            continue
        if actual is not None and actual != previous.get(name):
            raise ValueError(f"Will not overwrite local edits or upstream file: {dest}")
        changes.append((dest, src))
    for dest, src in changes:
        if src:
            write(dest, src.read_bytes(), src.stat().st_mode & 0o777)
        else:
            dest.unlink()
    if current != previous:
        write(manifest, (json.dumps(current, indent=2, sort_keys=True) + "\n").encode(), 0o644)
    print(f"Synced {len(files)} Yozora files, {len(changes)} changed.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=["validate", "mount"])
    parser.add_argument("tree", nargs="?", type=Path)
    args = parser.parse_args()
    files = inventory(ROOT)
    validate(ROOT, files)
    if args.command == "mount":
        if not args.tree:
            parser.error("mount requires a Chromium checkout")
        mount(args.tree, files)


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        sys.exit(str(error))
