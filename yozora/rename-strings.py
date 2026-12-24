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

The same goes for the sentences that ungoogled-chromium has changed: six that
it has cut a link to Google's help out of get their translations back without
the link, and those that have an address of Google's or the name of the build
in them get them back with the same change.

The sentences that Yozora adds to Chromium's own files, for the menus of the
Mac and the page of extensions, get theirs from the files that have all of
Yozora's translations (chrome/browser/ui/yozora/translations).

It is run by the patch stage of yozora/build.sh, after the patches are
applied. Run again on a tree it has been run on, it changes nothing: so
after a change to this script, the files it rewrites have to be put back to
how Chromium has them before it is run again, and the tag yozora-base made
anew from what it then leaves (the patch validator says how the tag is made). In a
build/src that has a commit from before the script first ran, that is
`git checkout <that commit> -- <the files>`; otherwise the files are taken
from the source archive again.

No patch may change one of these files: a patch is made against the texts
as this script leaves them, and is applied, on a fresh source, before it
has run. the patch validator refuses to write one. A sentence of
Chromium's that Yozora wants to read differently is changed here.
"""

import html
import json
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

# Sentences about performance that ended in a link to Google's help, which
# ungoogled-chromium has taken out of the English ones only: the number
# Chromium's translations have for each, and its name.
UNLINKED = {
    '5768371961535086509': 'IDS_SETTINGS_PERFORMANCE_MEMORY_SAVER_MODE_SETTING_DESCRIPTION',
    '1896836275755235458': 'IDS_SETTINGS_PERFORMANCE_BATTERY_SAVER_MODE_SETTING_DESCRIPTION',
    '4548534452171747496': 'IDS_SETTINGS_PERFORMANCE_PRELOAD_TOGGLE_SUMMARY',
    '1972313920920745320': 'IDS_SETTINGS_PERFORMANCE_TAB_DISCARDING_EXCEPTIONS_ADD_DIALOG_HELP',
    '5226514125747186': 'IDS_SETTINGS_PERFORMANCE_DISCARD_RING_TREATMENT_ENABLED_DESCRIPTION_WITH_LEARN_LINK',
    '4808525520374557629': 'IDS_SETTINGS_PERFORMANCE_INTERVENTION_NOTIFICATION_ENABLED_DESCRIPTION',
}

# Sentences whose English ungoogled-chromium changed in some other way: it has
# made the addresses of Google's in them useless, or added its name to that of
# the build. The name of each, and the number Chromium's translations have for it.
SUBSTITUTED = {
    'IDS_AUTOFILL_SETTINGS_EMAIL_VERIFICATION_WHEN_ON_CONFIRM': '7888219259712865185',
    'IDS_CLEAR_BROWSING_DATA_HISTORY_NOTICE': '6129691635767514872',
    'IDS_CONNECTION_HELP_MITM_SOFTWARE_DETAILS': '7407424307057130981',
    'IDS_CONTEXTUAL_TASKS_ACCOUNT_MENU_SIGN_OUT_OF_ALL_GOOGLE_COM_ACCOUNTS': '67008498521868073',
    'IDS_CONTEXTUAL_TASKS_ACCOUNT_MENU_SIGN_OUT_OF_GOOGLE_COM': '2241152885794021133',
    'IDS_HISTORY_OTHER_FORMS_OF_HISTORY_GMA_AND_GAA': '1010148478459329879',
    'IDS_HISTORY_OTHER_FORMS_OF_HISTORY_GMA_AND_GAA_CRITICAL_ACTIONS': '992501626255096403',
    'IDS_HISTORY_OTHER_FORMS_OF_HISTORY_GMA_ONLY': '9198613052465150219',
    'IDS_JAVASCRIPT_UNSUPPORTED_ERROR_APPLESCRIPT_MAC': '2564520396658920462',
    'IDS_NTP_MODULES_TASKS_INFO': '9066394310994446814',
    'IDS_PASSWORD_MANAGER_UI_PASSKEY_HIDDEN_INFO_LABEL': '2901431118738474110',
    'IDS_PASSWORD_MANAGER_UI_WEB_PROMO_CARD_DESCRIPTION': '8914030287343429787',
    'IDS_SETTINGS_GLIC_EXPERIMENTAL_TRIGGERING_SUB_LABEL': '2595270892115552212',
    'IDS_SETTINGS_GLIC_EXPERIMENTAL_TRIGGERING_SUB_LABEL_V2': '2595270892115552212',
    'IDS_SETTINGS_TRACKING_PROTECTION_SITES_ALLOWED_COOKIES_DESCRIPTION': '6298456705131259420',
    'IDS_VERSION_UI_OFFICIAL': '969892804517981540',
    'IDS_VERSION_UI_UNOFFICIAL': '988159990683914416',
}

# Yozora's translations, a file for each language, and the languages that
# Chromium's files have an older name for.
OWN = pathlib.Path(__file__).resolve().parents[1] / 'chromium/chrome/browser/ui/yozora/translations'
OLDER = {'iw': 'he', 'no': 'nb'}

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
# the name ("Chromuim", "Chormium", Azerbaijani "Xrom"). These are looked for only in the translation of a
# sentence that is renamed and whose English names nothing else beginning
# so (Chrome for Testing, ChromeOS, the Chromium project): there the word
# can only be the browser's name.
OTHERWISE = re.compile(
    r'(?:Google[ \u00a0])?Chrom(?:imum|uim|eium|iun|u(?![a-z])|e(?!book|OS|\s?OS))'
    r'|Ch(?:ormium|roumium|rimium)|Xrom(?!\w)'
)


def named(found):
    """Yozora's name in place of a name that was found, with the key's mark before it if it had one."""
    return ('&amp;' if '&amp;' in found.group(0) else '') + NAME


MESSAGE = re.compile(r'(<message\b[^>]*>)(.*?)(</message>)', re.S)
PART = re.compile(r'<part\s+file="([^"]+)"')
TAG = re.compile(r'(<[^>]*>)')
LINK = re.compile(r'<ph name="BEGIN_LINK" />.*<ph name="END_LINK" />', re.S)
# What ends a sentence in the languages Chromium is translated into. Thai has
# nothing of the kind.
SENTENCE_END = '.。।။።։؟?!۔'
# The marks for the direction of writing, which may be around a sentence.
DIRECTION = '\u200e\u200f\u202a\u202b\u202c'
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


def unlinked(text):
    """A translation without its last sentence, which is or has the link in it ("Learn more about ...")."""
    before, after = LINK.split(text)
    before = before.rstrip()
    if before.rstrip(DIRECTION)[-1] not in SENTENCE_END:
        # Latvian and Russian have words of that sentence before the link.
        end = max(before.rfind(mark + ' ') for mark in SENTENCE_END)
        before = before[: end + 1] or before
    return before + ''.join(mark for mark in after if mark in DIRECTION)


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


def names(grit, path):
    """The number of each sentence of a file and its parts, by its name."""
    from grit.node import message  # pylint: disable=import-outside-toplevel

    root = grit.Parse(str(path), debug=False, defines=Whatever(), target_platform='darwin')
    return {
        node.attrs['name']: node.GetCliques()[0].GetId()
        for node in root
        if isinstance(node, message.MessageNode)
    }


def own_sentences(grit, path):
    """The number of each sentence that Yozora adds to a file, by its English text with a {NAME} for what is filled in."""
    from grit.node import message  # pylint: disable=import-outside-toplevel

    root = grit.Parse(str(path), debug=False, defines=Whatever(), target_platform='darwin')
    found = {}
    for node in root:
        if isinstance(node, message.MessageNode) and node.attrs['name'].startswith('IDS_YOZORA_'):
            clique = node.GetCliques()[0]
            english = ''.join(
                part if isinstance(part, str) else '{' + part.GetPresentation() + '}'
                for part in clique.GetMessage().GetContent()
            )
            found[english] = clique.GetId()
    return found


def with_own(text, sentences, language):
    """A file of translations with those of Yozora's sentences that it does not have."""
    file = OWN / f'{OLDER.get(language, language)}.json'
    translated = json.loads(file.read_text(encoding='utf-8'))
    added = ''
    for english, number in sentences.items():
        if f'<translation id="{number}">' in text:
            continue
        # British English has only what it spells its own way.
        if english not in translated and language != 'en-GB':
            sys.exit(f'{file.name}: no translation of {english!r}')
        sentence = html.escape(translated.get(english, english), quote=False)
        sentence = re.sub(r'\{(\w+)\}', r'<ph name="\1" />', sentence)
        added += f'<translation id="{number}">{sentence}</translation>\n'
    return text.replace('</translationbundle>', added + '</translationbundle>')


