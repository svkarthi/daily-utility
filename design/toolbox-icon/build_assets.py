#!/usr/bin/env python3
"""
Build every Daily Utility icon/brand asset from the toolbox illustration.

Usage:
  python3 build_assets.py SOURCE_PNG [--repo-root /path/to/daily-utility]

SOURCE_PNG is one of the 1254x1254 toolbox renders (e.g. img2.png). The script:
  1. Removes the baked white corners and edge-extends the purple background.
  2. Makes a small-size-friendly "compact master": erases the decorative
     sparkles / plus badge / ribbon with a harmonic (Laplace) background fill,
     then zooms the toolbox + tiles ~15% so they read at launcher sizes.
  3. Derives every icon asset, including a simplified 64px favicon mark,
     safe-zoned Android adaptive foreground, monochrome silhouette, and splash.

Writes:
  assets/icon.png                     1024 RGB   iOS / Expo universal icon
  assets/android-icon-foreground.png  1024 RGBA  adaptive foreground (safe-zoned)
  assets/android-icon-monochrome.png  1024 RGBA  themed-icon silhouette
  assets/splash.png                   1024 RGBA  Expo splash (transparent bg)
  assets/favicon.png                    64 RGB   simplified small-size mark
  public/apple-touch-icon.png          180 RGB
  public/icon-192.png                  192 RGB
  public/icon-512.png                  512 RGB
  public/maskable-icon-512.png         512 RGB   PWA maskable (safe-zoned)
  assets/store/playstore-icon-512.png  512 RGB   Play Store listing icon

Requires: pillow, numpy, scipy.
"""
import argparse
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage as ndi
from scipy import sparse
from scipy.sparse.linalg import spsolve

MASTER = 1024
# Android adaptive layer: 108dp canvas, 72dp visible, 66dp safe circle.
# The compact master's content fits the safe circle at 64% scale.
ADAPTIVE_SCALE = 0.64
# PWA maskable: content must stay inside the inner 80% circle.
MASKABLE_SCALE = 0.88
# Zoom crop around the tiles + toolbox (compact master).
COMPACT_SIDE = 890
COMPACT_CENTER = (509, 504)
SPLASH_ART_SIZE = 560
ROUNDED_RADIUS = 0.2237  # corner radius / size of the baked rounded square
REPO_ROOT = Path(__file__).resolve().parents[2]


def load_source(path: Path):
    """Return full-bleed 1024 RGB with white baked corners seamlessly filled."""
    im = Image.open(path).convert("RGB")
    a = np.array(im).astype(np.float32)

    # White corners connected to the image border = outside the baked rounded square.
    white = a.min(axis=2) >= 242
    lab, _ = ndi.label(white)
    border = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]])))
    border.discard(0)
    outside = np.isin(lab, list(border))
    inside = ~outside

    # Edge-extend the background from >=40px inside the shape (past the white
    # anti-aliased rim), blur the synthetic area, then cross-fade into the art.
    dist_in = ndi.distance_transform_edt(inside)
    known = dist_in >= 40
    idx = ndi.distance_transform_edt(~known, return_distances=False, return_indices=True)
    fill = a[tuple(idx)]
    fill_blur = np.array(
        Image.fromarray(np.clip(fill, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(40))
    ).astype(np.float32)
    mask = np.array(
        Image.fromarray((known * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(32))
    ).astype(np.float32) / 255.0
    mask = np.clip(mask, 0, 1)[..., None]
    blended = a * mask + fill_blur * (1 - mask)

    ys, xs = np.where(inside)
    x0, x1, y0, y1 = xs.min(), xs.max(), ys.min(), ys.max()
    cx, cy = (x0 + x1) / 2.0, (y0 + y1) / 2.0
    half = (max(x1 - x0 + 1, y1 - y0 + 1) + 2) / 2.0
    crop = (int(round(cx - half)), int(round(cy - half)), int(round(cx + half)), int(round(cy + half)))
    full = Image.fromarray(np.clip(blended, 0, 255).astype(np.uint8)).crop(crop)
    return full.resize((MASTER, MASTER), Image.LANCZOS)


def _harmonic_fill(a, mask, valid_bg, roi):
    """Solve Laplace's equation inside ROI unknowns using valid background as Dirichlet boundary."""
    x0, y0, x1, y1 = roi
    sub_a = a[y0:y1, x0:x1]
    unk = ~valid_bg[y0:y1, x0:x1]
    h, w = unk.shape
    ys, xs = np.where(unk)
    n = len(ys)
    idx = -np.ones((h, w), np.int64)
    idx[ys, xs] = np.arange(n)

    diag = np.zeros(n)
    rhs = np.zeros((n, 3))
    rows, cols, vals = [], [], []
    for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1)):
        ny, nx = ys + dy, xs + dx
        inside = (ny >= 0) & (ny < h) & (nx >= 0) & (nx < w)
        pos = np.where(inside)[0]
        diag[pos] += 1.0
        j = idx[ny[pos], nx[pos]]
        isu = j >= 0
        rows.append(pos[isu]); cols.append(j[isu]); vals.append(-np.ones(isu.sum()))
        kpos = pos[~isu]
        rhs[kpos] += sub_a[ny[kpos], nx[kpos]]

    A = sparse.coo_matrix(
        (np.concatenate(vals + [diag]),
         (np.concatenate(rows + [np.arange(n)]), np.concatenate(cols + [np.arange(n)]))),
        shape=(n, n),
    ).tocsr()
    bg = sub_a.copy()
    bg[ys, xs] = spsolve(A, rhs)
    return bg


