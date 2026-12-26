import numpy as np
from PIL import Image

src = Image.open("brand/logo-original.png").convert("RGB")
a = np.asarray(src).astype(np.float64)

def white_to_alpha(rgb):
    """Colour-to-alpha: removes a white background but keeps anti-aliased edges smooth and colours true."""
    d = 255.0 - rgb                                   # distance from white per channel
    FLOOR = 10.0                                     # the source's "white" is not exactly 255; ignore anything within 10 levels of white
    alpha = np.clip((d.max(axis=2) - FLOOR) / (255.0 - FLOOR), 0, 1)
    safe = np.where(alpha[..., None] > 0.003, alpha[..., None], 1.0)
    out = 255.0 - d / safe                           # un-premultiply against white
    out = np.where(alpha[..., None] > 0.003, out, 0)
    rgba = np.dstack([np.clip(out, 0, 255), alpha * 255.0]).astype(np.uint8)
    return Image.fromarray(rgba, "RGBA")

full = white_to_alpha(a)
bbox = full.getchannel("A").point(lambda v: 255 if v > 8 else 0).getbbox()
print("ink bounding box:", bbox)
full = full.crop(bbox)

# the symbol only (magnifier + scales + book): everything above the wordmark
w, h = full.size
# find the gap between the symbol and the wordmark: first fully empty row band below 55% of the height
alpha = np.asarray(full.getchannel("A"))
rows = (alpha > 8).sum(axis=1)
start = int(h * 0.55); gap = None
for y in range(start, h):
    if rows[y] == 0: gap = y; break
print("gap row:", gap, "of", h)
mark = full.crop((0, 0, w, gap)) if gap else full.crop((0, 0, w, int(h * 0.7)))
mark = mark.crop(mark.getchannel("A").point(lambda v: 255 if v > 8 else 0).getbbox())
print("mark size:", mark.size)

import os
os.makedirs("public", exist_ok=True)

def fit_height(im, height):
    return im.resize((round(im.width * height / im.height), height), Image.LANCZOS)

fit_height(full, 420).save("public/logo.png", optimize=True)           # full logo with wordmark, for large placements
fit_height(mark, 160).save("public/logo-mark.png", optimize=True)      # symbol, for the header (shown ~40px tall; 160 keeps it sharp on high-density screens)

def square(im, size, pad=0.08, bg=None):
    canvas = Image.new("RGBA", (size, size), bg or (0, 0, 0, 0))
    inner = int(size * (1 - 2 * pad)); r = min(inner / im.width, inner / im.height)
    m = im.resize((max(1, round(im.width * r)), max(1, round(im.height * r))), Image.LANCZOS)
    canvas.alpha_composite(m, ((size - m.width) // 2, (size - m.height) // 2))
    return canvas

square(mark, 64).save("public/favicon-64.png", optimize=True)
square(mark, 180, pad=0.1, bg=(255, 255, 255, 255)).convert("RGB").save("public/apple-touch-icon.png", optimize=True)
square(mark, 512, pad=0.1, bg=(255, 255, 255, 255)).convert("RGB").save("public/icon-512.png", optimize=True)

# social-share card 1200x630: full logo centred on white
card = Image.new("RGB", (1200, 630), (255, 255, 255))
lg = fit_height(full, 470).convert("RGBA"); card.paste(lg, ((1200 - lg.width) // 2, (630 - lg.height) // 2), lg)
card.save("public/og-image.png", optimize=True)

for f in sorted(x for x in os.listdir("public") if x.endswith(".png")):
    print(f"{f:24} {os.path.getsize('public/' + f):>8} bytes  {Image.open('public/' + f).size}")
