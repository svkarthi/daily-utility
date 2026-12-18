#!/usr/bin/env python3
"""
Generate Daily Utility logo concept SVGs.

Edit PALETTE / geometry below and re-run:  python3 generate.py
Outputs, next to this script:
  concept-1-modular-d.svg          full-bleed icon (iOS / legacy)
  concept-1-modular-d-fg.svg       transparent foreground for Android adaptive icons
  concept-2-sparkle-mosaic.svg
  concept-2-sparkle-mosaic-fg.svg
"""
import math

W = 1024
BG = "#1A0B3E"        # app splash / adaptive-icon background
BG_GLOW = "#2A1458"   # subtle centre lift (not glossy)
PALETTE = {           # the four tile hues already used by the current icon
    "V": "#8B5CF6",   # violet (brand primary family)
    "C": "#22D3EE",   # cyan
    "M": "#E879F9",   # magenta
    "A": "#FBBF24",   # amber
}

# No two orthogonal neighbours share a colour (Latin square); repeats every 4 tiles.
COLOR_UNIT = [
    ["V", "C", "M", "A"],
    ["M", "A", "V", "C"],
    ["C", "V", "A", "M"],
    ["A", "M", "C", "V"],
]
SHAPE_UNIT = [  # s = rounded square, c = circle
    ["s", "c", "s", "s"],
    ["s", "s", "c", "s"],
    ["c", "s", "s", "c"],
    ["s", "c", "s", "s"],
]


def svg_open(title, defs=""):
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {W}" width="{W}" height="{W}">\n'
        f"<title>{title}</title>\n"
        f"<defs>{defs}</defs>\n"
    )


def bg_defs():
    return (
        f'<radialGradient id="bg" cx="50%" cy="42%" r="72%">'
        f'<stop offset="0" stop-color="{BG_GLOW}"/><stop offset="1" stop-color="{BG}"/>'
        f"</radialGradient>"
    )


def tile(x, y, size, color, shape, rx):
    if shape == "c":
        return f'<circle cx="{x + size / 2:.1f}" cy="{y + size / 2:.1f}" r="{size / 2:.1f}" fill="{PALETTE[color]}"/>'
    return f'<rect x="{x:.1f}" y="{y:.1f}" width="{size}" height="{size}" rx="{rx}" fill="{PALETTE[color]}"/>'


def arc(cx, cy, r, a1, a2):
    x1, y1 = cx + r * math.cos(math.radians(a1)), cy + r * math.sin(math.radians(a1))
    x2, y2 = cx + r * math.cos(math.radians(a2)), cy + r * math.sin(math.radians(a2))
    return f"M {x1:.1f} {y1:.1f} A {r:.1f} {r:.1f} 0 0 1 {x2:.1f} {y2:.1f}"


def write(name, body):
    with open(name, "w", encoding="utf-8") as f:
        f.write(body)
    print("wrote", name)


# ---------------------------------------------------------------- Concept 1
# A letter D assembled from modules: four stacked tiles (stem) + four arc pieces (bowl).
# The pieces do not map to sub-apps, so the mark stays valid as tools are added.
def concept_1_mark():
    T, gap = 128, 12                       # tile size, gap
    pitch = T + gap
    stem_h = 4 * T + 3 * gap               # 548
    top = (W - stem_h) / 2                 # 238
    R = stem_h / 2                         # outer bowl radius, 274
    width = T + gap + R                    # 414
    left = (W - width) / 2                 # 305
    cx, cy = left + pitch, W / 2           # bowl centre = right of the stem gap
    rc = R - T / 2                         # centreline radius for stroked arcs

    stem = ["V", "C", "M", "A"]            # top -> bottom
    bowl = ["M", "V", "A", "C"]            # top -> bottom (differs from the tile it meets)
    out = [f'<g id="mark">']
    for i, color in enumerate(stem):
        out.append(tile(left, top + i * pitch, T, color, "s", 30))
    # Four 42° pieces separated by 4° gaps (= 180°); gap arc length ≈ tile gap.
    for (a1, a2), color in zip([(-90, -48), (-44, -2), (2, 44), (48, 90)], bowl):
        out.append(
            f'<path d="{arc(cx, cy, rc, a1, a2)}" fill="none" stroke="{PALETTE[color]}" '
            f'stroke-width="{T}" stroke-linecap="butt"/>'
        )
    out.append("</g>")
    return "\n".join(out)


# ---------------------------------------------------------------- Concept 2
# A loose mosaic of many tiles (no fixed count) behind the existing white sparkle,
# which sits on a dark hub so it stays legible on every tile colour.
def concept_2_mark():
    n, T, gap = 4, 134, 16
    grid = n * T + (n - 1) * gap            # 584
    start = (W - grid) / 2                  # 220
    hub_r = 168
    out = ['<g id="mark">']
    for r in range(n):
        for c in range(n):
            out.append(tile(start + c * (T + gap), start + r * (T + gap), T,
                            COLOR_UNIT[r][c], SHAPE_UNIT[r][c], 34))
    out.append(f'<circle cx="{W / 2}" cy="{W / 2}" r="{hub_r}" fill="{BG}"/>')
    s = 150  # sparkle arm length
    k = 20   # concavity: control points pulled toward the centre make the sides curve inward
    cx = cy = W / 2
    out.append(
        f'<path d="M {cx} {cy - s} Q {cx + k} {cy - k} {cx + s} {cy} '
        f'Q {cx + k} {cy + k} {cx} {cy + s} Q {cx - k} {cy + k} {cx - s} {cy} '
        f'Q {cx - k} {cy - k} {cx} {cy - s} Z" fill="#FFFFFF"/>'
    )
    out.append("</g>")
    return "\n".join(out)


def scaled(mark, factor):
    if factor == 1:
        return mark
    return (
        f'<g transform="translate({W / 2} {W / 2}) scale({factor}) translate({-W / 2} {-W / 2})">\n'
        + mark + "\n</g>"
    )


def emit(name, title, mark, fg_scale, full_scale=1.0):
    full = (
        svg_open(title, bg_defs())
        + f'<rect width="{W}" height="{W}" fill="url(#bg)"/>\n'
        + scaled(mark, full_scale) + "\n</svg>\n"
    )
    write(f"{name}.svg", full)
    fg = svg_open(title + " (Android adaptive foreground)") + scaled(mark, fg_scale) + "\n</svg>\n"
    write(f"{name}-fg.svg", fg)


if __name__ == "__main__":
    # fg scales keep every piece inside Android's 66% adaptive-icon safe zone;
    # the full-bleed iOS icon can carry a slightly larger mark.
    emit("concept-1-modular-d", "Daily Utility — modular D concept", concept_1_mark(), 0.90, 1.12)
    emit("concept-2-sparkle-mosaic", "Daily Utility — sparkle mosaic concept", concept_2_mark(), 0.74)
