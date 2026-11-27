// scan.js - kerjaan beratnya di sini: baca teks, bikin pdf, baca qr, ngecilin file
// semua jalan lokal di hp, pake tool gratisan. ga ada yang manggil AI.
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');

function jalanin(cmd, args, detik) {
  // bungkus execFile jadi promise biar gampang di-await
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: detik * 1000, maxBuffer: 10 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) return reject(new Error((stderr || err.message || '').trim().slice(0, 200)));
      resolve(stdout);
    });
  });
}

async function bacaTeks(file) {
  // tesseract yang bacain, bahasa indo + inggris
  try {
    const out = await jalanin('tesseract', [file, 'stdout', '-l', 'ind+eng'], 60);
    return out.trim();
  } catch (e) {
    // kalo data bahasa indonya ga ada, coba inggris aja
    if (/traineddata|data file/i.test(e.message)) {
      const out = await jalanin('tesseract', [file, 'stdout', '-l', 'eng'], 60);
      return out.trim();
    }
    throw e;
  }
}

async function fotoJadiPdf(fotoFiles, keluar, mode) {
  // tiap foto dirapihin dulu (olah.py) baru digabung jadi 1 pdf
  // mode: 'warna' (default, warna asli dipertahanin) atau 'bw' (hitam putih)
  await jalanin('python3', [path.join(__dirname, 'olah.py'), 'scan', mode || 'warna', keluar, ...fotoFiles], 120);
  return keluar;
}

async function bacaKode(file) {
  // zbarimg yang nyari qr/barcode di foto
  const out = await jalanin('zbarimg', ['--quiet', '--raw', file], 30);
  return out.split('\n').map((s) => s.trim()).filter(Boolean);
}

async function kecilinFoto(masuk, keluar) {
  await jalanin('python3', [path.join(__dirname, 'olah.py'), 'kecil', masuk, keluar], 60);
  return keluar;
}

async function kecilinPdf(masuk, keluar) {
  // ghostscript, setting ebook (150dpi) - cukup buat dibaca, ukuran jauh turun
  await jalanin('gs', ['-sDEVICE=pdfwrite', '-dCompatibilityLevel=1.4', '-dPDFSETTINGS=/ebook', '-dNOPAUSE', '-dQUIET', '-dBATCH', '-sOutputFile=' + keluar, masuk], 90);
  return keluar;
}

function ukuran(file) {
  try { return fs.statSync(file).size; } catch (_) { return 0; }
}

function bagusinUkuran(byte) {
  if (byte >= 1024 * 1024) return (byte / 1024 / 1024).toFixed(1) + ' MB';
  if (byte >= 1024) return Math.round(byte / 1024) + ' KB';
  return byte + ' B';
}

async function filterFoto(masuk, keluar, mode) {
  // filter ala camscanner: 'magic' (warna ditingkatin), 'gray', 'bw'
  await jalanin('python3', [path.join(__dirname, 'olah.py'), 'filter', mode, masuk, keluar], 60);
  return keluar;
}

async function bersihinFoto(masuk, keluar) {
  // bersihin dasar: kontras + ketajaman, tanpa ubah warna
  await jalanin('python3', [path.join(__dirname, 'olah.py'), 'bersihin', masuk, keluar], 60);
  return keluar;
}

async function timestampFoto(masuk, keluar) {
  // tempel tanggal + jam pengambilan di pojok foto
  await jalanin('python3', [path.join(__dirname, 'olah.py'), 'timestamp', masuk, keluar], 60);
  return keluar;
}

async function ktpJadiPdf(depan, belakang, keluar) {
  // ktp depan + belakang jadi 1 pdf, 1 halaman (berdampingan, landscape)
  await jalanin('python3', [path.join(__dirname, 'olah.py'), 'ktp', depan, belakang, keluar], 120);
  return keluar;
}

async function bukuJadiPdf(masuk, keluar) {
  // foto halaman buku (2 halaman sebelahan) dirapihin jadi pdf
  await jalanin('python3', [path.join(__dirname, 'olah.py'), 'buku', masuk, keluar], 120);
  return keluar;
}

