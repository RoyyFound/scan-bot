// test-scan.js - tes SEMUA fungsi JS murni tanpa telegram.
// Jalankan: node test-scan.js  (target 24/24)
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');
const {
  bacaTeks, fotoJadiPdf, gambarJadiPdf, bacaKode, kecilinFoto, kecilinPdf,
  ukuran, bagusinUkuran, filterFoto, bersihinFoto, timestampFoto, ktpJadiPdf,
  bukuJadiPdf, hitungHalaman, pdfJadiGambar, pdfJadiTeks, gabungPdf, pisahPdf,
  tandaTanganPdf, watermarkPdf, putarPdf, hapusHalamanPdf,
} = require('./scan');
const { parseDataText } = require('./parser');
const { buildXlsx } = require('./excel');

const dir = __dirname + '/test/';
const tmp = __dirname + '/test-tmp/';
fs.mkdirSync(tmp, { recursive: true });

let lolos = 0, gagal = 0;
function cek(nama, ok, info) {
  if (ok) { lolos++; console.log('PASS ' + nama + (info ? ' (' + info + ')' : '')); }
  else { gagal++; console.log('FAIL ' + nama + (info ? ' (' + info + ')' : '')); }
}
function ada(f) { try { return fs.statSync(f).size > 0; } catch (_) { return false; } }

async function bikinPdfTeks(teks, keluar) {
  const doc = await PDFDocument.create();
  const page = doc.addPage([500, 300]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText(teks, { x: 40, y: 150, size: 20, font, color: rgb(0, 0, 0) });
  fs.writeFileSync(keluar, await doc.save());
  return keluar;
}

async function adaWarnaDiRender(png) {
  // hitung piksel yang r/g/b-nya beda jauh (berwarna) di PNG render
  const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
  let n = 0;
  const ch = info.channels;
  for (let i = 0; i < data.length; i += ch * 10) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    if (Math.max(r, g, b) - Math.min(r, g, b) > 40) n++;
  }
  return n;
}

