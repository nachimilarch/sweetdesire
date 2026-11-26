"""Rebuilds the product imagery: colour grade, background removal and a consistent
studio backdrop, from the owner's originals in the parent folder.
Usage: python3 tools/studio_images.py <folder with extracted catalogue images>"""
import os, sys
from PIL import Image, ImageChops, ImageDraw, ImageEnhance, ImageFilter, ImageOps

SRC = '/Volumes/MILARCHTECH/SweetDesire/'
OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'images')
PDF = sys.argv[1]
SIZE = 1200
W = SRC + 'WhatsApp Image 2026-10-29 at 10.%s.jpeg'
CARD = {k: W % v for k, v in dict(thekua='45.23', flax='45.24', besan='45.24 (1)', sesame='45.24 (2)', shakar='45.24 (3)', gud='45.25',
        plant='45.25 (1)', namak='45.25 (2)', chat='45.25 (3)', gond='45.26', nutri='45.26 (1)', saunth='45.26 (2)', papdi='45.26 (3)').items()}


def grade(im, warm=1.03, sat=1.12, con=1.06, bri=1.02, sharp=1.25):
    im = im.convert('RGB')
    r, g, b = im.split()
    r = r.point(lambda v: min(255, v * warm))
    b = b.point(lambda v: v / warm)
    im = Image.merge('RGB', (r, g, b))
    im = ImageEnhance.Color(im).enhance(sat)
    im = ImageEnhance.Contrast(im).enhance(con)
    im = ImageEnhance.Brightness(im).enhance(bri)
    return ImageEnhance.Sharpness(im).enhance(sharp)


def backdrop():
    bg = Image.new('RGB', (SIZE, SIZE), '#ecdcbc')
    glow = Image.new('L', (SIZE, SIZE), 0)
    ImageDraw.Draw(glow).ellipse((-150, -220, SIZE + 150, SIZE + 60), fill=255)
    glow = glow.filter(ImageFilter.GaussianBlur(190))
    return Image.composite(Image.new('RGB', (SIZE, SIZE), '#fffaf0'), bg, glow)


def flood_cut(im, thresh=26):
    """Removes the white background connected to the image edge."""
    im = im.convert('RGB')
    small = im.copy()
    sentinel = (255, 0, 255)
    w, h = small.size
    seeds = [(x, y) for x in range(0, w, 12) for y in (0, h - 1)] + [(x, y) for y in range(0, h, 12) for x in (0, w - 1)]
    for s in seeds:
        p = small.getpixel(s)
        if min(p) > 225:
            ImageDraw.floodfill(small, s, sentinel, thresh=thresh)
    r, g, b = small.split()
    mask = ImageChops.multiply(ImageChops.multiply(r.point(lambda v: 255 if v == 255 else 0), g.point(lambda v: 255 if v == 0 else 0)), b.point(lambda v: 255 if v == 255 else 0))
    mask = ImageOps.invert(mask).filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(.8))
    out = im.convert('RGBA')
    out.putalpha(mask)
    return out


def white_cut(im, lo=232, hi=250):
    """White to alpha, including gaps between loose pieces."""
    im = im.convert('RGB')
    r, g, b = im.split()
    m = ImageChops.darker(ImageChops.darker(r, g), b)
    mask = m.point(lambda v: 255 if v <= lo else (0 if v >= hi else int(255 * (hi - v) / (hi - lo)))).filter(ImageFilter.GaussianBlur(.6))
    out = im.convert('RGBA')
    out.putalpha(mask)
    return out


def trim(im):
    box = im.getchannel('A').point(lambda v: 255 if v > 40 else 0).getbbox()
    return im.crop(box)


def circle_cut(path, cx, cy, r):
    im = Image.open(path).convert('RGB')
    w, h = im.size
    R = r * w
    x, y = cx * w, cy * h
    im = im.crop((int(x - R), int(y - R), int(x + R), int(y + R))).resize((1000, 1000), Image.LANCZOS)
    mask = Image.new('L', (3000, 3000), 0)
    ImageDraw.Draw(mask).ellipse((6, 6, 2994, 2994), fill=255)
    mask = mask.resize((1000, 1000), Image.LANCZOS)
    im = grade(im).convert('RGBA')
    im.putalpha(mask)
    ring = Image.new('RGBA', (3000, 3000), (0, 0, 0, 0))
    ImageDraw.Draw(ring).ellipse((6, 6, 2994, 2994), outline=(252, 236, 0, 255), width=24)
    im.alpha_composite(ring.resize((1000, 1000), Image.LANCZOS))
    return im


