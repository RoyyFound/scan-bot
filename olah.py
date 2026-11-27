# olah.py - kecil-kecilan, buat ngerapiin foto scan sama ngecilin file
# pake: python3 olah.py scan <bw|warna> <keluar.pdf> <foto1> [foto2 ...]
#       python3 olah.py kecil <masuk> <keluar.jpg>
import sys
from PIL import Image, ImageOps, ImageFilter

def rapihin(gambar, bw=True):
    # bw: jadiin hitam putih (ala scan dokumen biasa) - bersih, enteng
    # warna: warnanya dipertahanin, cuma kontrasnya dibenerin
    if bw:
        g = gambar.convert('L')
    else:
        g = gambar.convert('RGB')
    g = ImageOps.autocontrast(g)
    return g.filter(ImageFilter.SHARPEN)

def main():
    kerja = sys.argv[1]
    if kerja == 'scan':
        mode = sys.argv[2]  # bw atau warna
        keluar = sys.argv[3]
        daftar = [rapihin(Image.open(f), bw=(mode != 'warna')) for f in sys.argv[4:]]
        # simpen jadi pdf, halaman pertama + sisanya nempel
        daftar[0].save(keluar, 'PDF', save_all=True, append_images=daftar[1:], resolution=200.0)
        print('ok', keluar)
    elif kerja == 'kecil':
        masuk, keluar = sys.argv[2], sys.argv[3]
        g = Image.open(masuk)
        if g.mode in ('RGBA', 'P'):
            g = g.convert('RGB')
        # kalo lebarnya gede, kecilin dulu biar enteng
        if g.width > 1280:
            t = 1280 / g.width
            g = g.resize((1280, int(g.height * t)))
        g.save(keluar, 'JPEG', quality=70, optimize=True)
        print('ok', keluar)

main()