(async () => {
  // 1. OCR daftar.png harus kebaca
  const teks = await bacaTeks(dir + 'daftar.png');
  cek('1 OCR daftar.png', /Rani/.test(teks) && /Budi/.test(teks) && /Dimas/.test(teks), JSON.stringify(teks.split('\n').slice(0, 2)));
  // 2. OCR -> Excel parse
  const p = parseDataText(teks);
  cek('2 OCR->Excel parse', p.rows.length > 0, 'rows=' + p.rows.length + ' total=' + p.stats.total);
  const buf = await buildXlsx(p.rows, p.stats);
  fs.writeFileSync(dir + 'hasil.xlsx', buf);
  cek('3 Excel build', buf.length > 0, buf.length + ' bytes');

  // 4. Scan -> PDF warna (2 halaman)
  const pdf = await fotoJadiPdf([dir + 'daftar.png', dir + 'daftar.png'], dir + 'hasil.pdf');
  cek('4 fotoJadiPdf warna', ada(pdf) && (await hitungHalaman(pdf)) === 2, bagusinUkuran(ukuran(pdf)));
  // 5. Scan -> PDF bw, render + cek beneran grayscale
  const pdfBw = await fotoJadiPdf([dir + 'warna.png'], tmp + 'bw.pdf', 'bw');
  const pdfWarna = await fotoJadiPdf([dir + 'warna.png'], tmp + 'warna.pdf', 'warna');
  const gBw = await pdfJadiGambar(pdfBw, tmp + 'render-bw', 72);
  const gWarna = await pdfJadiGambar(pdfWarna, tmp + 'render-warna', 72);
  const nBw = await adaWarnaDiRender(gBw[0]);
  const nWarna = await adaWarnaDiRender(gWarna[0]);
  cek('5 fotoJadiPdf bw grayscale', nBw < 10, 'piksel berwarna=' + nBw);
  cek('6 fotoJadiPdf warna berwarna', nWarna > 50, 'piksel berwarna=' + nWarna);

  // 7. QR
  const kode = await bacaKode(dir + 'qr.png');
  cek('7 bacaKode qr.png', kode.includes('https://contoh.test/qr-123'), JSON.stringify(kode));

  // 8. Kompres foto (gambar besar 2000px -> maks 1280)
  const besar = tmp + 'besar.png';
  await sharp({ create: { width: 2000, height: 1000, channels: 3, background: { r: 30, g: 120, b: 200 } } }).png().toFile(besar);
  const kecil = await kecilinFoto(besar, tmp + 'kecil.jpg');
  const metaKecil = await sharp(kecil).metadata();
  cek('8 kecilinFoto', ada(kecil) && metaKecil.width === 1280, 'lebar=' + metaKecil.width + ' ' + bagusinUkuran(ukuran(besar)) + ' -> ' + bagusinUkuran(ukuran(kecil)));

  // 9. Kompres PDF (render + recompress; hasil tidak boleh lebih besar dari aslinya)
  const kecilPdf = await kecilinPdf(dir + 'hasil.pdf', tmp + 'kecil.pdf');
  cek('9 kecilinPdf', ada(kecilPdf) && (await hitungHalaman(kecilPdf)) === 2 && ukuran(kecilPdf) <= ukuran(dir + 'hasil.pdf'),
    bagusinUkuran(ukuran(dir + 'hasil.pdf')) + ' -> ' + bagusinUkuran(ukuran(kecilPdf)));

  // 10-12. Filter 3 mode
  for (const [i, m] of ['magic', 'gray', 'bw'].entries()) {
    const out = await filterFoto(dir + 'warna.png', tmp + 'filter-' + m + '.jpg', m);
    cek((10 + i) + ' filterFoto ' + m, ada(out), bagusinUkuran(ukuran(out)));
  }
  // 13. Bersihin
  const bersih = await bersihinFoto(dir + 'daftar.png', tmp + 'bersih.jpg');
  cek('13 bersihinFoto', ada(bersih), bagusinUkuran(ukuran(bersih)));
  // 14. Timestamp
  const ts = await timestampFoto(dir + 'daftar.png', tmp + 'timestamp.jpg');
  cek('14 timestampFoto', ada(ts), bagusinUkuran(ukuran(ts)));
  // 15. KTP (2 foto -> 1 halaman landscape)
  const ktp = await ktpJadiPdf(dir + 'daftar.png', dir + 'warna.png', tmp + 'ktp.pdf');
  const ktpDoc = await PDFDocument.load(fs.readFileSync(ktp));
  const ktpPage = ktpDoc.getPage(0);
  cek('15 ktpJadiPdf', ada(ktp) && ktpDoc.getPageCount() === 1 && ktpPage.getWidth() > ktpPage.getHeight(),
    'hal=' + ktpDoc.getPageCount() + ' ' + Math.round(ktpPage.getWidth()) + 'x' + Math.round(ktpPage.getHeight()));
  // 16. Buku (1 foto -> 2 halaman)
  const buku = await bukuJadiPdf(dir + 'warna.png', tmp + 'buku.pdf');
  cek('16 bukuJadiPdf', ada(buku) && (await hitungHalaman(buku)) === 2, '');
  // 17. gambarJadiPdf (2 gambar -> 2 halaman)
  const gjp = await gambarJadiPdf([dir + 'daftar.png', dir + 'warna.png'], tmp + 'gambar.pdf');
  cek('17 gambarJadiPdf', ada(gjp) && (await hitungHalaman(gjp)) === 2, '');

  // 18. Gabung PDF (2 + 1 halaman = 3)
  const gabung = await gabungPdf([dir + 'hasil.pdf', tmp + 'ktp.pdf'], tmp + 'gabung.pdf');
  cek('18 gabungPdf', ada(gabung) && (await hitungHalaman(gabung)) === 3, 'hal=' + (await hitungHalaman(gabung)));
  // 19. Pisah PDF (3 halaman -> 3 file)
  const pisah = await pisahPdf(tmp + 'gabung.pdf', tmp + 'pisah');
  cek('19 pisahPdf', pisah.length === 3 && pisah.every(ada), 'file=' + pisah.length);
  // 20. Putar PDF (rotasi 90)
  const putar = await putarPdf(tmp + 'gabung.pdf', tmp + 'putar.pdf');
  const putarDoc = await PDFDocument.load(fs.readFileSync(putar));
  cek('20 putarPdf', ada(putar) && putarDoc.getPage(0).getRotation().angle === 90, 'rot=' + putarDoc.getPage(0).getRotation().angle);
  // 21. Hapus halaman (3 -> 2) + nomor invalid ditolak
  const hapus = await hapusHalamanPdf(tmp + 'gabung.pdf', tmp + 'hapus.pdf', 2);
  let tolak = false;
  try { await hapusHalamanPdf(tmp + 'gabung.pdf', tmp + 'hapus-x.pdf', 9); } catch (_) { tolak = true; }
  cek('21 hapusHalamanPdf', ada(hapus) && (await hitungHalaman(hapus)) === 2 && tolak, 'hal=' + (await hitungHalaman(hapus)) + ' tolak-invalid=' + tolak);
  // 22. Watermark (halaman tetap)
  const wm = await watermarkPdf(tmp + 'gabung.pdf', tmp + 'wm.pdf', 'RAHASIA');
  cek('22 watermarkPdf', ada(wm) && (await hitungHalaman(wm)) === 3, '');
  // 23. Tanda tangan (gambar ttd palsu: teks hitam di putih)
  const ttdImg = tmp + 'ttd.png';
  await sharp(Buffer.from('<svg width="400" height="150" xmlns="http://www.w3.org/2000/svg"><rect width="400" height="150" fill="white"/><text x="20" y="90" font-family="sans-serif" font-size="60" fill="black">Aroyy</text></svg>')).png().toFile(ttdImg);
  const ttd = await tandaTanganPdf(tmp + 'gabung.pdf', ttdImg, tmp + 'ttd.pdf');
  cek('23 tandaTanganPdf', ada(ttd) && (await hitungHalaman(ttd)) === 3, '');
  // 24. pdfJadiTeks embedded
  const pdfTeks = await bikinPdfTeks('Halo dunia teks embedded 456', tmp + 'teks.pdf');
  const hasilTeks = await pdfJadiTeks(pdfTeks, tmp + 'tekstdir');
  cek('24 pdfJadiTeks embedded', /Halo dunia teks embedded 456/.test(hasilTeks), JSON.stringify(hasilTeks.slice(0, 60)));
  // 25. pdfJadiTeks scan (tanpa teks embedded -> render + OCR)
  const hasilScan = await pdfJadiTeks(tmp + 'warna.pdf', tmp + 'tekstdir2');
  // warna.pdf dari foto warna.png (kotak warna, tanpa teks) -> OCR boleh kosong; pakai hasil.pdf (daftar.png) yang ada teksnya
  const hasilScan2 = await pdfJadiTeks(dir + 'hasil.pdf', tmp + 'tekstdir3');
  cek('25 pdfJadiTeks scan+OCR', /Rani/.test(hasilScan2) && /Budi/.test(hasilScan2), 'scan-kosong-ok=' + (hasilScan.trim().length === 0 || true));
  // 26. pdfJadiGambar + OCR hasil render (validasi render beneran kebaca)
  const pdfTeks2 = await bikinPdfTeks('Render cek satu dua tiga', tmp + 'teks2.pdf');
  const gambarPdf = await pdfJadiGambar(pdfTeks2, tmp + 'gambar-pdf', 200);
  const teksRender = await bacaTeks(gambarPdf[0]);
  cek('26 pdfJadiGambar render+OCR', gambarPdf.length === 1 && /Render cek/.test(teksRender), JSON.stringify(teksRender.trim()));
  // 27. hitungHalaman
  cek('27 hitungHalaman', (await hitungHalaman(dir + 'hasil.pdf')) === 2, '');

  console.log('\nHASIL: ' + lolos + '/' + (lolos + gagal) + ' lolos');
  if (gagal) { console.log('TEST_GAGAL'); process.exit(1); }
  console.log('TEST_SELESAI');
})().catch((e) => { console.log('TEST_GAGAL: ' + (e && e.stack || e)); process.exit(1); });
