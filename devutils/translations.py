#!/usr/bin/env python3
# Copyright 2026 The Yozora Authors
# SPDX-License-Identifier: GPL-3.0-only
"""Checks that every text of Yozora's own is translated into every language.

    devutils/translations.py            check them
    devutils/translations.py list       print the texts there are, as JSON

A text is in English where it is used. The files in
chromium/chrome/browser/ui/yozora/translations have the other languages, each
with the English texts as keys. A text with a {count} has the plural forms of
the language instead, by the names that Unicode has for them. British English
has only what it spells its own way.
"""

import ast
import html
import json
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parents[1]
BROWSER = ROOT / "chromium/chrome/browser"
TRANSLATIONS = BROWSER / "ui/yozora/translations"

# The plural forms that whole numbers have, where they are not just
# "one" and "other". (Spanish and its like have one more, for millions.)
FORMS = {
    "ar": "zero one two few many other",
    "be": "one few many", "bs": "one few other", "cs": "one few other",
    "cy": "zero one two few many other",
    "he": "one two other", "hr": "one few other", "lt": "one few other",
    "lv": "zero one other", "pl": "one few many", "ro": "one few other",
    "ru": "one few many", "sk": "one few other", "sl": "one two few other",
    "sr": "one few other", "sr-Latn": "one few other", "uk": "one few many",
    **dict.fromkeys(("id", "ja", "km", "ko", "lo", "ms", "my", "th", "vi",
                     "zh-CN", "zh-HK", "zh-TW"), "other"),
}

CPP = r'(?:"(?:[^"\\]|\\.)*"\s*)+'
SCRIPT = r"(?:'(?:[^'\\]|\\.)*'(?:\s*\+\s*)?)+"
HOLE = re.compile(r"\{(\w+)\}")


def cpp_text(source):
    return "".join(ast.literal_eval(part) for part in re.findall(r'"(?:[^"\\]|\\.)*"', source))


def script_text(source):
    return "".join(ast.literal_eval(part) for part in re.findall(r"'(?:[^'\\]|\\.)*'", source))


def texts():
    """Every English text, and whether it has plural forms."""
    found = {}
    for path in sorted([*BROWSER.glob("ui/yozora/*.cc"), *BROWSER.glob("ui/webui/yozora/*.cc"),
                        *BROWSER.glob("ui/webui/yozora/*.mm")]):
        if path.stem.endswith("_unittest") or path.stem == "wording":
            continue
        source = path.read_text()
        calls = re.findall(rf"\bSay\(\s*({CPP})", source)
        if len(calls) != len(re.findall(r"\bSay\(", source)) - source.count("Say(english)"):
            raise ValueError(f"{path.name}: Say() needs its text right there")
        found.update((cpp_text(call), False) for call in calls)
        found.update((cpp_text(many), True)
                     for many in re.findall(rf"\bSayCount\(\s*{CPP},\s*({CPP})", source))
        pages = re.search(r"kPages\[\] = \{(.*?)\n\};", source, re.S)
        if pages:
            found.update((cpp_text(name), False)
                         for name in re.findall(rf"\{{{CPP},\s*({CPP}),", pages[1]))
        commands = re.search(r"kCommands\[\] = \{(.*?)\n\};", source, re.S)
        if commands:
            found.update((cpp_text(name), False)
                         for name in re.findall(rf"\{{\w+,\s*({CPP}),", commands[1]))
    pages = BROWSER / "resources"
    for path in sorted([*pages.glob("yozora_shell/*.[jt]s"), *pages.glob("settings/yozora/*.ts")]):
        if path.stem == "language":
            continue
        source = path.read_text()
        found.update((script_text(call), False)
                     for call in re.findall(rf"\btext\(\s*({SCRIPT})", source))
        found.update((script_text(many), True) for many in
                     re.findall(rf"\bcounted\([^']*?{SCRIPT},\s*({SCRIPT})", source))
    page = (pages / "yozora_shell/tab.html").read_text()
    for pattern in (r"data-text>([^<]*)<", r'aria-label="([^"]*)"', r' title="([^"]*)"'):
        found.update((html.unescape(text).strip(), False) for text in re.findall(pattern, page))
    for patch in sorted((ROOT / "patches/yozora").glob("*.patch")):
        for text in re.findall(r'^\+ *<message name="IDS_YOZORA_[^\n]*\n(.*?)\n\+ *</message>',
                               patch.read_text(), re.S | re.M):
            text = re.sub(r'<ph name="(\w+)">.*?</ph>', r"{\1}", text.lstrip("+").strip())
            found[html.unescape(text)] = False
    return found


def languages():
    build = (BROWSER / "ui/yozora/BUILD.gn").read_text()
    return re.findall(r'"([^"]+)"', re.search(r"yozora_languages = \[(.*?)\]", build, re.S)[1])


def problems(language, found):
    """What is wrong with a file of translations."""
    path = TRANSLATIONS / f"{language}.json"
    if not path.is_file():
        return ["there is no file"]
    pairs = json.loads(path.read_text(encoding="utf-8"), object_pairs_hook=list)
    table = dict(pairs)
    wrong = [] if len(table) == len(pairs) else ["a text is there twice"]
    if language != "en-GB":
        wrong += [f"not translated: {text!r}" for text in found if text not in table]
    for text, value in table.items():
        if text not in found:
            wrong.append(f"no longer used: {text!r}")
            continue
        if found[text] != isinstance(value, list):
            wrong.append(f"plural forms where there should be none, or none: {text!r}")
            continue
        forms = [("", value)] if isinstance(value, str) else value
        if found[text]:
            expected = FORMS.get(language, "one other").split()
            if sorted(name for name, _ in forms) != sorted(expected):
                wrong.append(f"should have the forms {expected}: {text!r}")
        for name, form in forms:
            holes, wanted = sorted(HOLE.findall(form)), sorted(HOLE.findall(text))
            # "One tab" and "two tabs" need no number.
            if name in ("zero", "one", "two") and "count" not in holes:
                wanted.remove("count")
            if holes != wanted or re.sub(HOLE, "", form).strip("{}") != re.sub(HOLE, "", form):
                wrong.append(f"other placeholders than {wanted}: {form!r}")
            if not form or form != form.strip():
                wrong.append(f"empty, or with spaces around it: {text!r}")
    return wrong


def main():
    found = texts()
    if sys.argv[1:] == ["list"]:
        print(json.dumps(found, ensure_ascii=False, indent=1))
        return
    wrong = [f"{language}: {problem}" for language in languages()
             for problem in problems(language, found)]
    wrong += [f"{path.name}: not a language of the browser" for path in TRANSLATIONS.iterdir()
              if path.stem not in languages()]
    if wrong:
        sys.exit("\n".join(wrong))
    print(f"{len(found)} texts in {len(languages())} languages.")


if __name__ == "__main__":
    main()
