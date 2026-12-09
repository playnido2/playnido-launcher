# Dibuja el icono de Playnido (assets/icon.png 512 px, assets/icon.ico 16-256 px): un huevo con el botón de jugar, en su nido,
# sobre el degradado azul de la app. Se dibuja a 2048 px y se reduce (bordes suaves a cualquier tamaño).
# Uso: python scripts/make-app-icon.py   (necesita Pillow)
import math, os
from PIL import Image, ImageDraw, ImageFilter, ImageChops

S = 2048
root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets')
os.makedirs(root, exist_ok=True)

def lerp(a, b, t): return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(len(a)))

def squircle_mask(size, margin, radius):
    m = Image.new('L', (size, size), 0)
    ImageDraw.Draw(m).rounded_rectangle([margin, margin, size - margin, size - margin], radius=radius, fill=255)
    return m

def icon(size=S):
    k = size / 1024
    # fondo: degradado diagonal (azul noche → azul Playnido) con una luz arriba
    bg = Image.new('RGBA', (size, size))
    c0, c1 = (12, 20, 58), (58, 104, 240)
    px = bg.load()
    for y in range(size):
        for x in range(0, size):
            t = min(1, max(0, (x * 0.45 + y * 0.85) / (size * 1.3)))
            px[x, y] = lerp(c0, c1, t) + (255,)
    glow = Image.new('L', (size, size), 0)
    ImageDraw.Draw(glow).ellipse([int(180 * k), int(-260 * k), int(1100 * k), int(560 * k)], fill=70)
    glow = glow.filter(ImageFilter.GaussianBlur(160 * k))
    bg = Image.composite(Image.new('RGBA', (size, size), (160, 195, 255, 255)), bg, glow)
    mask = squircle_mask(size, int(36 * k), int(230 * k))
    out = Image.new('RGBA', (size, size), (0, 0, 0, 0)); out.paste(bg, (0, 0), mask)
    d = ImageDraw.Draw(out)

    # sombra del huevo
    sh = Image.new('L', (size, size), 0)
    ImageDraw.Draw(sh).ellipse([int(330 * k), int(250 * k), int(700 * k), int(760 * k)], fill=120)
    sh = sh.filter(ImageFilter.GaussianBlur(40 * k))
    out = Image.composite(Image.new('RGBA', (size, size), (4, 8, 30, 255)), out, ImageChops.multiply(sh, mask))
    d = ImageDraw.Draw(out)

    # el huevo: más estrecho arriba
    cx, top, bot, w = 512 * k, 150 * k, 735 * k, 400 * k
    pts = []
    for i in range(360):
        a = math.radians(i)
        yy = math.cos(a)                      # 1 arriba, -1 abajo
        r = 0.5 * w * (1 - 0.13 * yy)          # (arriba más estrecho)
        x = cx + r * math.sin(a)
        y = (top + bot) / 2 - yy * (bot - top) / 2
        pts.append((x, y))
    d.polygon(pts, fill=(250, 252, 255, 255))
    # brillo del huevo
    hl = Image.new('L', (size, size), 0)
    ImageDraw.Draw(hl).ellipse([int(395 * k), int(215 * k), int(470 * k), int(330 * k)], fill=255)
    hl = hl.filter(ImageFilter.GaussianBlur(14 * k))
    # el botón de jugar dentro (esquinas redondeadas)
    tri = [(452 * k, 345 * k), (452 * k, 575 * k), (640 * k, 460 * k)]
    tl = Image.new('L', (size, size), 0)
    ImageDraw.Draw(tl).polygon(tri, fill=255)
    tl = tl.filter(ImageFilter.GaussianBlur(10 * k)).point(lambda v: 255 if v > 128 else 0).filter(ImageFilter.GaussianBlur(2 * k))
    out = Image.composite(Image.new('RGBA', (size, size), (46, 92, 230, 255)), out, tl)

    # el nido: un cuenco delante de la parte de abajo del huevo, con ramitas
    nest = Image.new('L', (size, size), 0)
    nd = ImageDraw.Draw(nest)
    nd.ellipse([int(200 * k), int(470 * k), int(824 * k), int(880 * k)], fill=255)          # cuenco
    nd.ellipse([int(210 * k), int(380 * k), int(814 * k), int(640 * k)], fill=0)            # (hueco de arriba)
    nd.rectangle([0, 0, size, int(560 * k)], fill=0)
    nest = nest.filter(ImageFilter.GaussianBlur(3 * k))
    nc = Image.new('RGBA', (size, size))
    ncd = ImageDraw.Draw(nc)
    for y in range(int(540 * k), int(900 * k)):
        t = (y - 540 * k) / (360 * k)
        ncd.line([(0, y), (size, y)], fill=lerp((255, 196, 92), (214, 120, 40), t) + (255,))
    # ramitas: arcos más oscuros
    for i, (y0, sw) in enumerate([(600, 15), (660, 15), (720, 14), (775, 12)]):
        ncd.arc([int(150 * k), int((y0 - 260) * k), int(874 * k), int((y0 + 40) * k)], 25, 155, fill=(170, 86, 22, 255), width=int(sw * k))
    out = Image.composite(nc, out, nest)
    # borde de arriba del nido, un poco más claro
    rim = Image.new('L', (size, size), 0)
    ImageDraw.Draw(rim).arc([int(204 * k), int(470 * k), int(820 * k), int(650 * k)], 0, 180, fill=255, width=int(26 * k))
    rim = ImageChops.multiply(rim.filter(ImageFilter.GaussianBlur(2 * k)), nest)
    out = Image.composite(Image.new('RGBA', (size, size), (255, 216, 130, 255)), out, rim)
    return out

big = icon()
for n in (512, 256):
    big.resize((n, n), Image.LANCZOS).save(os.path.join(root, f'icon{"" if n == 512 else "-256"}.png'))
sizes = [256, 128, 64, 48, 40, 32, 24, 20, 16]
imgs = [big.resize((n, n), Image.LANCZOS) for n in sizes]
# (a 16-24 px, un poco más de contraste: se afina lo reducido)
imgs = [im.filter(ImageFilter.UnsharpMask(radius=0.6, percent=60, threshold=0)) if im.width <= 24 else im for im in imgs]
imgs[0].save(os.path.join(root, 'icon.ico'), format='ICO', sizes=[(n, n) for n in sizes], append_images=imgs[1:])
print('icon.png, icon-256.png, icon.ico listos en', os.path.normpath(root))