def make_compact(full: Image.Image) -> Image.Image:
    """Erase decorative micro-details and zoom the toolbox for small-size legibility."""
    a = np.array(full).astype(np.float64)
    H, W, _ = a.shape
    yy, xx = np.mgrid[0:H, 0:W]
    R, G, B = a[:, :, 0], a[:, :, 1], a[:, :, 2]
    mx, mn = a.max(2), a.min(2)

    # Decoration mask: 4 yellow sparkles (incl. glow), plus badge disk, ribbon sweep.
    mask = np.zeros((H, W), bool)
    for (cx, cy, r) in [(515.5, 107, 65), (298.5, 200, 57), (854.5, 381.5, 65), (208, 469.5, 53)]:
        mask |= (xx - cx) ** 2 + (yy - cy) ** 2 <= r ** 2
    mask |= (xx - 860) ** 2 + (yy - 198) ** 2 <= 100 ** 2
    zone = (xx >= 815) & (yy >= 225) & (yy <= 575)
    ribbon = zone & (G > 72) & (R > 90) & (B > 170)

    # Protect content that touches the decoration masks: orange tile + right lid wing.
    tile_zone = (xx >= 560) & (xx <= 845) & (yy >= 225) & (yy <= 470)
    warm_tile = tile_zone & (R > G + 35) & (R > B + 35) & (R > 140)
    lab, _ = ndi.label(warm_tile)
    tl = lab[330, 700]
    tile = ndi.binary_dilation(lab == tl, iterations=4) if tl else np.zeros((H, W), bool)
    top_x = np.array([700, 740, 780, 800, 820, 840, 860, 880, 900, 912], float)
    top_y = np.array([605, 575, 548, 536, 524, 514, 521, 542, 564, 610], float)
    edge = np.interp(np.arange(W), top_x, top_y, left=1e9, right=1e9)
    wing = (yy >= edge[None, :]) & (xx >= 700) & (xx <= 912)
    blueish = (G > R + 25) & (B > 150)
    ribbon = ndi.binary_dilation(ribbon & ~tile & ~wing & ~blueish, iterations=16)
    mask |= ribbon
    mask &= ~(tile | wing)

    # Pure purple background pixels usable as harmonic boundary conditions.
    purple = (B > 130) & ((B - R) > 25) & ((R - G) > 8) & (R < 224) & (G < 178)
    content = (
        (G > R + 20)
        | ((R > G + 55) & (B < 150))
        | ((B - R > 80) & (G > R + 15))
        | (mn > 200)
        | ((xx >= 415) & (xx <= 620) & (yy >= 175) & (yy <= 340))
        | tile
        | wing
    )
    valid_bg = purple & ~content & ~mask

    out = a.copy()
    rois = [
        (370, 0, 660, 240),      # top sparkle
        (160, 70, 430, 335),     # upper-left sparkle
        (70, 340, 330, 600),     # mid-left sparkle
        (720, 40, 1024, 680),    # badge + ribbon right sweep
    ]
    for roi in rois:
        x0, y0, x1, y1 = roi
        bg = _harmonic_fill(a, mask, valid_bg, roi)
        sub_m = mask[y0:y1, x0:x1]
        mf = np.clip(ndi.gaussian_filter(sub_m.astype(np.float32), 2.2) * 1.1, 0, 1)[..., None]
        out[y0:y1, x0:x1] = a[y0:y1, x0:x1] * (1 - mf) + bg * mf

    clean = Image.fromarray(np.clip(out, 0, 255).astype(np.uint8))
    cx, cy = COMPACT_CENTER
    half = COMPACT_SIDE // 2
    zoom = clean.crop((cx - half, cy - half, cx + half, cy + half))
    return zoom.resize((MASTER, MASTER), Image.LANCZOS)


