# olah.py - kecil-kecilan, buat ngerapiin foto scan sama ngecilin file
# pake: python3 olah.py scan <bw|warna> <keluar.pdf> <foto1> [foto2 ...]
#       python3 olah.py kecil <masuk> <keluar.jpg>
#       python3 olah.py filter <magic|gray|bw> <masuk> <keluar.jpg>
#       python3 olah.py bersihin <masuk> <keluar.jpg>
#       python3 olah.py timestamp <masuk> <keluar.jpg>
#       python3 olah.py ktp <depan> <belakang> <keluar.pdf>
#       python3 olah.py buku <masuk> <keluar.pdf>
#       python3 olah.py gambar-jadi-pdf <keluar.pdf> <png1> [png2 ...]
#       python3 olah.py tempel-ttd <masuk.png> <sig.png> <keluar.png>
#       python3 olah.py watermark <masuk.png> <teks> <keluar.png>
#       python3 olah.py putar-gambar <masuk.png> <keluar.png>
import sys
from datetime import datetime, timedelta, timezone
from PIL import Image, ImageOps, ImageFilter, ImageEnhance, ImageDraw, ImageFont

def rapihin(gambar, bw=True):
    # bw: jadiin hitam putih (ala scan dokumen biasa) - bersih, enteng
    # warna: warnanya dipertahanin, cuma kontrasnya dibenerin
    if bw:
        g = gambar.convert('L')
    else:
        g = gambar.convert('RGB')
    g = ImageOps.autocontrast(g)
    return g.filter(ImageFilter.SHARPEN)

def simpen_jpg(g, keluar):
    # jpg ga bisa mode aneh-aneh, pastiin RGB dulu
    if g.mode != 'RGB':
        g = g.convert('RGB')
    g.save(keluar, 'JPEG', quality=85, optimize=True)

def teks_gede(teks, kali=2):
    # load_default() itu kecil banget, jadi gambar dulu di layer kecil
    # terus diperbesar biar kebaca - trik biar ga ribet cari font sistem
    font = ImageFont.load_default()
    tmp = Image.new('RGBA', (10, 10), (0, 0, 0, 0))
    d = ImageDraw.Draw(tmp)
    kiri, atas, kanan, bawah = d.textbbox((0, 0), teks, font=font)
    w, h = kanan - kiri, bawah - atas
    lapis = Image.new('RGBA', (w + 4, h + 4), (0, 0, 0, 0))
    d2 = ImageDraw.Draw(lapis)
    d2.text((2 - kiri, 2 - atas), teks, font=font, fill=(255, 255, 255, 255))
    return lapis.resize((lapis.width * kali, lapis.height * kali), Image.LANCZOS)

def filter_foto(jenis, masuk, keluar):
    g = Image.open(masuk)
    if jenis == 'magic':
        # magic color: kontras dibenerin, warna dibikin lebih hidup, tajem
        g = g.convert('RGB')
        g = ImageOps.autocontrast(g)
        g = ImageEnhance.Color(g).enhance(1.4)
        g = g.filter(ImageFilter.SHARPEN)
    elif jenis == 'gray':
        # grayscale polos: abu-abu + autocontrast aja
        g = g.convert('L')
        g = ImageOps.autocontrast(g)
    elif jenis == 'bw':
        # hitam-putih kontras tinggi, cocok buat dokumen teks
        g = g.convert('L')
        g = ImageOps.autocontrast(g)
        g = g.point(lambda p: 255 if p > 140 else 0)
        g = g.filter(ImageFilter.SHARPEN)
    else:
        print('jenis filter ga dikenal, pake magic|gray|bw', file=sys.stderr)
        sys.exit(1)
    simpen_jpg(g, keluar)
    print('ok', keluar)

def bersihin(masuk, keluar):
    # bersihin dasar, BUKAN AI: kontras + agak terangin + tajem
    # bayangan sama noda ringan biasanya ikut keangkat
    g = Image.open(masuk).convert('RGB')
    g = ImageOps.autocontrast(g)
    g = ImageEnhance.Brightness(g).enhance(1.1)
    g = g.filter(ImageFilter.SHARPEN)
    simpen_jpg(g, keluar)
    print('ok', keluar)

