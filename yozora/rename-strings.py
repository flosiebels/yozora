#!/usr/bin/env python3
"""Has the browser's own texts say Yozora where they say Chromium.

    yozora/rename-strings.py SOURCE_TREE

Chromium keeps every sentence that names the browser apart from the rest, in
files of their own (chromium_strings.grd and three more), so that a browser
built from it can say its own name: Google's has a twin of each file that
says "Chrome". This rewrites those files, and their translations into every
language, to say "Yozora". It does the same for the sentences that name the
browser although they are in the files all browsers share.

Where a sentence means the project and not the browser ("the Chromium open
source project", "The Chromium Authors", ChromiumOS), it is left as it is:
Yozora is built from Chromium, and says so.

A translation is found by a number worked out from the English text, so a
sentence that changes gets another number. The translations are given the
new numbers, worked out by Chromium's own tool for these files (grit, which
is in the source), and are rewritten in the same way. Without that, every
renamed sentence would be shown in English in every other language.

It is run by the patch stage of yozora/build.sh, after the patches are
applied. Run again on a tree it has been run on, it changes nothing: so
after a change to this script, the files it rewrites have to be put back to
how Chromium has them before it is run again, and the tag yozora-base made
anew from what it then leaves (yozora/export-patches.sh says how the tag is made). In a
build/src that has a commit from before the script first ran, that is
`git checkout <that commit> -- <the files>`; otherwise the files are taken
from the source archive again.

No patch may change one of these files: a patch is made against the texts
as this script leaves them, and is applied, on a fresh source, before it
has run. yozora/export-patches.sh refuses to write one. A sentence of
Chromium's that Yozora wants to read differently is changed here.
"""

import pathlib
import re
import sys

# The sets of texts that name the browser: the file of the English ones, the
# files that are parts of it, and where its translations are.
SETS = [
    (
        'chrome/app/chromium_strings.grd',
        ['chrome/app/settings_chromium_strings.grdp'],
        'chrome/app/resources/chromium_strings_*.xtb',
    ),
    (
        'components/components_chromium_strings.grd',
        [],
        'components/strings/components_chromium_strings_*.xtb',
    ),
    # What is said about an extension that another program put in. Here the
    # sentences that name the browser are a part of a file that has all the
    # other sentences about extensions too, none of which names it.
    (
        'extensions/strings/extensions_strings.grd',
        ['extensions/strings/extensions_chromium_strings.grdp'],
        'extensions/strings/extensions_strings_*.xtb',
    ),
    # The sentences every browser built from Chromium shares. They are meant
    # not to name the browser, and a few dozen do all the same (what is said
    # about a password, a card, a page that is not safe). The parts are the
    # file's own list of them.
    (
        'components/components_strings.grd',
        None,
        'components/strings/components_strings_*.xtb',
    ),
    (
        'components/privacy_sandbox_strings.grd',
        None,
        'components/strings/privacy_sandbox_strings_*.xtb',
    ),
    # The browser's own sentences that do not name it. One of them names
    # Google where the browser is meant: see GOOGLE_IS_THE_BROWSER.
    (
        'chrome/app/generated_resources.grd',
        None,
        'chrome/app/resources/generated_resources_*.xtb',
    ),
]

NAME = 'Yozora'

# Sentences that say "Google" and mean the browser, by their English text:
# the heading of the settings about the browser's user ("You and Google"),
# which in Yozora has nothing of Google's under it but a page of services
# that is called Google's by name. The word is changed in them and in their
# translations. Where a sentence means Google itself (its account, its
# services, its store), it is left as it is.
GOOGLE_IS_THE_BROWSER = {'You and Google'}

# "Chromium" as the browser's name, wherever it stands: many languages write
# an ending straight onto the name (Finnish "Chromiumin", Korean
# "Chromium에서"), and some put no space before it, so it is not looked for
# as a word by itself. A translation may also have put the mark for a menu's
# key (&amp;) inside the name ("Chr&amp;omium"). Hindi and Nepali write the
# name in their own letters ("क्रोमियम"), and Czech and Slovak change its
# ending ("Chromia", "Chromiu", "Chromiem", "Chromiom").
#
# Not where what follows shows that something else is meant: ChromiumOS, and
# the project where it is named in so many words. The one sentence that
# names the project in every language is dealt with by its link, below.
#
# A few translations say "Google Chromium" where the English says only
# "Chromium": the "Google" goes with the name, or Yozora would be called
# Google's. No English sentence says it.
BROWSER = re.compile(
    r'(?:Google[ \u00a0])?(?:C(?:&amp;)?h(?:&amp;)?r(?:&amp;)?o(?:&amp;)?m(?:&amp;)?i(?:&amp;)?u(?:&amp;)?m'
    r'|क्रोमियम|Chromi(?:a|u|em|om)(?!\w))'
    r'(?!OS|\s?OS(?![a-z])| open[- ]source| Authors| project|\.org|-based)'
)


# A translator now and then wrote "Chrome" where the English sentence says
# "Chromium" (German, French and British English among them), or misspelt
# the name ("Chromuim"). These are looked for only in the translation of a
# sentence that is renamed and whose English names nothing else beginning
# so (Chrome for Testing, ChromeOS, the Chromium project): there the word
# can only be the browser's name.
OTHERWISE = re.compile(
    r'(?:Google[ \u00a0])?Chrom(?:imum|uim|eium|iun|u(?![a-z])|e(?!book|OS|\s?OS))'
)


