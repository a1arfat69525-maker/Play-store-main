"""Make all Android launcher icons from plogo.png.
Looks for plogo.png in the repo root first, then public/plogo.png."""
import os, sys
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RES = os.path.join(ROOT, 'android', 'app', 'src', 'main', 'res')
src = next((p for p in (os.path.join(ROOT, 'plogo.png'), os.path.join(ROOT, 'public', 'plogo.png')) if os.path.exists(p)), None)
if not src:
    sys.exit('plogo.png not found (put it in the public/ folder)')

im = Image.open(src).convert('RGBA')
w, h = im.size
side = max(w, h)
sq = Image.new('RGBA', (side, side), (0, 0, 0, 0))
sq.paste(im, ((side - w) // 2, (side - h) // 2))
im = sq

px = im.getpixel((0, 0))
bg = (px[0], px[1], px[2]) if px[3] > 200 else (255, 255, 255)

LEGACY = {'mdpi': 48, 'hdpi': 72, 'xhdpi': 96, 'xxhdpi': 144, 'xxxhdpi': 192}
ADAPT = {'mdpi': 108, 'hdpi': 162, 'xhdpi': 216, 'xxhdpi': 324, 'xxxhdpi': 432}

for d, s in LEGACY.items():
    out = os.path.join(RES, 'mipmap-' + d)
    os.makedirs(out, exist_ok=True)
    full = Image.new('RGBA', (s, s), bg + (255,))
    full.alpha_composite(im.resize((s, s), Image.LANCZOS))
    full.save(os.path.join(out, 'ic_launcher.png'))
    mask = Image.new('L', (s * 4, s * 4), 0)
    ImageDraw.Draw(mask).ellipse((0, 0, s * 4 - 1, s * 4 - 1), fill=255)
    mask = mask.resize((s, s), Image.LANCZOS)
    rnd = Image.new('RGBA', (s, s), (0, 0, 0, 0))
    rnd.paste(full, (0, 0), mask)
    rnd.save(os.path.join(out, 'ic_launcher_round.png'))
    a = ADAPT[d]
    inner = int(a * 72 / 108)
    fg = Image.new('RGBA', (a, a), (0, 0, 0, 0))
    fg.alpha_composite(im.resize((inner, inner), Image.LANCZOS), ((a - inner) // 2, (a - inner) // 2))
    fg.save(os.path.join(out, 'ic_launcher_foreground.png'))

os.makedirs(os.path.join(RES, 'values'), exist_ok=True)
with open(os.path.join(RES, 'values', 'ic_launcher_background.xml'), 'w') as f:
    f.write('<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#%02X%02X%02X</color>\n</resources>\n' % bg)
print('icons made from', src, 'background', bg)