def timestamp(masuk, keluar):
    # tempel tanggal+jam WIB di pojok kanan bawah, ada kotak gelap di belakang teks
    try:
        from zoneinfo import ZoneInfo
        sekarang = datetime.now(ZoneInfo('Asia/Jakarta'))
    except Exception:
        # zoneinfo ga ada / tzdata ilang, fallback manual UTC+7
        sekarang = datetime.now(timezone.utc) + timedelta(hours=7)
    teks = sekarang.strftime('%d-%m-%Y %H:%M')
    g = Image.open(masuk).convert('RGBA')
    lapis_teks = teks_gede(teks, kali=2)
    pad_x, pad_y, margin = 16, 10, 12
    kotak_w = lapis_teks.width + pad_x * 2
    kotak_h = lapis_teks.height + pad_y * 2
    x0 = g.width - kotak_w - margin
    y0 = g.height - kotak_h - margin
    overlay = Image.new('RGBA', g.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(overlay)
    d.rectangle([x0, y0, x0 + kotak_w, y0 + kotak_h], fill=(0, 0, 0, 140))
    g = Image.alpha_composite(g, overlay)
    g.paste(lapis_teks, (x0 + pad_x, y0 + pad_y), lapis_teks)
    simpen_jpg(g, keluar)
    print('ok', keluar)

def ktp(depan, belakang, keluar):
    # KTP depan+belakang disusun berdampingan, 1 halaman PDF landscape
    def siapin(path):
        g = Image.open(path).convert('RGB')
        return ImageOps.autocontrast(g)
    a = siapin(depan)
    b = siapin(belakang)
    # samain tinggi biar rapi, lebar ngikut aspek rasio masing-masing
    tinggi = 1000
    def samain(g):
        t = tinggi / g.height
        return g.resize((int(g.width * t), tinggi), Image.LANCZOS)
    a, b = samain(a), samain(b)
    jarak, pinggir = 40, 40
    halaman = Image.new('RGB', (a.width + b.width + jarak + pinggir * 2,
                                 tinggi + pinggir * 2), 'white')
    halaman.paste(a, (pinggir, pinggir))
    halaman.paste(b, (pinggir + a.width + jarak, pinggir))
    halaman.save(keluar, 'PDF', resolution=200.0)
    print('ok', keluar)

def buku(masuk, keluar):
    # satu foto halaman ganda dibelah vertikal: kiri 1 halaman, kanan 1 halaman
    g = Image.open(masuk).convert('RGB')
    tengah = g.width // 2
    kiri = ImageOps.autocontrast(g.crop((0, 0, tengah, g.height)))
    kanan = ImageOps.autocontrast(g.crop((tengah, 0, g.width, g.height)))
    kiri.save(keluar, 'PDF', save_all=True, append_images=[kanan], resolution=200.0)
    print('ok', keluar)

def gambar_jadi_pdf(keluar, daftar):
    # gabung beberapa gambar jadi 1 PDF, 1 gambar = 1 halaman
    halaman = [Image.open(f).convert('RGB') for f in daftar]
    halaman[0].save(keluar, 'PDF', save_all=True, append_images=halaman[1:],
                    resolution=200.0)
    print('ok', keluar)

def tempel_ttd(masuk, sig, keluar):
    # tempel tanda tangan di pojok kanan bawah, lebar ~25% lebar gambar
    g = Image.open(masuk).convert('RGBA')
    s = Image.open(sig).convert('RGBA')
    lebar_baru = int(g.width * 0.25)
    t = lebar_baru / s.width
    s = s.resize((lebar_baru, int(s.height * t)), Image.LANCZOS)
    # putih jadi transparan: piksel yang hampir putih semua dibikin alpha 0
    data = []
    for r, gr, bl, a in s.getdata():
        if r > 240 and gr > 240 and bl > 240:
            data.append((r, gr, bl, 0))
        else:
            data.append((r, gr, bl, a))
    s.putdata(data)
    margin = int(g.width * 0.03)
    x = g.width - s.width - margin
    y = g.height - s.height - margin
    g.paste(s, (x, y), s)
    g.save(keluar, 'PNG')
    print('ok', keluar)

def watermark(masuk, teks, keluar):
    # watermark diagonal di tengah, abu-abu semi transparan
    g = Image.open(masuk).convert('RGBA')
    lapis_teks = teks_gede(teks, kali=3)
    # warnain abu-abu + opacity ~90, biar samar tapi kebaca
    abu = Image.new('RGBA', lapis_teks.size, (128, 128, 128, 0))
    alpha = lapis_teks.split()[3].point(lambda p: p * 90 // 255)
    abu.putalpha(alpha)
    miring = abu.rotate(30, expand=True, resample=Image.BICUBIC)
    overlay = Image.new('RGBA', g.size, (0, 0, 0, 0))
    overlay.paste(miring, ((g.width - miring.width) // 2,
                           (g.height - miring.height) // 2), miring)
    g = Image.alpha_composite(g, overlay)
    g.save(keluar, 'PNG')
    print('ok', keluar)

def putar_gambar(masuk, keluar):
    # putar 90 derajat searah jarum jam
    g = Image.open(masuk)
    g = g.transpose(Image.ROTATE_270)
    g.save(keluar, 'PNG')
    print('ok', keluar)

def main():
    if len(sys.argv) < 2:
        print('pake: python3 olah.py <scan|kecil|filter|bersihin|timestamp|ktp|buku|gambar-jadi-pdf|tempel-ttd|watermark|putar-gambar> ...', file=sys.stderr)
        sys.exit(1)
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
    elif kerja == 'filter':
        jenis, masuk, keluar = sys.argv[2], sys.argv[3], sys.argv[4]
        filter_foto(jenis, masuk, keluar)
    elif kerja == 'bersihin':
        masuk, keluar = sys.argv[2], sys.argv[3]
        bersihin(masuk, keluar)
    elif kerja == 'timestamp':
        masuk, keluar = sys.argv[2], sys.argv[3]
        timestamp(masuk, keluar)
    elif kerja == 'ktp':
        depan, belakang, keluar = sys.argv[2], sys.argv[3], sys.argv[4]
        ktp(depan, belakang, keluar)
    elif kerja == 'buku':
        masuk, keluar = sys.argv[2], sys.argv[3]
        buku(masuk, keluar)
    elif kerja == 'gambar-jadi-pdf':
        keluar = sys.argv[2]
        gambar_jadi_pdf(keluar, sys.argv[3:])
    elif kerja == 'tempel-ttd':
        masuk, sig, keluar = sys.argv[2], sys.argv[3], sys.argv[4]
        tempel_ttd(masuk, sig, keluar)
    elif kerja == 'watermark':
        masuk, teks, keluar = sys.argv[2], sys.argv[3], sys.argv[4]
        watermark(masuk, teks, keluar)
    elif kerja == 'putar-gambar':
        masuk, keluar = sys.argv[2], sys.argv[3]
        putar_gambar(masuk, keluar)
    else:
        print('perintah ga dikenal:', kerja, file=sys.stderr)
        sys.exit(1)

main()
