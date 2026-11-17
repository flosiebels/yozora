#!/usr/bin/env python3
"""Puts back the few addresses Yozora needs that domain substitution rewrote.

    yozora/restore-domains.py SOURCE_TREE

ungoogled-chromium's domain substitution rewrites every Google address in
the source. yozora/patches/domains lists the places where Yozora needs the
real one, each as a file and the address as Chromium has it. For each, this
works out what the substitution made of the address (by ungoogled-chromium's
own rules, domain_regex.list) and replaces exactly that, in that file.

It is run by the patch stage of yozora/build.sh, after the substitution. It
can be run again on a tree it has already been run on. If a listed address
is in its file in neither form, the source has changed and the list no
longer says what it should: that is an error, not something to pass over.
"""

import pathlib
import re
import sys


def read_rules(path):
    """ungoogled-chromium's substitution rules: one `pattern#replacement` a line."""
    rules = []
    for line in path.read_text(encoding='utf-8').splitlines():
        if line:
            pattern, replacement = line.split('#', 1)
            rules.append((re.compile(pattern), replacement))
    return rules


def substituted(address, rules):
    """What domain substitution makes of an address."""
    for pattern, replacement in rules:
        address = pattern.sub(replacement, address)
    return address


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    source = pathlib.Path(sys.argv[1])
    root = pathlib.Path(__file__).resolve().parent.parent
    rules = read_rules(root / 'ungoogled-chromium' / 'domain_regex.list')

    failed = False
    listing = root / 'yozora' / 'patches' / 'domains'
    for line in listing.read_text(encoding='utf-8').splitlines():
        if not line.strip() or line.startswith('#'):
            continue
        name, address = line.split()
        rewritten = substituted(address, rules)
        if rewritten == address:
            print(f'{address} is not an address the substitution rewrites', file=sys.stderr)
            failed = True
            continue
        path = source / name
        text = path.read_text(encoding='utf-8')
        if rewritten in text:
            path.write_text(text.replace(rewritten, address), encoding='utf-8')
            print(f'{name}: {address}')
        elif address not in text:
            print(f'{name} has {address} in neither form', file=sys.stderr)
            failed = True
    if failed:
        sys.exit(1)


if __name__ == '__main__':
    main()
