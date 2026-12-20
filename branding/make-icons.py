"""
GymPilot icon set ("pilot wings"): one drawing, every size the website and mobile app need.

    python branding/make-icons.py        (from the repository root; needs Pillow)

Writes:
  branding/gympilot-app-icon-1024.png (+ .jpg)  Meta app icon, app stores
  src/app/favicon.ico, icon.png, apple-icon.png Next.js browser and home-screen icons
  public/brand/gympilot-icon-256.png            logo tile used on the login/signup pages
  mobile/assets/images/*                        app icon, Android adaptive layers, splash, web favicon
"""
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
K = 4  # supersampling factor
ORANGE, NAVY, NAVY2, WHITE = "#f97316", "#0b1220", "#1f2a40", "#ffffff"
WING_COLOURS = [WHITE, "#e2e8f0", "#cbd5e1", "#94a3b8"]


def gradient(size: int) -> Image.Image:
    g = Image.linear_gradient("L").resize((size * 2, size * 2)).rotate(-45, resample=Image.BICUBIC)
    g = g.crop((size // 2, size // 2, size // 2 + size, size // 2 + size))
    return Image.composite(Image.new("RGBA", (size, size), NAVY), Image.new("RGBA", (size, size), NAVY2), g)


def emblem(size: int, zoom: float, background: bool, mono: bool = False) -> Image.Image:
    """The wings-and-dumbbell emblem drawn on a 1024 grid, scaled by `zoom` around the centre."""
    S = size * K
    unit = S / 1024
    im = gradient(S) if background else Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)

    def t(x: float, y: float) -> tuple[float, float]:
        return ((512 + (x - 512) * zoom) * unit, (512 + (y - 512) * zoom) * unit)

    def rrect(box, r, fill):
        (a, b), (c, e) = t(box[0], box[1]), t(box[2], box[3])
        d.rounded_rectangle([a, b, c, e], radius=r * zoom * unit, fill=fill)

    cy = 512
    for side in (-1, 1):
        for i, (length, yo, h) in enumerate([(470, -105, 44), (420, -15, 40), (350, 70, 36), (270, 145, 32)]):
            xi, xo = 512 + side * 150, 512 + side * length
            pts = [(xi, cy + yo - h), (xo, cy + yo - h - 50), (xo - side * 45, cy + yo + h - 30), (xi, cy + yo + h)]
            d.polygon([t(*p) for p in pts], fill=WHITE if mono else WING_COLOURS[i])
    if mono:
        d.ellipse([*t(512 - 165, cy - 165), *t(512 + 165, cy + 165)], fill=WHITE)
        bar = (0, 0, 0, 0)
    else:
        d.ellipse([*t(512 - 185, cy - 185), *t(512 + 185, cy + 185)], fill=NAVY)
        d.ellipse([*t(512 - 165, cy - 165), *t(512 + 165, cy + 165)], fill=ORANGE)
        bar = WHITE
    rrect([512 - 105, cy - 16, 512 + 105, cy + 16], 16, bar)
    for off, w, h in [(100, 40, 86), (140, 30, 56)]:
        for s in (-1, 1):
            x = 512 + s * off
            rrect([x - w / 2, cy - h, x + w / 2, cy + h], min(w / 2, 22), bar)
    return im.resize((size, size), Image.LANCZOS)


def save(im: Image.Image, rel: str, rgb: bool = False) -> None:
    path = ROOT / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    (im.convert("RGB") if rgb else im).save(path, optimize=True)
    print("wrote", rel)


icon = emblem(1024, 0.80, background=True)
save(icon, "branding/gympilot-app-icon-1024.png", rgb=True)
icon.convert("RGB").save(ROOT / "branding/gympilot-app-icon-1024.jpg", quality=95)

# Website. Small sizes zoom in a little so the emblem stays legible.
save(emblem(512, 0.86, background=True), "src/app/icon.png", rgb=True)
save(emblem(180, 0.86, background=True), "src/app/apple-icon.png", rgb=True)
emblem(256, 0.92, background=True).convert("RGBA").save(ROOT / "src/app/favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)])
print("wrote src/app/favicon.ico")
save(emblem(256, 0.80, background=True), "public/brand/gympilot-icon-256.png", rgb=True)

# Mobile app. Android adaptive icons crop to the middle ~66%, so the foreground emblem is smaller.
save(icon, "mobile/assets/images/icon.png", rgb=True)
save(emblem(512, 0.62, background=False), "mobile/assets/images/android-icon-foreground.png")
save(gradient(512), "mobile/assets/images/android-icon-background.png", rgb=True)
save(emblem(432, 0.62, background=False, mono=True), "mobile/assets/images/android-icon-monochrome.png")
save(emblem(400, 1.0, background=False), "mobile/assets/images/splash-icon.png")
save(emblem(48, 0.92, background=True), "mobile/assets/images/favicon.png", rgb=True)