def place(bg, cut, height=None, width=None, center=(.5, .5), shadow=.32):
    c = cut
    s = (height / c.height) if height else (width / c.width)
    c = c.resize((max(1, int(c.width * s)), max(1, int(c.height * s))), Image.LANCZOS)
    x, y = int(center[0] * SIZE - c.width / 2), int(center[1] * SIZE - c.height / 2)
    a = c.getchannel('A')
    sh = Image.new('L', bg.size, 0)
    sh.paste(a.point(lambda v: int(v * shadow)), (x + 8, y + 26))
    sh = sh.filter(ImageFilter.GaussianBlur(26))
    bg.paste(Image.new('RGB', bg.size, '#4a1a10'), (0, 0), sh)
    bg.paste(c, (x, y), c)
    return bg


def save(im, name):
    im.convert('RGB').save(os.path.join(OUT, 'products', name + '.jpg'), quality=86, optimize=True, progressive=True)


def export_cut(im, name, width=900):
    c = im.copy()
    c.thumbnail((width, width), Image.LANCZOS)
    c.save(os.path.join(OUT, 'cut', name + '.webp'), quality=88, method=6)


def card(key, box):
    return Image.open(CARD[key]).convert('RGB').crop(box)


os.makedirs(os.path.join(OUT, 'cut'), exist_ok=True)

# Plated dishes: a perfect circle on the studio backdrop
circles = {
    'mini-kachori': (SRC + 'IMG_2796.jpg', .5, .48, .49),
    'mathri': (SRC + 'IMG_2798 2.jpg', .5, .5, .49),
    'aata-namakpare': (SRC + 'IMG_2797 2.jpg', .5, .52, .49),
    'dry-fruit-laddu': (SRC + 'D3EBFDD1-D1F1-4390-BBEB-6BDF7CBB7570 2.PNG', .5, .5, .5),
    'flaxseed-laddu': (W % '45.27', .234, .521, .234),
    'besan-laddu': (CARD['besan'], .246, .706, .156),
    'nariyal-laddu': (SRC + 'IMG_0228.jpg', .39, .51, .36),
}
for slug, (p, cx, cy, r) in circles.items():
    c = circle_cut(p, cx, cy, r)
    save(place(backdrop(), c, height=980), slug)
    export_cut(c, slug)

# Pack with loose pieces in front
Y = 655
packs = {
    'flaxseed-pops': ('flax', (0, 0, 622, Y), (0, 665, 622, 988), 'dark'),
    'sesame-pops': ('sesame', (0, 0, 622, Y), (0, 665, 622, 988), 'dark'),
    'namakpare': ('namak', (0, 0, 590, Y), (0, 665, 590, 988), 'dark'),
    'chatpata-namakpare': ('chat', (0, 0, 590, Y), (0, 665, 590, 988), 'dark'),
    'shakarpare': ('shakar', (0, 0, 585, 610), (0, 615, 585, 988), 'pale'),
}
for slug, (key, pbox, fbox, kind) in packs.items():
    hires = {'flaxseed-pops': 'IMG_2946.jpg', 'sesame-pops': 'IMG_2944.jpg'}.get(slug)
    pack = trim(flood_cut(Image.open(SRC + hires) if hires else card(key, pbox)))
    food = card(key, fbox)
    food = trim(white_cut(food) if kind == 'dark' else flood_cut(food, 14))
    food = Image.merge('RGBA', (*grade(food.convert('RGB'), sharp=1.3).split(), food.getchannel('A')))
    pack = Image.merge('RGBA', (*grade(pack.convert('RGB')).split(), pack.getchannel('A')))
    im = place(backdrop(), pack, height=960, center=(.5, .44), shadow=.3)
    im = place(im, food, width=880, center=(.5, .84), shadow=.34)
    save(im, slug)
    save(place(backdrop(), pack, height=1040), slug + '-2')
    export_cut(pack, slug + '-pack')
    export_cut(food, slug + '-food')

