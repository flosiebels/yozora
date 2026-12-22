import os
from pathlib import Path
import tempfile
import unittest

from devutils import sources


class TestSources(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        self.tree = self.root / "source"
        (self.tree / "chrome").mkdir(parents=True)
        (self.tree / ".gn").touch()
        (self.tree / "chrome/VERSION").touch()
        self.overlay = self.root / "chromium"
        self.overlay.mkdir()
        (self.overlay / "a").write_text("one")
        (self.overlay / "b").write_text("two")
        self.patches = self.root / "patches"
        self.patches.mkdir()
        (self.patches / "series").write_text("test.patch\n")

    def sync(self):
        sources.mount(self.tree, sources.inventory(self.root))

    def test_mount_is_incremental_and_prunes_only_owned_files(self):
        self.sync()
        os.utime(self.tree / "b", (10, 10))
        (self.tree / "other").touch()
        (self.overlay / "a").unlink()
        self.sync()
        self.assertFalse((self.tree / "a").exists())
        self.assertTrue((self.tree / "other").exists())
        self.assertEqual((self.tree / "b").stat().st_mtime, 10)

    def test_upstream_conflict_refuses_all_changes(self):
        (self.tree / "b").write_text("from Chromium")
        with self.assertRaises(ValueError):
            self.sync()
        self.assertFalse((self.tree / "a").exists())

    def test_local_changes_survive_updates_and_removal(self):
        self.sync()
        (self.tree / "b").write_text("edited")
        (self.overlay / "b").write_text("changed")
        with self.assertRaises(ValueError):
            self.sync()
        (self.overlay / "b").unlink()
        with self.assertRaises(ValueError):
            self.sync()
        self.assertEqual((self.tree / "b").read_text(), "edited")

    def test_no_path_escape(self):
        for name in ("../file", "/tmp/file"):
            with self.assertRaises(ValueError):
                sources.safe_path(self.tree, name)
        (self.tree / "link").symlink_to(self.root)
        with self.assertRaises(ValueError):
            sources.safe_path(self.tree, "link/a")

    def test_series_disallows_duplicates_and_unlisted_files(self):
        (self.patches / "test.patch").touch()
        (self.patches / "series").write_text("test.patch\ntest.patch\n")
        with self.assertRaises(ValueError):
            sources.series(self.patches)
        (self.patches / "series").write_text("")
        with self.assertRaises(ValueError):
            sources.series(self.patches)

    def test_one_owner_per_file(self):
        (self.patches / "test.patch").write_text("--- a/a\n+++ b/a\n@@ -1 +1 @@\n-1\n+2\n")
        with self.assertRaisesRegex(ValueError, "belongs to both"):
            sources.validate(self.root, sources.inventory(self.root))
