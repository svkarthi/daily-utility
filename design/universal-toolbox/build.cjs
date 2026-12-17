// Run with node design/universal-toolbox/build.cjs after npm ci.
const fs = require('node:fs');
const path = require('node:path');
const Jimp = require('jimp-compact');
const { PNG } = require('pngjs');

const root = path.resolve(__dirname, '../..');
function save(file, image, alpha = false) {
  const bytes = PNG.sync.write(image.bitmap, { colorType: alpha ? 6 : 2 });
  fs.writeFileSync(path.join(root, file), bytes);
}

// Extend only the purple edge pixels into the masked area.
function padded(source, size, scale) {
  const width = Math.round(size * scale);
  const inset = Math.floor((size - width) / 2);
  const art = source.clone().resize(width, width);
  const clamp = n => Math.max(0, Math.min(width - 1, n - inset));
  return new Jimp(size, size).scan(0, 0, size, size, function(x, y) {
    this.setPixelColor(art.getPixelColor(clamp(x), clamp(y)), x, y);
  });
}

function splash(source) {
  const badge = source.clone().resize(640, 640);
  badge.scan(0, 0, 640, 640, function(x, y, index) {
    const radius = Math.hypot(Math.max(0, Math.abs(x - 319.5) - 176),
                              Math.max(0, Math.abs(y - 319.5) - 176));
    this.bitmap.data[index + 3] = 255 * Math.max(0, Math.min(1, 144.5 - radius));
  });
  return new Jimp(1024, 1024, 0).composite(badge, 192, 192);
}

// A single tint needs clear gaps between the three tiles and the box.
// Trace the light box from the master, keeping the purple star transparent.
function themed(source) {
  const art = source.clone().resize(1024, 1024);
  const shape = new Jimp(1024, 1024, 0);
  shape.scan(0, 0, 1024, 1024, function(x, y) {
    const dx = Math.abs(x - 512);
    const boxRegion = y > 430 || (y > 375 && dx > 350);
    const { r, g, b } = Jimp.intToRGBA(art.getPixelColor(x, y));
    const box = boxRegion && Math.min(r, g, b) > 135 && b >= g - 10;
    const center = Math.hypot(Math.max(0, dx - 68), Math.max(0, 188 - y)) <= 50;
    const side = Math.hypot(Math.max(0, Math.abs(dx + (y - 300) * 0.25 - 282) - 52),
                            Math.max(0, 268 - y - (dx - 282) * 0.25)) <= 48;
    const tiles = y < 432 - Math.max(0, dx - 240) * 0.8 && (center || side);
    if (box || tiles) this.setPixelColor(0xffffffff, x, y);
  });
  return new Jimp(1024, 1024, 0).composite(shape.resize(628, 628), 198, 198);
}

async function build() {
  const source = await Jimp.read(path.join(__dirname, 'concept.png'));
  if (source.bitmap.width !== 1254 || source.bitmap.height !== 1254) {
    throw new Error('Expected the approved 1254px square toolbox master');
  }
  for (const [file, size] of Object.entries({
    'assets/icon.png': 1024,
    'assets/favicon.png': 64,
    'assets/store/playstore-icon-512.png': 512,
    'public/apple-touch-icon.png': 180,
    'public/icon-192.png': 192,
    'public/icon-512.png': 512,
  })) save(file, source.clone().resize(size, size));

  // The artwork occupies 90% of the square. Allow for circular masks.
  save('assets/android-icon-foreground.png', padded(source, 1024, 0.64), true);
  save('assets/android-icon-monochrome.png', themed(source), true);
  save('assets/splash.png', splash(source), true);
  save('public/maskable-icon-512.png', padded(source, 512, 0.84));
}

build().catch(error => { console.error(error); process.exitCode = 1; });