# Single cut-outs
singles = {
    'gudpare': (trim(flood_cut(card('gud', (0, 622, 585, 965)), 14)), dict(width=960)),
    'saunth-laddu': (trim(white_cut(card('saunth', (20, 545, 560, 988)))), dict(width=820)),
    'plant-protein': (trim(flood_cut(card('plant', (0, 0, 625, 680)))), dict(height=1030)),
    'thekua': (trim(flood_cut(Image.alpha_composite(Image.new('RGBA', Image.open(SRC + '776741DA-C4F3-466C-B620-C3982EDBAB6B 12.PNG').size, 'white'), Image.open(SRC + '776741DA-C4F3-466C-B620-C3982EDBAB6B 12.PNG').convert('RGBA')))), dict(width=1060)),
}
for slug, (c, kw) in singles.items():
    c = Image.merge('RGBA', (*grade(c.convert('RGB')).split(), c.getchannel('A')))
    save(place(backdrop(), c, **kw), slug)
    export_cut(c, slug)

# Gond Badam: box with laddus in front
box = trim(flood_cut(Image.open(SRC + 'IMG_2936.PNG'), 12))
food = trim(white_cut(card('gond', (20, 560, 590, 988)), 238, 252))
box = Image.merge('RGBA', (*grade(box.convert('RGB')).split(), box.getchannel('A')))
food = Image.merge('RGBA', (*grade(food.convert('RGB')).split(), food.getchannel('A')))
im = place(backdrop(), box, width=800, center=(.5, .32))
save(place(im, food, width=740, center=(.5, .7)), 'gond-badam-laddu')
export_cut(box, 'gond-badam-box')

# Nutri Crunch: jar with biscuits in front
food = trim(white_cut(card('nutri', (0, 640, 600, 988))))
food = Image.merge('RGBA', (*grade(food.convert('RGB')).split(), food.getchannel('A')))
jar = Image.open(SRC + '7efe5aff-50cb-4228-b803-ca55be87c01e.jpg').convert('RGB')
export_cut(food, 'nutri-crunch-food')
im = grade(ImageOps.fit(jar, (SIZE, SIZE), Image.LANCZOS, centering=(.62, .78)))
save(im, 'multi-seed-biscuit')
save(place(backdrop(), food, width=1040), 'multi-seed-biscuit-2')

# Lifestyle shots stay full bleed, just graded and cropped square
papdi = Image.open(SRC + 'IMG_09341.jpg').convert('RGB')
pw, ph = papdi.size
tray = grade(papdi.crop((0, int(ph * .27), pw, int(ph * .73))), warm=1.06).convert('RGBA')
save(place(backdrop(), tray, width=SIZE, center=(.5, .5), shadow=.4), 'papdi')
nimki = Image.open(PDF + '/i-026.jpg').convert('RGB')
save(grade(ImageOps.fit(nimki, (SIZE, SIZE), Image.LANCZOS, centering=(.4, .5)), sat=1.05), 'nimki')

# Second views: the branded boxes from the folder
for slug, path in {'besan-laddu': 'IMG_2937.PNG', 'gond-badam-laddu': 'IMG_2936.PNG', 'thekua': 'IMG_2942.PNG'}.items():
    c = trim(flood_cut(Image.open(SRC + path), 12))
    c = Image.merge('RGBA', (*grade(c.convert('RGB'), sat=1.05).split(), c.getchannel('A')))
    save(place(backdrop(), c, width=1060), slug + '-2')
    export_cut(c, slug + '-box')
c = trim(flood_cut(card('saunth', (0, 40, 610, 480)), 12))
c = Image.merge('RGBA', (*grade(c.convert('RGB'), sat=1.05).split(), c.getchannel('A')))
save(place(backdrop(), c, width=1060), 'saunth-laddu-2')
hero = Image.open(SRC + '776741DA-C4F3-466C-B620-C3982EDBAB6B.PNG').convert('RGB')
hero.thumbnail((1600, 1600), Image.LANCZOS)
grade(hero).save(os.path.join(OUT, 'gift-basket.jpg'), quality=86, optimize=True, progressive=True)
basket = Image.open(SRC + '78C28215-36FA-4DD6-82F4-5B3C7B7F61C4.PNG').convert('RGB')
basket.thumbnail((1600, 1600), Image.LANCZOS)
grade(basket).save(os.path.join(OUT, 'hero-thekua.jpg'), quality=86, optimize=True, progressive=True)