def with_substituted(text, sentences):
    """A file of translations with those of SUBSTITUTED, changed as their English is, under their new numbers."""
    translated = {found.group(2): found.group(4) for found in TRANSLATION.finditer(text)}
    added = ''
    for name, number in sentences.items():
        sentence = translated.get(SUBSTITUTED[name])
        if sentence is None or number in translated:
            continue
        sentence = sentence.replace('google.com', '9oo91e.qjz9zk')
        if name.startswith('IDS_VERSION_UI_'):
            sentence += ', ungoogled-chromium'
        translated[number] = sentence
        added += f'<translation id="{number}">{sentence}</translation>\n'
    return text.replace('</translationbundle>', added + '</translationbundle>')


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    source = pathlib.Path(sys.argv[1]).resolve()
    sys.path.insert(0, str(source / 'tools' / 'grit'))
    from grit import grd_reader  # pylint: disable=import-outside-toplevel

    headings = set()
    restored = set()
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

        numbered = names(grd_reader, grd)
        shortened = {old: numbered[name] for old, name in UNLINKED.items() if name in numbered}

        substituted = {name: numbered[name] for name in SUBSTITUTED if name in numbered}

        own = own_sentences(grd_reader, grd)

        files = 0
        for path in sorted(source.glob(translations)):
            text = path.read_text(encoding='utf-8')

            def carried(found):
                number = found.group(2)
                if number in shortened and number != shortened[number]:
                    text = renamed(unlinked(found.group(4)), loosely=True)
                    return found.group(1) + shortened[number] + found.group(3) + text + found.group(5)
                if number not in moved:
                    return found.group(0)
                carried_over = renamed(found.group(4), loosely=number in plain)
                if number in googles:
                    carried_over = carried_over.replace('Google', NAME)
                return found.group(1) + moved[number] + found.group(3) + carried_over + found.group(5)

            changed = TRANSLATION.sub(carried, text)
            changed = with_substituted(changed, substituted)
            if own:
                changed = with_own(changed, own, re.search(r'<translationbundle lang="([^"]+)"', text).group(1))
            if changed != text:
                path.write_text(changed, encoding='utf-8')
                files += 1
            restored |= {name for name, number in substituted.items() if f'<translation id="{number}">' in changed}
            restored |= {old for old, new in shortened.items() if f'<translation id="{new}">' in changed}
        print(f'{main_file}: {sentences} sentences renamed, {len(moved)} numbers moved, '
              f'{files} files of translations carried over')

    missing = {text for text in GOOGLE_IS_THE_BROWSER if text.replace('Google', NAME) not in headings}
    if missing:
        sys.exit(f'Not found, so not renamed: {sorted(missing)}. Chromium may have reworded it.')
    lost = {name for old, name in UNLINKED.items() if old not in restored} | SUBSTITUTED.keys() - restored
    if lost:
        sys.exit(f'No translations found for {sorted(lost)}. Chromium may have reworded them.')


if __name__ == '__main__':
    main()