async function hitungHalaman(masuk) {
  // ghostscript yang ngitung halaman pdf
  // path absolut: operator (file) (r) file di gs SAFER mode nolak path relatif
  const absolut = path.resolve(masuk);
  const out = await jalanin('gs', ['-q', '-dNODISPLAY', '-c', '(' + absolut + ') (r) file runpdfbegin pdfpagecount = quit'], 30);
  const n = parseInt((out || '').replace(/[^0-9]/g, ''), 10);
  if (!n || Number.isNaN(n)) throw new Error('ga bisa baca jumlah halaman');
  return n;
}

async function pdfJadiGambar(masuk, keluarDir, dpi) {
  // tiap halaman pdf jadi png (hal-1.png, hal-2.png, ...)
  fs.mkdirSync(keluarDir, { recursive: true });
  await jalanin('gs', ['-sDEVICE=pngalpha', '-r' + (dpi || 150), '-dNOPAUSE', '-dQUIET', '-dBATCH', '-sOutputFile=' + keluarDir + '/hal-%d.png', masuk], 120);
  return fs.readdirSync(keluarDir)
    .filter((f) => /^hal-\d+\.png$/.test(f))
    .sort((a, b) => parseInt(a.slice(4, -4), 10) - parseInt(b.slice(4, -4), 10))
    .map((f) => path.join(keluarDir, f));
}

async function pdfJadiTeks(masuk, tmpDir) {
  // render halaman (200dpi biar ocr akurat) lalu tesseract per halaman
  const gambar = await pdfJadiGambar(masuk, tmpDir, 200);
  const potongan = [];
  for (let i = 0; i < gambar.length; i++) {
    let teks = '';
    try {
      teks = (await jalanin('tesseract', [gambar[i], 'stdout', '-l', 'ind+eng'], 60)).trim();
    } catch (e) {
      if (/traineddata|data file/i.test(e.message)) {
        teks = (await jalanin('tesseract', [gambar[i], 'stdout', '-l', 'eng'], 60)).trim();
      } else {
        throw e;
      }
    }
    potongan.push('\n\n--- Halaman ' + (i + 1) + ' ---\n\n' + teks);
  }
  return potongan.join('').replace(/^\n\n/, '');
}

async function gabungPdf(files, keluar) {
  // gabung beberapa pdf jadi 1
  await jalanin('gs', ['-sDEVICE=pdfwrite', '-dCompatibilityLevel=1.4', '-dNOPAUSE', '-dQUIET', '-dBATCH', '-sOutputFile=' + keluar, ...files], 120);
  return keluar;
}

async function pisahPdf(masuk, keluarDir) {
  // tiap halaman jadi file pdf sendiri (hal-1.pdf, hal-2.pdf, ...)
  fs.mkdirSync(keluarDir, { recursive: true });
  const n = await hitungHalaman(masuk);
  const hasil = [];
  for (let i = 1; i <= n; i++) {
    const keluar = path.join(keluarDir, 'hal-' + i + '.pdf');
    await jalanin('gs', ['-sDEVICE=pdfwrite', '-dCompatibilityLevel=1.4', '-dNOPAUSE', '-dQUIET', '-dBATCH', '-dFirstPage=' + i, '-dLastPage=' + i, '-sOutputFile=' + keluar, masuk], 60);
    hasil.push(keluar);
  }
  return hasil;
}

async function tandaTanganPdf(masuk, sig, keluar, tmpDir) {
  // tanda tangan ditempel di halaman terakhir, lalu semua halaman jadi pdf lagi
  fs.mkdirSync(tmpDir, { recursive: true });
  const gambar = await pdfJadiGambar(masuk, tmpDir);
  const terakhir = gambar[gambar.length - 1];
  const bertanda = path.join(tmpDir, 'hal-terakhir-ttd.png');
  await jalanin('python3', [path.join(__dirname, 'olah.py'), 'tempel-ttd', terakhir, sig, bertanda], 60);
  fs.renameSync(bertanda, terakhir);
  await jalanin('python3', [path.join(__dirname, 'olah.py'), 'gambar-jadi-pdf', keluar, ...gambar], 120);
  return keluar;
}

async function watermarkPdf(masuk, keluar, teks, tmpDir) {
  // tiap halaman di-watermark teks, lalu jadi pdf lagi
  fs.mkdirSync(tmpDir, { recursive: true });
  const gambar = await pdfJadiGambar(masuk, tmpDir);
  for (let i = 0; i < gambar.length; i++) {
    const wm = path.join(tmpDir, 'hal-' + (i + 1) + '-wm.png');
    await jalanin('python3', [path.join(__dirname, 'olah.py'), 'watermark', gambar[i], teks, wm], 60);
    fs.renameSync(wm, gambar[i]);
  }
  await jalanin('python3', [path.join(__dirname, 'olah.py'), 'gambar-jadi-pdf', keluar, ...gambar], 120);
  return keluar;
}

