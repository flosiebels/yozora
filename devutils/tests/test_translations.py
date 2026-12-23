import unittest

from devutils import translations


class TestTranslations(unittest.TestCase):
    def test_every_text_is_in_every_language(self):
        found = translations.texts()
        self.assertGreater(len(found), 400)
        for language in translations.languages():
            with self.subTest(language=language):
                self.assertEqual(translations.problems(language, found), [])

    def test_every_file_is_a_language_of_the_browser(self):
        files = {path.stem for path in translations.TRANSLATIONS.iterdir()}
        self.assertEqual(files, set(translations.languages()))