def compose_scaled_bg(master: Image.Image, scale: float) -> Image.Image:
    """Center the compact master at `scale` inside a seamless full-bleed gradient."""
    src = np.array(master).astype(np.float32)
    yy, xx = np.mgrid[0:MASTER, 0:MASTER].astype(np.float32)
    sx = (xx - MASTER / 2) / scale + MASTER / 2
    sy = (yy - MASTER / 2) / scale + MASTER / 2
    coords = np.stack([np.clip(sy, 0, MASTER - 1), np.clip(sx, 0, MASTER - 1)])
    out = np.stack(
        [ndi.map_coordinates(src[:, :, c], coords, order=1, mode="nearest") for c in range(3)],
        axis=2,
    )
    # Inset past the clamped edge zone, fill outside from nearest kept pixel,
    # blur the synthetic fill, and cross-fade back in.
    inside = (sx >= 0) & (sx <= MASTER - 1) & (sy >= 0) & (sy <= MASTER - 1)
    dist_in = ndi.distance_transform_edt(inside)
    known = dist_in >= 26
    idx = ndi.distance_transform_edt(~known, return_distances=False, return_indices=True)
    fill = out[tuple(idx)]
    fill_blur = np.array(
        Image.fromarray(np.clip(fill, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(34))
    ).astype(np.float32)
    mask = np.array(
        Image.fromarray((known * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(14))
    ).astype(np.float32) / 255.0
    mask = np.clip(mask, 0, 1)[..., None]
    blended = out * mask + fill_blur * (1 - mask)
    return Image.fromarray(np.clip(blended, 0, 255).astype(np.uint8))


def toolbox_mask(master: Image.Image) -> Image.Image:
    """Largest light/low-saturation component = the white open toolbox silhouette."""
    a = np.array(master).astype(np.float32)
    mx, mn = a.max(2), a.min(2)
    cand = (mx > 170) & ((mx - mn) < 60) & (a[:, :, 2] >= a[:, :, 0] - 10)
    lab, n = ndi.label(cand)
    sizes = ndi.sum(cand, lab, range(1, n + 1))
    box = lab == (int(np.argmax(sizes)) + 1)
    ys, xs = np.where(box)
    return Image.fromarray((box * 255).astype(np.uint8)).crop(
        (xs.min(), ys.min(), xs.max() + 1, ys.max() + 1)
    )


def build_monochrome(box_mask: Image.Image) -> Image.Image:
    """White silhouette of the open toolbox + star cutout on transparent, safe-zoned."""
    target_w = int(MASTER * 0.60)
    target_h = round(box_mask.height * target_w / box_mask.width)
    alpha = box_mask.resize((target_w, target_h), Image.LANCZOS).filter(ImageFilter.GaussianBlur(0.6))
    canvas_alpha = Image.new("L", (MASTER, MASTER), 0)
    canvas_alpha.paste(alpha, ((MASTER - target_w) // 2, (MASTER - target_h) // 2))
    mono = Image.new("RGBA", (MASTER, MASTER), (255, 255, 255, 0))
    mono.putalpha(canvas_alpha)
    return mono


def rounded_mask(size: int) -> Image.Image:
    ss = 4
    m = Image.new("L", (size * ss, size * ss), 0)
    ImageDraw.Draw(m).rounded_rectangle(
        (0, 0, size * ss - 1, size * ss - 1), radius=int(size * ss * ROUNDED_RADIUS), fill=255
    )
    return m.resize((size, size), Image.LANCZOS)


def build_splash(master: Image.Image) -> Image.Image:
    art = master.convert("RGBA")
    art.putalpha(rounded_mask(MASTER))
    glyph = art.resize((SPLASH_ART_SIZE, SPLASH_ART_SIZE), Image.LANCZOS)
    canvas = Image.new("RGBA", (MASTER, MASTER), (0, 0, 0, 0))
    off = (MASTER - SPLASH_ART_SIZE) // 2
    canvas.alpha_composite(glyph, (off, off))
    return canvas


def build_mini_favicon(master: Image.Image, box_mask: Image.Image, size: int = 64) -> Image.Image:
    """Bold simplified mark for 16-32px favicon display."""
    a = np.array(master)
    S = 8
    N = size
    W = N * S
    corners = [np.array(a[y, x], float) for y, x in [(10, 10), (10, -10), (-10, 10), (-10, -10)]]
    tl, tr, bl, br = corners
    yy, xx = np.mgrid[0:W, 0:W].astype(float)
    u, v = xx / (W - 1), yy / (W - 1)
    bg = (
        tl[None, None, :] * (1 - u)[..., None] * (1 - v)[..., None]
        + tr[None, None, :] * u[..., None] * (1 - v)[..., None]
        + bl[None, None, :] * (1 - u)[..., None] * v[..., None]
        + br[None, None, :] * u[..., None] * v[..., None]
    )
    im = Image.fromarray(bg.astype(np.uint8)).convert("RGBA")
    d = ImageDraw.Draw(im)
    # Bold, glyph-free tiles in the same colours/arrangement as the master.
    tiles = [
        ((7, 25, 29, 47), (40, 150, 245)),
        ((21, 10, 45, 34), (150, 70, 235)),
        ((37, 24, 59, 46), (255, 162, 30)),
        ((20, 33, 40, 53), (55, 185, 70)),
        ((36, 35, 57, 56), (45, 140, 250)),
    ]
    for (x0, y0, x1, y1), col in tiles:
        d.rounded_rectangle(
            (x0 * S, y0 * S, x1 * S, y1 * S),
            radius=5 * S,
            fill=col + (255,),
            outline=(255, 255, 255, 240),
            width=int(1.6 * S),
        )
    tw = int(58 * S)
    th = round(box_mask.height * tw / box_mask.width)
    bm = box_mask.resize((tw, th), Image.LANCZOS)
    white = Image.new("RGBA", (tw, th), (250, 246, 255, 255))
    comp = Image.new("RGBA", im.size, (0, 0, 0, 0))
    comp.paste(white, (0, 0), bm)
    im.alpha_composite(comp, ((W - tw) // 2, int(36.5 * S)))
    return im.convert("RGB").resize((N, N), Image.LANCZOS)


def save(img: Image.Image, path: Path, **kwargs):
    path.parent.mkdir(parents=True, exist_ok=True)
    img.save(path, format="PNG", optimize=True, **kwargs)
    print(f"  wrote {path.relative_to(REPO_ROOT)}  {img.size[0]}x{img.size[1]} {img.mode}")


def main():
    global REPO_ROOT
    ap = argparse.ArgumentParser()
    ap.add_argument("source", type=Path)
    ap.add_argument("--repo-root", type=Path, default=REPO_ROOT)
    args = ap.parse_args()
    REPO_ROOT = args.repo_root.resolve()

    source_full = load_source(args.source)
    compact = make_compact(source_full)
    box_mask = toolbox_mask(compact)

    adaptive = compose_scaled_bg(compact, ADAPTIVE_SCALE)
    maskable = compose_scaled_bg(compact, MASKABLE_SCALE)
    mono = build_monochrome(box_mask)
    splash = build_splash(compact)
    favicon = build_mini_favicon(compact, box_mask)

    save(compact, REPO_ROOT / "assets/icon.png")
    save(adaptive.convert("RGBA"), REPO_ROOT / "assets/android-icon-foreground.png")
    save(mono, REPO_ROOT / "assets/android-icon-monochrome.png")
    save(splash, REPO_ROOT / "assets/splash.png")
    save(favicon, REPO_ROOT / "assets/favicon.png")
    save(compact.resize((180, 180), Image.LANCZOS), REPO_ROOT / "public/apple-touch-icon.png")
    save(compact.resize((192, 192), Image.LANCZOS), REPO_ROOT / "public/icon-192.png")
    save(compact.resize((512, 512), Image.LANCZOS), REPO_ROOT / "public/icon-512.png")
    save(maskable.resize((512, 512), Image.LANCZOS), REPO_ROOT / "public/maskable-icon-512.png")
    save(compact.resize((512, 512), Image.LANCZOS), REPO_ROOT / "assets/store/playstore-icon-512.png")


if __name__ == "__main__":
    main()
