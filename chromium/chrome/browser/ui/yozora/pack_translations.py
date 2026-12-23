#!/usr/bin/env python3
# Copyright 2026 The Yozora Authors
# SPDX-License-Identifier: GPL-3.0-only
"""Packs the files of the folder translations into one source file."""

import gzip
import json
from pathlib import Path
import sys


def main():
    out, *files = map(Path, sys.argv[1:])
    arrays, rows = [], []
    for number, file in enumerate(sorted(files)):
        texts = json.loads(file.read_text(encoding='utf-8'))
        packed = gzip.compress(
            json.dumps(texts, ensure_ascii=False,
                       separators=(',', ':')).encode(), 9, mtime=0)
        lines = '\n'.join('    ' + ', '.join(map(str, packed[at:at + 16])) + ','
                          for at in range(0, len(packed), 16))
        arrays.append(f'constexpr uint8_t k{number}[] = {{\n{lines}\n}};\n')
        rows.append(f'    {{"{file.stem}", k{number}}},\n')
    out.write_text(
        '// Written by pack_translations.py.\n\n'
        '#include "chrome/browser/ui/yozora/translations.h"\n\n'
        'namespace yozora {\nnamespace {\n\n' + '\n'.join(arrays) +
        '\nconstexpr TranslationFile kFiles[] = {\n' + ''.join(rows) + '};\n\n'
        '}  // namespace\n\n'
        'base::span<const TranslationFile> TranslationFiles() {\n'
        '  return kFiles;\n}\n\n}  // namespace yozora\n',
        encoding='utf-8')


if __name__ == '__main__':
    main()
