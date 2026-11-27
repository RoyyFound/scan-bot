// scan.js - kerjaan beratnya di sini: baca teks, bikin pdf, baca qr, ngecilin file
// semua library JS murni (tesseract.js, sharp, pdf-lib, pdfjs-dist, jsQR, zxing).
// ga ada lagi panggilan tool sistem (tesseract/zbarimg/gs/python3) -
// bot jalan di runtime Node.js polos (Altare) tanpa tool eksternal.
const fs = require('fs');
const { bacaTeks, bacaKode } = require('./ocr');
const { fotoJadiPdf, gambarJadiPdf, kecilinFoto, filterFoto, bersihinFoto, timestampFoto, ktpJadiPdf, bukuJadiPdf } = require('./gambar');
const { kecilinPdf, hitungHalaman, pdfJadiGambar, pdfJadiTeks, gabungPdf, pisahPdf, tandaTanganPdf, watermarkPdf, putarPdf, hapusHalamanPdf } = require('./pdf');

function ukuran(file) {
  try { return fs.statSync(file).size; } catch (_) { return 0; }
}

function bagusinUkuran(byte) {
  if (byte >= 1024 * 1024) return (byte / 1024 / 1024).toFixed(1) + ' MB';
  if (byte >= 1024) return Math.round(byte / 1024) + ' KB';
  return byte + ' B';
}

// NOTE: passwordPdf DIHAPUS - pdf-lib tidak support enkripsi PDF, fitur ini
// di-skip (tombol + handler di bot.js juga dihapus, bukan dipalsukan).

module.exports = { bacaTeks, fotoJadiPdf, gambarJadiPdf, bacaKode, kecilinFoto, kecilinPdf, ukuran, bagusinUkuran, filterFoto, bersihinFoto, timestampFoto, ktpJadiPdf, bukuJadiPdf, hitungHalaman, pdfJadiGambar, pdfJadiTeks, gabungPdf, pisahPdf, tandaTanganPdf, watermarkPdf, putarPdf, hapusHalamanPdf };
