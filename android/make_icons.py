# Draws the launcher icon (white "م" on the app's red, with a saffron/green
# stripe) into res/mipmap-*/ic_launcher.png. Run: python3 make_icons.py
import os
from PIL import Image, ImageDraw, ImageFont

FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
SIZES = {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}
here = os.path.dirname(os.path.abspath(__file__))

def icon(n):
    s = 4  # draw large, then downscale for smooth edges
    N = n * s
    img = Image.new("RGBA", (N, N), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    r = int(N * 0.22)
    d.rounded_rectangle([0, 0, N - 1, N - 1], radius=r, fill=(212, 66, 42, 255))
    band = int(N * 0.07)
    d.rectangle([int(N * 0.18), N - int(N * 0.2), int(N * 0.5), N - int(N * 0.2) + band], fill=(244, 166, 34, 255))
    d.rectangle([int(N * 0.5), N - int(N * 0.2), int(N * 0.82), N - int(N * 0.2) + band], fill=(14, 138, 95, 255))
    f = ImageFont.truetype(FONT, int(N * 0.62))
    box = d.textbbox((0, 0), "م", font=f)
    w, h = box[2] - box[0], box[3] - box[1]
    d.text(((N - w) / 2 - box[0], (N * 0.86 - h) / 2 - box[1]), "م", font=f, fill=(255, 255, 255, 255))
    return img.resize((n, n), Image.LANCZOS)

for name, n in SIZES.items():
    out = os.path.join(here, "res", "mipmap-" + name)
    os.makedirs(out, exist_ok=True)
    icon(n).save(os.path.join(out, "ic_launcher.png"))
print("icons ready")