async function putarPdf(masuk, keluar, tmpDir) {
  // tiap halaman diputar 90 derajat, lalu jadi pdf lagi
  fs.mkdirSync(tmpDir, { recursive: true });
  const gambar = await pdfJadiGambar(masuk, tmpDir);
  for (let i = 0; i < gambar.length; i++) {
    const putar = path.join(tmpDir, 'hal-' + (i + 1) + '-putar.png');
    await jalanin('python3', [path.join(__dirname, 'olah.py'), 'putar-gambar', gambar[i], putar], 60);
    fs.renameSync(putar, gambar[i]);
  }
  await jalanin('python3', [path.join(__dirname, 'olah.py'), 'gambar-jadi-pdf', keluar, ...gambar], 120);
  return keluar;
}

async function hapusHalamanPdf(masuk, keluar, nomor) {
  // hapus halaman ke-nomor (1-based)
  const n = await hitungHalaman(masuk);
  if (nomor < 1 || nomor > n) throw new Error('nomor halaman di luar jangkauan (1-' + n + ')');
  if (n === 1) throw new Error('pdf cuma 1 halaman, ga bisa dihapus');
  const gsArgs = (awal, akhir) => ['-sDEVICE=pdfwrite', '-dCompatibilityLevel=1.4', '-dNOPAUSE', '-dQUIET', '-dBATCH', '-dFirstPage=' + awal, '-dLastPage=' + akhir, '-sOutputFile=' + keluar, masuk];
  if (nomor === 1) {
    await jalanin('gs', gsArgs(2, n), 60);
  } else if (nomor === n) {
    await jalanin('gs', gsArgs(1, n - 1), 60);
  } else {
    const dir = path.dirname(keluar);
    const depan = path.join(dir, '.hapus-depan-' + process.pid + '.pdf');
    const belakang = path.join(dir, '.hapus-belakang-' + process.pid + '.pdf');
    try {
      await jalanin('gs', ['-sDEVICE=pdfwrite', '-dCompatibilityLevel=1.4', '-dNOPAUSE', '-dQUIET', '-dBATCH', '-dFirstPage=1', '-dLastPage=' + (nomor - 1), '-sOutputFile=' + depan, masuk], 60);
      await jalanin('gs', ['-sDEVICE=pdfwrite', '-dCompatibilityLevel=1.4', '-dNOPAUSE', '-dQUIET', '-dBATCH', '-dFirstPage=' + (nomor + 1), '-dLastPage=' + n, '-sOutputFile=' + belakang, masuk], 60);
      await gabungPdf([depan, belakang], keluar);
    } finally {
      try { fs.unlinkSync(depan); } catch (_) {}
      try { fs.unlinkSync(belakang); } catch (_) {}
    }
  }
  return keluar;
}

async function passwordPdf(masuk, keluar, password) {
  // kunci pdf pakai password (user + owner sama, enkripsi 128-bit)
  // NOTE: -dEncryptionR=4 ditolak Ghostscript 10.02.1 ("revisions 2 and 3 are
  // only supported"), jadi pakai R=3 (RC4 128-bit) yang tetap 128-bit.
  await jalanin('gs', ['-sDEVICE=pdfwrite', '-dCompatibilityLevel=1.4', '-sOwnerPassword=' + password, '-sUserPassword=' + password, '-dEncryptionR=3', '-dKeyLength=128', '-dNOPAUSE', '-dQUIET', '-dBATCH', '-sOutputFile=' + keluar, masuk], 90);
  return keluar;
}

module.exports = { bacaTeks, fotoJadiPdf, bacaKode, kecilinFoto, kecilinPdf, ukuran, bagusinUkuran, filterFoto, bersihinFoto, timestampFoto, ktpJadiPdf, bukuJadiPdf, hitungHalaman, pdfJadiGambar, pdfJadiTeks, gabungPdf, pisahPdf, tandaTanganPdf, watermarkPdf, putarPdf, hapusHalamanPdf, passwordPdf };
