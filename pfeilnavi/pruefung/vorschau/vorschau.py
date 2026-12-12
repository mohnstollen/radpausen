# Pfeilnavi – PBM-Bilder der Vorschau zu einem PNG zusammensetzen: python3 vorschau.py <ordner> <ziel.png>
import glob, os, sys
from PIL import Image, ImageDraw
ordner, ziel = sys.argv[1], sys.argv[2]
bilder = [(os.path.basename(f)[:-4], Image.open(f).convert('L')) for f in sorted(glob.glob(ordner + '/*.pbm'))]
b, h = bilder[0][1].size
sp, rand, text = 5, 10, 16
z = (len(bilder) + sp - 1) // sp
bogen = Image.new('L', (sp * (b + rand) + rand, z * (h + rand + text) + rand), 120)
d = ImageDraw.Draw(bogen)
for i, (n, im) in enumerate(bilder):
    x, y = rand + (i % sp) * (b + rand), rand + (i // sp) * (h + rand + text)
    if os.environ.get('RUND'):  # runde Anzeige: Ecken abdunkeln
        m = Image.new('L', im.size, 0); ImageDraw.Draw(m).ellipse((0, 0, b - 1, h - 1), fill=255)
        im = Image.composite(im, Image.new('L', im.size, 60), m)
    bogen.paste(im, (x, y))
    d.text((x, y + h + 2), n.split('_', 1)[1].replace('_', ' '), fill=255)
if os.environ.get('FARBE'):  # leuchtende Anzeige: gelb auf schwarz
    bogen = Image.merge('RGB', [bogen.point(lambda v, k=k: int(255 * k) if v == 0 else 0 if v == 255 else v) for k in (1, 0.88, 0)])
skal = 1 if b > 200 else 2
bogen = bogen.resize((bogen.width * skal, bogen.height * skal), Image.NEAREST)
bogen.save(ziel)
print(ziel, bogen.size)