def named(found):
    """Yozora's name in place of a name that was found, with the key's mark before it if it had one."""
    return ('&amp;' if '&amp;' in found.group(0) else '') + NAME


MESSAGE = re.compile(r'(<message\b[^>]*>)(.*?)(</message>)', re.S)
PART = re.compile(r'<part\s+file="([^"]+)"')
TAG = re.compile(r'(<[^>]*>)')
TRANSLATION = re.compile(r'(<translation id=")(\d+)(">)(.*?)(</translation>)', re.S)


class Whatever(dict):
    """Answers that anything a file of sentences asks about is so defined, and is not so."""

    def __len__(self):
        # Not empty: an empty answer is taken for none at all.
        return 1

    def __contains__(self, key):
        return True

    def __getitem__(self, key):
        return False

    def get(self, key, default=None):
        return False


def renamed(text, loosely=False):
    """A sentence with the browser's name changed, tags left as they are.

    `loosely` is for a translation that may have the name written some
    other way: see OTHERWISE.

    What is between the placeholders BEGIN_LINK_CHROMIUM and
    END_LINK_CHROMIUM is the link to the Chromium project on the About page
    ("made possible by the Chromium open source project"), in every
    language, whatever order its words are in: it is left as it is.
    """
    parts = []
    project = False
    for part in TAG.split(text):
        if part.startswith('<'):
            if 'BEGIN_LINK_CHROMIUM' in part:
                project = True
            elif 'END_LINK_CHROMIUM' in part:
                project = False
        elif not project:
            part = BROWSER.sub(named, part)
            if loosely:
                part = OTHERWISE.sub(NAME, part)
        parts.append(part)
    return ''.join(parts)


def rewritten(found):
    """A sentence of an English file as it is to read, between its tags."""
    text = renamed(found.group(2))
    if text.strip() in GOOGLE_IS_THE_BROWSER:
        text = text.replace('Google', NAME)
    return found.group(1) + text + found.group(3)


def numbers(grit, path):
    """The number and the English text of every sentence of a file and its parts, in the order they are in."""
    from grit.node import message  # pylint: disable=import-outside-toplevel

    # Which sentences a build uses depends on what it is built for; here
    # every one is wanted, so every question of that kind is answered alike.
    root = grit.Parse(str(path), debug=False, defines=Whatever(), target_platform='darwin')
    found = []
    for node in root:
        if isinstance(node, message.MessageNode):
            found.extend(
                (clique.GetId(), clique.GetMessage().GetRealContent())
                for clique in node.GetCliques()
            )
    return found


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    source = pathlib.Path(sys.argv[1]).resolve()
    sys.path.insert(0, str(source / 'tools' / 'grit'))
    from grit import grd_reader  # pylint: disable=import-outside-toplevel

    headings = set()
    for main_file, parts, translations in SETS:
        grd = source / main_file
        if parts is None:
            files_of_set = [grd, *(grd.parent / part for part in PART.findall(grd.read_text(encoding='utf-8')))]
        else:
            files_of_set = [grd, *(source / part for part in parts)]
        before = numbers(grd_reader, grd)
        sentences = 0
        for path in files_of_set:
            text = path.read_text(encoding='utf-8')
            changed, count = MESSAGE.subn(rewritten, text)
            if changed != text:
                path.write_text(changed, encoding='utf-8')
                sentences += sum(
                    1
                    for old, new in zip(MESSAGE.findall(text), MESSAGE.findall(changed))
                    if old != new
                )
        after = numbers(grd_reader, grd)
        if len(before) != len(after):
            sys.exit(f'{main_file}: the sentences are not the same ones after renaming')
        moved = {old: new for (old, _), (new, _) in zip(before, after) if old != new}
        # The sentences whose English, renamed, names nothing else that
        # begins like the old name: by their old numbers.
        plain = {
            old
            for (old, _), (new, english) in zip(before, after)
            if old != new and 'Chrom' not in english
        }

        headings |= {english.strip() for _, english in after}
        # Those that say "Google" for the browser: by their old numbers.
        googles = {old for old, english in before if english.strip() in GOOGLE_IS_THE_BROWSER}

        files = 0
        for path in sorted(source.glob(translations)):
            text = path.read_text(encoding='utf-8')

            def carried(found):
                number = found.group(2)
                if number not in moved:
                    return found.group(0)
                carried_over = renamed(found.group(4), loosely=number in plain)
                if number in googles:
                    carried_over = carried_over.replace('Google', NAME)
                return found.group(1) + moved[number] + found.group(3) + carried_over + found.group(5)

            changed = TRANSLATION.sub(carried, text)
            if changed != text:
                path.write_text(changed, encoding='utf-8')
                files += 1
        print(f'{main_file}: {sentences} sentences renamed, {len(moved)} numbers moved, '
              f'{files} files of translations carried over')

    missing = {text for text in GOOGLE_IS_THE_BROWSER if text.replace('Google', NAME) not in headings}
    if missing:
        sys.exit(f'Not found, so not renamed: {sorted(missing)}. Chromium may have reworded it.')


if __name__ == '__main__':
    main()
