import unittest

from devutils import translations


class TestTranslations(unittest.TestCase):
    def test_every_text_is_in_every_language(self):
        found = translations.texts()
        self.assertGreater(len(found), 400)
        for language in translations.languages():
            with self.subTest(language=language):
                self.assertEqual(translations.problems(language, found), [])

    def test_pages_say_their_encoding_before_their_texts(self):
        # The browser reads a page in pieces. It would misread the first one if the
        # texts, which can fill it, came before the encoding.
        pages = translations.BROWSER / "resources/yozora_shell"
        for path in [pages / "overlay.html", pages / "shell.html", pages / "tab.html",
                     translations.ROOT / "patches/yozora/settings.patch"]:
            with self.subTest(page=path.name):
                before = path.read_text().split("$i18n{yozoraTexts}")[0]
                self.assertIn('<meta charset="utf-8">', before[-300:])

    def test_every_file_is_a_language_of_the_browser(self):
        files = {path.stem for path in translations.TRANSLATIONS.iterdir()}
        self.assertEqual(files, set(translations.languages()))
