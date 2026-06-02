"""Generate the extension icons (16, 48, 128).

Design: a rounded square with the brand cyan->indigo diagonal gradient (same as
the popup header). A small red folded "PDF" page sits top-left and a large white
".md" wordmark fills the icon — reading as "PDF converted to a .md file".
Rendered at 8x then downsampled with LANCZOS for crisp, anti-aliased edges.

Run:  python3 make_icons.py
"""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont, ImageFilter

OUT = Path(__file__).parent

CYAN = (14, 165, 233)      # #0ea5e9 — brand start
INDIGO = (99, 102, 241)    # #6366f1 — brand end
WHITE = (255, 255, 255)
RED = (239, 68, 68)        # #ef4444 — the PDF page
RED_FOLD = (252, 165, 165)  # #fca5a5 — folded corner
SS = 8                     # supersample factor


def _lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))


def _font(px):
    """Bold system font (Helvetica bold is index 1 in the .ttc)."""
    for path, idx in (("/System/Library/Fonts/Helvetica.ttc", 1),
                      ("/System/Library/Fonts/Supplemental/Arial Bold.ttf", 0)):
        try:
            return ImageFont.truetype(path, int(px), index=idx)
        except Exception:
            continue
    return ImageFont.load_default()


def _ctext(draw, cx, cy, text, font, fill):
    b = draw.textbbox((0, 0), text, font=font)
    draw.text((cx - (b[2] - b[0]) / 2 - b[0], cy - (b[3] - b[1]) / 2 - b[1]), text, font=font, fill=fill)


def make_icon(size: int):
    R = size * SS
    img = Image.new("RGBA", (R, R), (0, 0, 0, 0))

    # Diagonal cyan->indigo gradient clipped to a rounded square.
    grad = Image.new("RGB", (R, R))
    gpx = grad.load()
    for y in range(R):
        for x in range(R):
            gpx[x, y] = _lerp(CYAN, INDIGO, (x + y) / (2 * (R - 1)))
    mask = Image.new("L", (R, R), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, R - 1, R - 1), radius=int(R * 0.22), fill=255)
    img.paste(grad, (0, 0), mask)

    def P(nx, ny):
        return (nx * R, ny * R)

    # Small red PDF page (top-left) with a folded corner + soft shadow.
    f = 0.07
    l, r, t, b = 0.15, 0.42, 0.16, 0.47
    page = [P(l, t), P(r - f, t), P(r, t + f), P(r, b), P(l, b)]
    sh = Image.new("RGBA", (R, R), (0, 0, 0, 0))
    ImageDraw.Draw(sh).polygon([(px + R * 0.012, py + R * 0.018) for px, py in page], fill=(15, 23, 42, 80))
    img.alpha_composite(sh.filter(ImageFilter.GaussianBlur(R * 0.012)))
    d = ImageDraw.Draw(img)
    d.polygon(page, fill=RED)
    d.polygon([P(r - f, t), P(r, t + f), P(r - f, t + f)], fill=RED_FOLD)
    _ctext(d, 0.275 * R, 0.335 * R, "PDF", _font(R * 0.058), WHITE)

    # Large ".md" wordmark.
    _ctext(d, 0.55 * R, 0.64 * R, ".md", _font(R * 0.30), WHITE)

    img.resize((size, size), Image.LANCZOS).save(OUT / f"icon{size}.png")


if __name__ == "__main__":
    for s in (16, 48, 128):
        make_icon(s)
    print("Wrote icon16.png, icon48.png, icon128.png")
