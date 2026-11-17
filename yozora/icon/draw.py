#!/usr/bin/env python3
# Copyright 2026 The Yozora Authors
# Part of Yozora, which is free software under the GNU General Public
# License, version 3: see yozora/LICENSE in Yozora's repository.
# SPDX-License-Identifier: GPL-3.0-only
"""Draws Yozora's icons: writes drawings/<name>.svg for each of them.

    python3 yozora/icon/draw.py

The icon is a disc painted with a few passes of a wide, dry brush, on a dark
ground: the red sun of Japan's flag as a brush would leave it, in colours of
the evening and the night. Each drawing is the same disc in other colours.
The first, "sunset", is the app's icon; the others can be chosen in
Yozora's settings.

Nothing here is drawn by hand: the disc is worked out bristle by bristle
from a fixed seed, so the same drawings come out every time. They use blur
and noise, which only a browser draws: make.sh turns them into pictures.
"""
import math, os, random

HERE = os.path.dirname(os.path.abspath(__file__))

TILE = "M383.41 100 L640.59 100 C722.19 100 763 100 806.92 113.89 C854.88 131.34 892.66 169.12 910.11 217.08 C924 261 924 301.81 924 383.41 L924 640.59 C924 722.19 924 763 910.11 806.92 C892.66 854.88 854.88 892.66 806.92 910.11 C763 924 722.19 924 640.59 924 L383.41 924 C301.81 924 261 924 217.08 910.11 C169.12 892.66 131.34 854.88 113.89 806.92 C100 763 100 722.19 100 640.59 L100 383.41 C100 301.81 100 261 113.89 217.08 C131.34 169.12 169.12 131.34 217.08 113.89 C261 100 301.81 100 383.41 100 Z"


def stops(pairs):
    out = ""
    for p in pairs:
        o, c = p[0], p[1]
        a = f' stop-opacity="{p[2]}"' if len(p) > 2 else ""
        out += f'<stop offset="{o}" stop-color="{c}"{a}/>'
    return out


def lin(name, pairs, x1=0, y1=0, x2=0, y2=1, user=False):
    u = ' gradientUnits="userSpaceOnUse"' if user else ""
    return f'<linearGradient id="{name}"{u} x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}">{stops(pairs)}</linearGradient>'


def rad(name, pairs, cx=0.5, cy=0.5, r=0.5, user=False):
    u = ' gradientUnits="userSpaceOnUse"' if user else ""
    return f'<radialGradient id="{name}"{u} cx="{cx}" cy="{cy}" r="{r}">{stops(pairs)}</radialGradient>'


def svg(background, body, defs=""):
    """The tile with its own soft shadow, a sheen along the top, and the drawing inside."""
    return f'''<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
<defs>
<clipPath id="tile"><path d="{TILE}"/></clipPath>
<filter id="tileShadow" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="12" stdDeviation="14" flood-color="#000" flood-opacity="0.32"/></filter>
<filter id="grain" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="4"/><feColorMatrix values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0.6 0 0 0 -0.18"/></filter>
<filter id="b6" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="6"/></filter>
<filter id="b14" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="14"/></filter>
<filter id="b30" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="30"/></filter>
<filter id="b60" x="-80%" y="-80%" width="260%" height="260%"><feGaussianBlur stdDeviation="60"/></filter>
{lin("sheen", [(0, "#fff", 0.22), (0.5, "#fff", 0)], user=True, x1=0, y1=100, x2=0, y2=360)}
{defs}
</defs>
<g filter="url(#tileShadow)"><path fill="{background}" d="{TILE}"/></g>
<g clip-path="url(#tile)">
{body}
<rect x="100" y="100" width="824" height="824" filter="url(#grain)" opacity="0.10"/>
</g>
<path d="{TILE}" fill="none" stroke="url(#sheen)" stroke-width="4" clip-path="url(#tile)"/>
</svg>
'''


C, R = 512, 262


def mix(a, b, t):
    a, b = a.lstrip("#"), b.lstrip("#")
    pa, pb = [int(a[i:i + 2], 16) for i in (0, 2, 4)], [int(b[i:i + 2], 16) for i in (0, 2, 4)]
    return "#" + "".join(f"{round(x + (y - x) * t):02x}" for x, y in zip(pa, pb))


def ramp(colours, t):
    """The colour a part `t` of the way down a list of colours."""
    t = min(0.9999, max(0.0, t)) * (len(colours) - 1)
    i = int(t)
    return mix(colours[i], colours[i + 1], t - i)


