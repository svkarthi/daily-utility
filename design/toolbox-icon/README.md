# Toolbox app icon

> Archived five-tile design. The [current app icon](../../assets/icon.png) uses the four-tile artwork. Generate these historical assets in a temporary output directory.

Brand icon built from the "Daily Utilities Toolbox" illustration (`source.png`,
the deep-violet render, originally `img2.png`).

## Regenerate every asset

```bash
python3 -m venv .venv && .venv/bin/pip install pillow numpy scipy
archive_output="$(mktemp -d)"
.venv/bin/python design/toolbox-icon/build_assets.py design/toolbox-icon/source.png --repo-root "$archive_output"
```

Outputs:

| File | Purpose |
| --- | --- |
| `assets/icon.png` | iOS / Expo universal icon (1024, opaque RGB, compact master) |
| `assets/android-icon-foreground.png` | Android adaptive foreground, full-bleed, subject scaled to 64% inside the safe circle |
| `assets/android-icon-monochrome.png` | Themed-icon silhouette: open toolbox + star cutout |
| `assets/splash.png` | Expo splash mark (rounded badge) on transparent canvas |
| `assets/favicon.png` | Simplified 64px favicon mark for 16–32px tabs |
| `public/apple-touch-icon.png`, `public/icon-192.png`, `public/icon-512.png` | Web / PWA icons (compact master) |
| `public/maskable-icon-512.png` | PWA maskable icon, compact master at 88% inside the 80% safe circle |
| `assets/store/playstore-icon-512.png` | Play Store listing icon |

See `preview-small-sizes.png` for the before/after comparison at 24–160 px.

## Small-size optimisation (compact master)

At 32–64 px the original render's yellow sparkles, plus badge, and ribbon turn
into visual noise. The script builds a **compact master** used by every icon slot:

- Removes the 4 sparkles, the plus badge and the right-side ribbon using a
  harmonic (Laplace) background fill, so the purple gradient continues seamlessly
  and the orange tile / right lid wing are untouched.
- Crops 890×890 around the toolbox + tiles and rescales to 1024 (~15% zoom), so
  the box, star, and tile glyphs are larger at launcher sizes.
- Android adaptive foreground scales the compact master to 64% (was 60% of the
  wider original spread) and the PWA maskable icon to 88%, keeping all content
  inside the respective safe circles.
- The favicon is a purpose-built bold mark (simplified colour tiles + toolbox
  silhouette) rather than a 16px downscale of the detailed illustration.

## Swapping to the brighter render (`img1.png`)

The lighter violet variant can be used instead with no script changes:

```bash
archive_output="$(mktemp -d)"
.venv/bin/python design/toolbox-icon/build_assets.py /path/to/img1.png --repo-root "$archive_output"
```

## What the source step handles

The source has white corners outside a baked rounded square. The script
flood-fills that white, edge-extends/blends the purple background to full
bleed, and normalizes the artwork to 1024×1024 before deriving the compact
master.