def disc(colours, seed, strokes=6, tilt=-9):
    """The disc: `strokes` passes of a wide brush, one under the other, each a band of bristles."""
    random.seed(seed)
    out = ""
    band = 2 * R / strokes
    for s in range(strokes):
        yc = -R + band * (s + 0.5)
        shift = random.uniform(-16, 16)          # no two passes start in the same place
        forward = s % 2 == 0                      # the brush goes back and forth
        bow = random.uniform(-10, 10)             # and never quite straight
        n = 58
        # bristles hang together in clumps: neighbours leave the paper at much the same place
        ph = [random.uniform(0, 6.28) for _ in range(4)]
        clump = lambda k, a, b: math.sin(k * 0.21 + ph[a]) * 0.6 + math.sin(k * 0.67 + ph[b]) * 0.4
        for k in range(n):
            v = (k / (n - 1) - 0.5) * band * 1.2
            y = yc + v
            if abs(y) >= R + 4:
                continue
            chord = math.sqrt(max(0.0, R * R - y * y))
            edge = abs(v) / (band * 0.6)          # 0 in the middle of the brush, 1 at its edge
            # where the brush is set down the paint is full; where it leaves, it runs dry
            lead = 6 + 12 * max(0, clump(k, 0, 1)) + random.uniform(0, 6)
            trail = 14 + 62 * max(0, clump(k, 2, 3)) + random.uniform(0, 12)
            if random.random() < 0.07:
                trail += random.uniform(30, 70)
            # at the brush's edges the paint gives out early, and paper shows between two passes
            if edge > 0.8:
                trail -= (edge - 0.8) * random.uniform(200, 620)
                lead -= (edge - 0.8) * random.uniform(0, 120)
            x0, x1 = -chord - lead + shift, chord + trail + shift
            if not forward:
                x0, x1 = -chord - trail + shift, chord + lead + shift
            if x1 - x0 < 12:
                continue
            width = random.uniform(4.2, 8.6)
            colour = ramp(colours, (y + R) / (2 * R) + random.uniform(-0.05, 0.05))
            colour = mix(colour, "#ffffff" if random.random() < 0.5 else "#000000", random.uniform(0, 0.045))
            opacity = random.uniform(0.9, 1)
            # a dry bristle skips: gaps, mostly towards the end of the pass
            cuts = [x0, x1]
            if random.random() < 0.1 + 0.2 * edge:
                span = x1 - x0
                at = x0 + span * (random.uniform(0.55, 0.92) if forward else random.uniform(0.08, 0.45))
                gap = random.uniform(8, 70)
                cuts = [x0, at, at + gap, x1] if at + gap < x1 - 6 else [x0, at]
            for a, b in zip(cuts[::2], cuts[1::2]):
                mid = (a + b) / 2
                yy = y + bow * (1 - (mid / (R + 40)) ** 2) * 0.5
                out += f'<path d="M{a:.1f} {y:.1f} Q{mid:.1f} {yy + bow * 0.4:.1f} {b:.1f} {y + random.uniform(-2, 2):.1f}" stroke="{colour}" stroke-width="{width:.1f}" opacity="{opacity:.2f}"/>'
    core = f'<circle r="{R - 46}" fill="url(#core)"/>'
    return f'<g transform="translate({C} {C}) rotate({tilt})" fill="none" stroke-linecap="round">{core}<g filter="url(#wobble)">{out}</g></g>'


def icon(name, colours, ground, seed=3, glow=None):
    defs = (
        lin("bg", [(0, ground[0]), (1, ground[1])])
        + lin("core", [(i / (len(colours) - 1), c) for i, c in enumerate(colours)], x1=0, y1=-R, x2=0, y2=R, user=True)
        + rad("vig", [(0.5, "#000", 0), (1, "#000", 0.55)], cx=512, cy=512, r=640, user=True)
        + '<filter id="wobble" x="-20%" y="-20%" width="140%" height="140%"><feTurbulence type="fractalNoise" baseFrequency="0.018" numOctaves="2" seed="7"/><feDisplacementMap in="SourceGraphic" scale="9"/></filter>'
    )
    halo = f'<circle cx="512" cy="512" r="300" fill="{glow}" opacity="0.28" filter="url(#b60)"/>' if glow else ""
    body = f'{halo}{disc(colours, seed)}<rect x="100" y="100" width="824" height="824" fill="url(#vig)"/>'
    open(os.path.join(HERE, "drawings", name + ".svg"), "w").write(svg("url(#bg)", body, defs))

INK = ("#17161a", "#0c0b0e")
# Name, the disc's colours from top to bottom, the ground's from top to bottom, the glow.
ICONS = [
    ("sunset", ["#ff4f8b", "#ff6a3d", "#ffb347"], INK, "#ff6a3d"),
    ("vermilion", ["#e8452c", "#c92a1e"], INK, "#e8452c"),
    ("ember", ["#ffd166", "#f77f3a", "#c9302c"], INK, "#f77f3a"),
    ("aurora", ["#3ee6c1", "#3aa0f0", "#8a5cf0"], ("#11131c", "#090a10"), "#3aa0f0"),
    ("violet", ["#c56bff", "#7a4df0", "#3b3fd6"], ("#131120", "#0a0912"), "#7a4df0"),
    ("ink", ["#f4efe6", "#d9d2c5"], INK, None),
]

if __name__ == "__main__":
    os.makedirs(os.path.join(HERE, "drawings"), exist_ok=True)
    for name, colours, ground, glow in ICONS:
        icon(name, colours, ground, glow=glow)
