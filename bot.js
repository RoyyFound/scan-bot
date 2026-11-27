// bot scanner file - kirim foto, jadi pdf / teks / qr / file kecil
// jalan di hp (termux), semua tool lokal gratis, AI cuma buat rangkum/terjemah/hitung/cek asli
require('dotenv').config();
const TelegramBot = require('node-telegram-bot-api');
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const { bacaTeks, fotoJadiPdf, bacaKode, kecilinFoto, kecilinPdf, ukuran, bagusinUkuran, filterFoto, bersihinFoto, timestampFoto, ktpJadiPdf, bukuJadiPdf, pdfJadiGambar, pdfJadiTeks, gabungPdf, pisahPdf, tandaTanganPdf, watermarkPdf, putarPdf, hapusHalamanPdf, passwordPdf, hitungHalaman } = require('./scan');
const { rangkumTeks, terjemahTeks, hitungObjek, cekKeaslian } = require('./ai');
const { parseDataText } = require('./parser');
const { buildXlsx } = require('./excel');
const { parseTableText, buildTableXlsx } = require('./table');

const TOKEN = process.env.BOT_TOKEN || '';
const OWNER = Number(process.env.OWNER_CHAT_ID || '6690512207');
if (!TOKEN) { console.error('BOT_TOKEN kosong di .env'); process.exit(1); }

// self-check tool eksternal pas startup (bot tetap jalan walau ada yang MISSING)
function cekTools() {
  const hasil = {};
  for (const t of ['tesseract', 'zbarimg', 'gs', 'python3']) {
    try { execSync('command -v ' + t, { stdio: 'pipe' }); hasil[t] = 'OK'; }
    catch (_) { hasil[t] = 'MISSING'; }
  }
  try { execSync('python3 -c "import PIL"', { stdio: 'pipe' }); hasil.Pillow = 'OK'; }
  catch (_) { hasil.Pillow = 'MISSING'; }
  console.log('TOOLS: tesseract=' + hasil.tesseract + ' zbarimg=' + hasil.zbarimg + ' gs=' + hasil.gs + ' python3=' + hasil.python3 + ' Pillow=' + hasil.Pillow);
  return hasil;
}
const TOOLS = cekTools();

const bot = new TelegramBot(TOKEN, { polling: true });

const mode = {}; // chatId -> mode aktif
const antrianScan = {}; // chatId -> [file foto] (buat pdf multi halaman)
const teksTerakhir = {}; // chatId -> teks hasil ocr (buat tombol jadiin excel)
const antrianGabung = {}; // chatId -> [file pdf] (buat gabung pdf)
const ktpDepan = {}; // chatId -> file foto ktp depan
const ttdPdf = {}; // chatId -> file pdf yang mau ditandatanganin
const aturPdf = {}; // chatId -> file pdf yang mau diatur halamannya
const filterFotoFile = {}; // chatId -> file foto yang mau difilter
const terjemahTarget = {}; // chatId -> 'en' | 'id'
const tunggu = {}; // chatId -> { aksi: 'watermark'|'password'|'hapus'|'countcam', file, data }

function tmpDir(chatId) {
  const d = path.join(__dirname, 'tmp', String(chatId));
  fs.mkdirSync(d, { recursive: true });
  return d;
}

function bersihin(file) { try { fs.unlinkSync(file); } catch (_) {} }

// ---- menu ----
const TEKS_UTAMA = 'Haii 👋 Aku bot scanner file. Foto dokumen kamu, aku jadiin PDF / teks / QR / file kecil. Pilih kategori di bawah ya.';
const TEKS_SCAN = '📄 SCAN — pilih fiturnya:';
const TEKS_ENHANCE = '✨ ENHANCE — poles fotomu dulu:';
const TEKS_OCR = '🔤 OCR — baca & olah teks:';
const TEKS_PDF = '📑 PDF TOOLS — utak-atik PDF:';
const TEKS_AMAN = '🔒 KEAMANAN — jaga file kamu:';

const KB_UTAMA = {
  reply_markup: {
    inline_keyboard: [
      [{ text: '📄 SCAN', callback_data: 'cat_scan' }],
      [{ text: '✨ ENHANCE', callback_data: 'cat_enhance' }],
      [{ text: '🔤 OCR', callback_data: 'cat_ocr' }],
      [{ text: '📑 PDF TOOLS', callback_data: 'cat_pdf' }],
      [{ text: '🔒 KEAMANAN', callback_data: 'cat_aman' }],
    ],
  },
};
const KB_SCAN = {
  reply_markup: {
    inline_keyboard: [
      [{ text: '📄 Scan Dokumen', callback_data: 'm_scan' }],
      [{ text: '🪪 KTP/Paspor', callback_data: 'm_ktp' }],
      [{ text: '📖 Buku', callback_data: 'm_buku' }],
      [{ text: '⏰ Timestamp', callback_data: 'm_timestamp' }],
      [{ text: '🔍 Scan QR', callback_data: 'm_qr' }],
      [{ text: '🧮 CountCam', callback_data: 'm_countcam' }],
      [{ text: '⬅️ Kembali', callback_data: 'menu_utama' }],
    ],
  },
};
const KB_ENHANCE = {
  reply_markup: {
    inline_keyboard: [
      [{ text: '🎨 Filter', callback_data: 'm_filter' }],
      [{ text: '✨ Bersihin', callback_data: 'm_bersihin' }],
      [{ text: '⬅️ Kembali', callback_data: 'menu_utama' }],
    ],
  },
};
const KB_OCR = {
  reply_markup: {
    inline_keyboard: [
      [{ text: '🔤 BACA TEKS', callback_data: 'm_ocr' }],
      [{ text: '📊 Jadiin Excel', callback_data: 'm_excel' }],
      [{ text: '🤖 Rangkum Dokumen', callback_data: 'm_rangkum' }],
      [{ text: '🌐 Terjemah', callback_data: 'm_terjemah' }],
      [{ text: '⬅️ Kembali', callback_data: 'menu_utama' }],
    ],
  },
};
const KB_PDF = {
  reply_markup: {
    inline_keyboard: [
      [{ text: '🖼️ PDF jadi Gambar', callback_data: 'm_pdfgambar' }],
      [{ text: '📝 PDF jadi Teks', callback_data: 'm_pdfteks' }],
      [{ text: '🔗 Gabung PDF', callback_data: 'm_gabung' }],
      [{ text: '✂️ Pisah PDF', callback_data: 'm_pisah' }],
      [{ text: '🗜️ Kompres PDF', callback_data: 'm_kompres' }],
      [{ text: '✍️ Tanda Tangan', callback_data: 'm_tandatangan' }],
      [{ text: '💧 Watermark', callback_data: 'm_watermark' }],
      [{ text: '📑 Atur Halaman', callback_data: 'm_atur' }],
      [{ text: '⬅️ Kembali', callback_data: 'menu_utama' }],
    ],
  },
};
const KB_AMAN = {
  reply_markup: {
    inline_keyboard: [
      [{ text: '🔒 Password PDF', callback_data: 'm_password' }],
      [{ text: '🕵️ Cek Keaslian', callback_data: 'm_manipulasi' }],
      [{ text: '⬅️ Kembali', callback_data: 'menu_utama' }],
    ],
  },
};

const MENU = KB_UTAMA;

const REPLY = {
  reply_markup: {
    keyboard: [
      [{ text: 'SCAN' }],
      [{ text: 'ENHANCE' }],
      [{ text: 'OCR' }],
      [{ text: 'PDF TOOLS' }],
      [{ text: 'KEAMANAN' }],
    ],
    resize_keyboard: true,
  },
};

const HELP = '📝 Panduan — GRATIS\n\n'
  + '📄 SCAN\n'
  + '• Scan Dokumen: foto dokumen (boleh banyak) → 1 PDF, pilih warna / hitam-putih.\n'
  + '• KTP/Paspor: foto depan + belakang → 1 PDF.\n'
  + '• Buku: foto halaman buku → PDF 2 halaman.\n'
  + '• Timestamp: foto ditempel tanggal & jam.\n'
  + '• Scan QR: baca QR/barcode di foto.\n'
  + '• CountCam: hitung benda di foto (AI).\n\n'
  + '✨ ENHANCE\n'
  + '• Filter: Magic Color / Grayscale / Hitam-Putih.\n'
  + '• Bersihin: kontras + ketajaman dinaikin.\n\n'
  + '🔤 OCR\n'
  + '• BACA TEKS: foto tulisan dibacain jadi teks, bisa lanjut Jadiin Excel.\n'
  + '• Jadiin Excel: dari hasil bacaan → file .xlsx.\n'
  + '• Rangkum Dokumen: ringkasan poin-poin (AI).\n'
  + '• Terjemah: Inggris ↔ Indonesia (AI).\n\n'
  + '📑 PDF TOOLS\n'
  + '• PDF jadi Gambar, PDF jadi Teks, Gabung PDF, Pisah PDF, Kompres PDF, Tanda Tangan, Watermark, Atur Halaman (putar & hapus halaman).\n\n'
  + '🔒 KEAMANAN\n'
  + '• Password PDF: kunci PDF pakai password.\n'
  + '• Cek Keaslian: cek tanda-tanda edit di foto (AI, bukan bukti forensik).\n\n'
  + 'Tips: foto yang terang dan lurus hasilnya paling bagus. Tulisan tangan susah dibaca, cetakan lebih akurat.';

const LABEL_MODE = {
  scan: 'SCAN PDF', ktp: 'KTP/PASPOR', buku: 'BUKU', timestamp: 'TIMESTAMP',
  qr: 'SCAN QR', countcam: 'COUNTCAM', filter: 'FILTER', bersihin: 'BERSIHIN',
  ocr: 'BACA TEKS', rangkum: 'RANGKUM DOKUMEN', terjemah: 'TERJEMAH',
  pdfgambar: 'PDF JADI GAMBAR', pdfteks: 'PDF JADI TEKS', gabung: 'GABUNG PDF',
  pisah: 'PISAH PDF', tandatangan: 'TANDA TANGAN', watermark: 'WATERMARK',
  atur: 'ATUR HALAMAN', password: 'PASSWORD PDF', manipulasi: 'CEK KEASLIAN',
  kompres: 'KOMPRES',
};
// mode yang inputnya file PDF (bukan foto)
const MODE_PDF = ['pdfgambar', 'pdfteks', 'gabung', 'pisah', 'tandatangan', 'watermark', 'atur', 'password'];
// mode yang inputnya foto
const MODE_FOTO = ['scan', 'ktp', 'buku', 'timestamp', 'qr', 'countcam', 'filter', 'bersihin', 'ocr', 'rangkum', 'terjemah', 'manipulasi', 'kompres'];

function tanyaMode(chatId, m, pesan) {
  mode[chatId] = m;
  if (pesan) return bot.sendMessage(chatId, pesan);
  const label = LABEL_MODE[m] || '';
  if (MODE_PDF.includes(m)) return bot.sendMessage(chatId, '📄 Kirim file PDF-nya (' + label + ').');
  return bot.sendMessage(chatId, '📷 Kirim fotonya (' + label + ').');
}

// pesan error AI: kunci kosong -> info, error lain -> log singkat + info
function aiPesanError(e) {
  if (e && e.message === 'AI_KEY_KOSONG') return 'Fitur AI-nya belum aktif, kunci API belum diisi.';
  return null;
}
function aiLogGagal(fn, e) {
  console.log('AI_FAIL ' + fn + ' ' + String((e && e.message) || e).replace(/\s+/g, ' ').slice(0, 100));
}

bot.onText(/\/start/, (msg) => {
  bot.sendMessage(msg.chat.id, TEKS_UTAMA, MENU);
  bot.sendMessage(msg.chat.id, '👇', REPLY);
});
bot.onText(/\/help/, (msg) => { bot.sendMessage(msg.chat.id, HELP, MENU); });
bot.onText(/\/scan/, (msg) => { tanyaMode(msg.chat.id, 'scan'); });
bot.onText(/\/ocr/, (msg) => { tanyaMode(msg.chat.id, 'ocr'); });
bot.onText(/\/qr/, (msg) => { tanyaMode(msg.chat.id, 'qr'); });
bot.onText(/\/kompres/, (msg) => { tanyaMode(msg.chat.id, 'kompres'); });

// teks hasil ocr bisa jadi excel ga? cek polanya dulu
function bisaJadiExcel(teks) {
  try {
    const t = parseTableText(teks);
    if (t.headers && t.rows.length) return true;
    const p = parseDataText(teks);
    return p.rows.length > 0;
  } catch (_) { return false; }
}

// urus 1 foto sesuai mode yang lagi aktif
async function prosesFoto(chatId, file, m, proc) {
  const gagal = (txt) => bot.editMessageText(txt, { chat_id: chatId, message_id: proc.message_id }).catch(() => {});
  const hapusProc = () => bot.deleteMessage(chatId, proc.message_id).catch(() => {});

  // SCAN: fotonya ditampung dulu, pdf dibikin pas user pencet SELESAI
  if (m === 'scan') {
    (antrianScan[chatId] = antrianScan[chatId] || []).push(file);
    const n = antrianScan[chatId].length;
    return bot.editMessageText('Foto ke-' + n + ' masuk. Kirim lagi kalo masih ada, atau pencet SELESAI buat jadiin PDF.', {
      chat_id: chatId, message_id: proc.message_id,
      reply_markup: { inline_keyboard: [[{ text: '✅ SELESAI & BUAT PDF', callback_data: 'scan_selesai' }], [{ text: '❌ BATAL', callback_data: 'scan_batal' }]] },
    });
  }

  // KTP: foto ke-1 depan, foto ke-2 belakang -> 1 pdf
  if (m === 'ktp') {
    if (!ktpDepan[chatId]) {
      ktpDepan[chatId] = file;
      return bot.editMessageText('Foto depan masuk ✅ Sekarang kirim foto belakangnya.', {
        chat_id: chatId, message_id: proc.message_id,
      });
    }
    const depan = ktpDepan[chatId];
    delete ktpDepan[chatId];
    try {
      const keluar = path.join(tmpDir(chatId), 'ktp-' + Date.now() + '.pdf');
      await ktpJadiPdf(depan, file, keluar);
      await bot.sendDocument(chatId, keluar, { caption: '🪪 KTP kamu (depan+belakang, 1 halaman)' });
      bersihin(depan); bersihin(file); bersihin(keluar);
      await hapusProc();
      console.log('KTP_OK chat=' + chatId);
    } catch (e) {
      console.log('KTP_FAIL chat=' + chatId + ' err=' + e.message);
      bersihin(depan); bersihin(file);
      await gagal('❌ Gagal bikin PDF KTP. Coba foto lain.');
    }
    return;
  }

  // BUKU: foto halaman buku -> pdf 2 halaman
  if (m === 'buku') {
    try {
      const keluar = path.join(tmpDir(chatId), 'buku-' + Date.now() + '.pdf');
      await bukuJadiPdf(file, keluar);
      await bot.sendDocument(chatId, keluar, { caption: '📖 Buku kamu (2 halaman)' });
      bersihin(file); bersihin(keluar);
      await hapusProc();
      console.log('BUKU_OK chat=' + chatId);
    } catch (e) {
      console.log('BUKU_FAIL chat=' + chatId + ' err=' + e.message);
      bersihin(file);
      await gagal('❌ Gagal bikin PDF buku. Coba foto lain.');
    }
    return;
  }

  // TIMESTAMP: tempel tanggal + jam di foto
  if (m === 'timestamp') {
    try {
      const keluar = path.join(tmpDir(chatId), 'timestamp-' + Date.now() + '.jpg');
      await timestampFoto(file, keluar);
      await bot.sendPhoto(chatId, keluar, { caption: '⏰ Udah ditempel tanggal & jam ✅' });
      bersihin(file); bersihin(keluar);
      await hapusProc();
      console.log('TIMESTAMP_OK chat=' + chatId);
    } catch (e) {
      console.log('TIMESTAMP_FAIL chat=' + chatId + ' err=' + e.message);
      bersihin(file);
      await gagal('❌ Gagal nempel timestamp. Coba foto lain.');
    }
    return;
  }

  // FILTER: simpan foto, tanya mau filter yang mana
  if (m === 'filter') {
    filterFotoFile[chatId] = file;
    await hapusProc();
    return bot.sendMessage(chatId, 'Mau filter yang mana?', {
      reply_markup: { inline_keyboard: [
        [{ text: '🎨 Magic Color', callback_data: 'filter_magic' }],
        [{ text: '⬜ Grayscale', callback_data: 'filter_gray' }],
        [{ text: '⬛ Hitam-Putih', callback_data: 'filter_bw' }],
      ] },
    });
  }

  // BERSIHIN: kontras + ketajaman
  if (m === 'bersihin') {
    try {
      const keluar = path.join(tmpDir(chatId), 'bersih-' + Date.now() + '.jpg');
      await bersihinFoto(file, keluar);
      await bot.sendPhoto(chatId, keluar, { caption: '✨ Udah dibersihin ✅' });
      bersihin(file); bersihin(keluar);
      await hapusProc();
      console.log('BERSIHIN_OK chat=' + chatId);
    } catch (e) {
      console.log('BERSIHIN_FAIL chat=' + chatId + ' err=' + e.message);
      bersihin(file);
      await gagal('❌ Gagal bersihin foto. Coba foto lain.');
    }
    return;
  }

  // OCR: bacain teksnya
  if (m === 'ocr') {
    try {
      const teks = await bacaTeks(file);
      bersihin(file);
      await hapusProc();
      if (!teks) return bot.sendMessage(chatId, 'Teksnya ga kebaca. Coba foto yang lebih terang dan lurus ya.');
      teksTerakhir[chatId] = teks;
      let kirim = teks;
      if (teks.length > 3500) kirim = teks.slice(0, 3500) + '\n…(kepotong, lengkapnya di file txt)';
      const tombol = bisaJadiExcel(teks)
        ? { reply_markup: { inline_keyboard: [[{ text: '📊 Jadiin Excel', callback_data: 'ocr_excel' }]] } }
        : undefined;
      if (teks.length > 3500) {
        const txtFile = path.join(tmpDir(chatId), 'hasil-bacaan.txt');
        fs.writeFileSync(txtFile, teks);
        await bot.sendDocument(chatId, txtFile);
        bersihin(txtFile);
      }
      await bot.sendMessage(chatId, '📝 Hasil bacaan:\n\n' + kirim, tombol);
      console.log('OCR_OK chat=' + chatId + ' len=' + teks.length);
    } catch (e) {
      console.log('OCR_FAIL chat=' + chatId + ' err=' + e.message);
      bersihin(file);
      await gagal('❌ Gagal baca teks. Coba foto lain.');
    }
    return;
  }

  // RANGKUM: baca teks -> rangkum pakai AI
  if (m === 'rangkum') {
    try {
      const teks = await bacaTeks(file);
      bersihin(file);
      if (!teks) { await hapusProc(); return bot.sendMessage(chatId, 'Teksnya ga kebaca. Coba foto yang lebih terang dan lurus ya.'); }
      teksTerakhir[chatId] = teks;
      const hasil = await rangkumTeks(teks);
      await hapusProc();
      await bot.sendMessage(chatId, '🤖 Ringkasan:\n\n' + hasil);
      console.log('RANGKUM_OK chat=' + chatId + ' len=' + teks.length);
    } catch (e) {
      bersihin(file);
      const kunciKosong = aiPesanError(e);
      if (kunciKosong) return gagal(kunciKosong);
      aiLogGagal('rangkumTeks', e);
      await gagal('AI-nya lagi error, coba lagi bentar ya.');
    }
    return;
  }

  // TERJEMAH: baca teks -> terjemah pakai AI
  if (m === 'terjemah') {
    try {
      const teks = await bacaTeks(file);
      bersihin(file);
      if (!teks) { await hapusProc(); return bot.sendMessage(chatId, 'Teksnya ga kebaca. Coba foto yang lebih terang dan lurus ya.'); }
      teksTerakhir[chatId] = teks;
      const target = terjemahTarget[chatId] || 'en';
      const hasil = await terjemahTeks(teks, target);
      await hapusProc();
      await bot.sendMessage(chatId, '🌐 Hasil terjemahan (ke ' + (target === 'en' ? 'Inggris' : 'Indonesia') + '):\n\n' + hasil);
      console.log('TERJEMAH_OK chat=' + chatId + ' target=' + target);
    } catch (e) {
      bersihin(file);
      const kunciKosong = aiPesanError(e);
      if (kunciKosong) return gagal(kunciKosong);
      aiLogGagal('terjemahTeks', e);
      await gagal('AI-nya lagi error, coba lagi bentar ya.');
    }
    return;
  }

  // COUNTCAM: simpan foto, tanya mau hitung apa
  if (m === 'countcam') {
    tunggu[chatId] = { aksi: 'countcam', file };
    await hapusProc();
    return bot.sendMessage(chatId, 'Mau hitung apa? Tulis namanya (contoh: pipa).');
  }

  // MANIPULASI: cek tanda-tanda edit pakai AI
  if (m === 'manipulasi') {
    try {
      const hasil = await cekKeaslian(file);
      bersihin(file);
      await hapusProc();
      await bot.sendMessage(chatId, '🕵️ Hasil cek:\n\n' + hasil + '\n\n⚠️ ini penilaian AI, bukan bukti forensik');
      console.log('MANIPULASI_OK chat=' + chatId);
    } catch (e) {
      bersihin(file);
      const kunciKosong = aiPesanError(e);
      if (kunciKosong) return gagal(kunciKosong);
      aiLogGagal('cekKeaslian', e);
      await gagal('AI-nya lagi error, coba lagi bentar ya.');
    }
    return;
  }

  // QR: bacain kodenya
  if (m === 'qr') {
    try {
      const kode = await bacaKode(file);
      bersihin(file);
      await hapusProc();
      if (!kode.length) return bot.sendMessage(chatId, 'Ga nemu kode QR/barcode di fotonya. Coba foto yang lebih deket dan fokus ya.');
      await bot.sendMessage(chatId, '🔍 Ketemu ' + kode.length + ' kode:\n\n' + kode.join('\n'));
      console.log('QR_OK chat=' + chatId + ' n=' + kode.length);
    } catch (e) {
      console.log('QR_FAIL chat=' + chatId + ' err=' + e.message);
      bersihin(file);
      await gagal('❌ Gagal baca kode. Coba foto lain.');
    }
    return;
  }

  // KOMPRES: foto dikecilin
  if (m === 'kompres') {
    try {
      const keluar = path.join(tmpDir(chatId), 'kecil-' + Date.now() + '.jpg');
      await kecilinFoto(file, keluar);
      const a = ukuran(file), b = ukuran(keluar);
      await bot.sendDocument(chatId, keluar, { caption: 'Dari ' + bagusinUkuran(a) + ' jadi ' + bagusinUkuran(b) + ' ✅' });
      bersihin(file); bersihin(keluar);
      await hapusProc();
      console.log('KOMPRES_OK chat=' + chatId + ' ' + a + '->' + b);
    } catch (e) {
      console.log('KOMPRES_FAIL chat=' + chatId + ' err=' + e.message);
      bersihin(file);
      await gagal('❌ Gagal ngecilin. Coba foto lain.');
    }
    return;
  }

  // TANDA TANGAN: foto ini tanda tangannya, pdf-nya udah disimpan di ttdPdf
  if (m === 'tandatangan') {
    const pdf = ttdPdf[chatId];
    if (!pdf) {
      bersihin(file);
      await hapusProc();
      return bot.sendMessage(chatId, 'Kirim file PDF-nya dulu, baru foto tanda tangannya.');
    }
    try {
      const keluar = path.join(tmpDir(chatId), 'ttd-' + Date.now() + '.pdf');
      await tandaTanganPdf(pdf, file, keluar, tmpDir(chatId));
      await bot.sendDocument(chatId, keluar, { caption: '✍️ PDF udah ditandatanganin ✅' });
      bersihin(pdf); bersihin(file); bersihin(keluar);
      delete ttdPdf[chatId];
      await hapusProc();
      console.log('TTD_OK chat=' + chatId);
    } catch (e) {
      console.log('TTD_FAIL chat=' + chatId + ' err=' + e.message);
      bersihin(file);
      await gagal('❌ Gagal nempel tanda tangan. Coba foto lain.');
    }
    return;
  }

  await hapusProc();
  return bot.sendMessage(chatId, 'Mode-nya ga dikenal, pilih menu lagi ya.', MENU);
}

bot.on('photo', async (msg) => {
  const chatId = msg.chat.id;
  const m = mode[chatId];
  if (!m) return bot.sendMessage(chatId, 'Pilih dulu mau ngapain di menu ya.', MENU);
  // mode pdf (kecuali tandatangan yang udah ada pdf-nya) butuh file PDF, bukan foto
  if (MODE_PDF.includes(m) && !(m === 'tandatangan' && ttdPdf[chatId])) {
    return bot.sendMessage(chatId, 'Mode ini butuh file PDF, bukan foto. Kirim file PDF-nya ya.');
  }
  const foto = msg.photo[msg.photo.length - 1];
  const proc = await bot.sendMessage(chatId, '⏳ bentar ya…');
  try {
    const file = await bot.downloadFile(foto.file_id, tmpDir(chatId));
    await prosesFoto(chatId, file, m, proc);
  } catch (e) {
    console.log('FOTO_FAIL chat=' + chatId + ' err=' + e.message);
    await bot.editMessageText('❌ Gagal ambil foto. Coba kirim ulang.', { chat_id: chatId, message_id: proc.message_id }).catch(() => {});
  }
});

// urus 1 file pdf sesuai mode yang lagi aktif
async function prosesPdf(chatId, file, m, proc) {
  const editProc = (txt, extra) => bot.editMessageText(txt, { chat_id: chatId, message_id: proc.message_id, ...(extra || {}) }).catch(() => {});
  const hapusProc = () => bot.deleteMessage(chatId, proc.message_id).catch(() => {});

  // KOMPRES PDF
  if (m === 'kompres') {
    try {
      const keluar = path.join(tmpDir(chatId), 'kecil-' + Date.now() + '.pdf');
      await kecilinPdf(file, keluar);
      const a = ukuran(file), b = ukuran(keluar);
      await bot.sendDocument(chatId, keluar, { caption: 'Dari ' + bagusinUkuran(a) + ' jadi ' + bagusinUkuran(b) + ' ✅' });
      bersihin(file); bersihin(keluar);
      await hapusProc();
      console.log('KOMPRES_PDF_OK chat=' + chatId + ' ' + a + '->' + b);
    } catch (e) {
      console.log('KOMPRES_PDF_FAIL chat=' + chatId + ' err=' + e.message);
      bersihin(file);
      await editProc('❌ Gagal ngecilin PDF. Coba file lain.');
    }
    return;
  }

  // PDF JADI GAMBAR: tiap halaman jadi foto (maks 10)
  if (m === 'pdfgambar') {
    try {
      const dir = path.join(tmpDir(chatId), 'gambar-' + Date.now());
      const gambar = await pdfJadiGambar(file, dir);
      await hapusProc();
      const kirim = gambar.slice(0, 10);
      for (const g of kirim) { await bot.sendPhoto(chatId, g); }
      if (gambar.length > 10) await bot.sendMessage(chatId, 'cuma 10 halaman pertama yang dikirim (total ' + gambar.length + ' halaman).');
      gambar.forEach(bersihin); bersihin(file);
      console.log('PDFGAMBAR_OK chat=' + chatId + ' n=' + gambar.length);
    } catch (e) {
      console.log('PDFGAMBAR_FAIL chat=' + chatId + ' err=' + e.message);
      bersihin(file);
      await editProc('❌ Gagal ubah PDF jadi gambar. Coba file lain.');
    }
    return;
  }

  // PDF JADI TEKS: ocr tiap halaman
  if (m === 'pdfteks') {
    try {
      const teks = await pdfJadiTeks(file, tmpDir(chatId));
      bersihin(file);
      await hapusProc();
      if (!teks.trim()) return bot.sendMessage(chatId, 'Teksnya ga kebaca dari PDF ini. Coba PDF lain ya.');
      let kirim = teks;
      if (teks.length > 3500) kirim = teks.slice(0, 3500) + '\n…(kepotong, lengkapnya di file txt)';
      if (teks.length > 3500) {
        const txtFile = path.join(tmpDir(chatId), 'hasil-bacaan.txt');
        fs.writeFileSync(txtFile, teks);
        await bot.sendDocument(chatId, txtFile);
        bersihin(txtFile);
      }
      await bot.sendMessage(chatId, '📝 Hasil bacaan:\n\n' + kirim);
      console.log('PDFTEKS_OK chat=' + chatId + ' len=' + teks.length);
    } catch (e) {
      console.log('PDFTEKS_FAIL chat=' + chatId + ' err=' + e.message);
      bersihin(file);
      await editProc('❌ Gagal baca teks PDF. Coba file lain.');
    }
    return;
  }

  // GABUNG PDF: tampung dulu, gabung pas pencet SELESAI
  if (m === 'gabung') {
    (antrianGabung[chatId] = antrianGabung[chatId] || []).push(file);
    const n = antrianGabung[chatId].length;
    return editProc('PDF ke-' + n + ' masuk, kirim lagi atau SELESAI.', {
      reply_markup: { inline_keyboard: [[{ text: '✅ SELESAI & GABUNG', callback_data: 'gabung_selesai' }], [{ text: '❌ BATAL', callback_data: 'gabung_batal' }]] },
    });
  }

  // PISAH PDF: tiap halaman jadi file pdf sendiri (maks 10)
  if (m === 'pisah') {
    try {
      const dir = path.join(tmpDir(chatId), 'pisah-' + Date.now());
      const hasil = await pisahPdf(file, dir);
      await hapusProc();
      const kirim = hasil.slice(0, 10);
      for (const h of kirim) { await bot.sendDocument(chatId, h); }
      if (hasil.length > 10) await bot.sendMessage(chatId, 'cuma 10 halaman pertama yang dikirim (total ' + hasil.length + ' halaman).');
      hasil.forEach(bersihin); bersihin(file);
      console.log('PISAH_OK chat=' + chatId + ' n=' + hasil.length);
    } catch (e) {
      console.log('PISAH_FAIL chat=' + chatId + ' err=' + e.message);
      bersihin(file);
      await editProc('❌ Gagal misah PDF. Coba file lain.');
    }
    return;
  }

  // TANDA TANGAN: simpan pdf, minta foto tanda tangan
  if (m === 'tandatangan') {
    ttdPdf[chatId] = file;
    return editProc('PDF masuk ✅ Sekarang kirim foto tanda tangan kamu.');
  }

  // WATERMARK: simpan pdf, minta teks watermark
  if (m === 'watermark') {
    tunggu[chatId] = { aksi: 'watermark', file };
    return editProc('PDF masuk ✅ Tulis teks watermarknya.');
  }

  // ATUR HALAMAN: simpan pdf, tanya putar / hapus
  if (m === 'atur') {
    try {
      const n = await hitungHalaman(file);
      aturPdf[chatId] = file;
      return editProc('PDF masuk (' + n + ' halaman). Mau diapain?', {
        reply_markup: { inline_keyboard: [[{ text: '🔄 Putar 90°', callback_data: 'atur_putar' }], [{ text: '🗑️ Hapus Halaman', callback_data: 'atur_hapus' }]] },
      });
    } catch (e) {
      console.log('ATUR_FAIL chat=' + chatId + ' err=' + e.message);
      bersihin(file);
      return editProc('❌ Gagal baca PDF. Coba file lain.');
    }
  }

  // PASSWORD: simpan pdf, minta password
  if (m === 'password') {
    tunggu[chatId] = { aksi: 'password', file };
    return editProc('PDF masuk ✅ Tulis passwordnya (nanti buat buka PDF).');
  }

  bersihin(file);
  await hapusProc();
  return bot.sendMessage(chatId, 'Mode-nya ga dikenal, pilih menu lagi ya.', MENU);
}

bot.on('document', async (msg) => {
  const chatId = msg.chat.id;
  const doc = msg.document;
  if (!doc) return;
  // dokumen gambar (kirim sebagai file) -> anggap aja foto biasa
  if (doc.mime_type && doc.mime_type.startsWith('image/')) {
    const m = mode[chatId];
    if (!m) return bot.sendMessage(chatId, 'Pilih dulu mau ngapain di menu ya.', MENU);
    if (MODE_PDF.includes(m) && !(m === 'tandatangan' && ttdPdf[chatId])) {
      return bot.sendMessage(chatId, 'Mode ini butuh file PDF, bukan foto. Kirim file PDF-nya ya.');
    }
    const proc = await bot.sendMessage(chatId, '⏳ bentar ya…');
    try {
      const file = await bot.downloadFile(doc.file_id, tmpDir(chatId));
      await prosesFoto(chatId, file, m, proc);
    } catch (e) {
      await bot.editMessageText('❌ Gagal ambil file. Coba kirim ulang.', { chat_id: chatId, message_id: proc.message_id }).catch(() => {});
    }
    return;
  }
  // file pdf
  if (doc.mime_type === 'application/pdf') {
    const m = mode[chatId];
    if (!m) return bot.sendMessage(chatId, 'Pilih dulu mau ngapain di menu ya.', MENU);
    if (MODE_FOTO.includes(m) && m !== 'kompres') {
      return bot.sendMessage(chatId, 'Mode ini butuh foto, bukan PDF. Kirim fotonya ya.');
    }
    const proc = await bot.sendMessage(chatId, '⏳ bentar ya…');
    try {
      const file = await bot.downloadFile(doc.file_id, tmpDir(chatId));
      await prosesPdf(chatId, file, m, proc);
    } catch (e) {
      console.log('PDF_FAIL chat=' + chatId + ' err=' + e.message);
      await bot.editMessageText('❌ Gagal ambil file. Coba kirim ulang.', { chat_id: chatId, message_id: proc.message_id }).catch(() => {});
    }
    return;
  }
  bot.sendMessage(chatId, 'Yang bisa diproses itu foto atau file PDF ya.');
});

// teks biasa: tombol reply keyboard, lalu tunggu[], sisanya default
bot.on('message', async (msg) => {
  if (!msg.text || msg.text.startsWith('/')) return;
  const chatId = msg.chat.id;
  const text = msg.text.trim();
  // reply keyboard -> buka submenu (pesan baru)
  if (text === 'SCAN') return bot.sendMessage(chatId, TEKS_SCAN, KB_SCAN);
  if (text === 'ENHANCE') return bot.sendMessage(chatId, TEKS_ENHANCE, KB_ENHANCE);
  if (text === 'OCR') return bot.sendMessage(chatId, TEKS_OCR, KB_OCR);
  if (text === 'PDF TOOLS') return bot.sendMessage(chatId, TEKS_PDF, KB_PDF);
  if (text === 'KEAMANAN') return bot.sendMessage(chatId, TEKS_AMAN, KB_AMAN);
  // alias keyboard lama
  if (text === 'SCAN PDF') return tanyaMode(chatId, 'scan');
  if (text === 'BACA TEKS') return tanyaMode(chatId, 'ocr');
  if (text === 'SCAN QR') return tanyaMode(chatId, 'qr');
  if (text === 'KOMPRES') return tanyaMode(chatId, 'kompres');

  // lagi nunggu jawaban teks (watermark / password / hapus / countcam)
  const t = tunggu[chatId];
  if (t) {
    if (t.aksi === 'watermark') {
      const file = t.file;
      delete tunggu[chatId];
      try {
        const keluar = path.join(tmpDir(chatId), 'wm-' + Date.now() + '.pdf');
        await watermarkPdf(file, keluar, text, tmpDir(chatId));
        await bot.sendDocument(chatId, keluar, { caption: '💧 PDF udah di-watermark ✅' });
        bersihin(file); bersihin(keluar);
        console.log('WATERMARK_OK chat=' + chatId);
      } catch (e) {
        console.log('WATERMARK_FAIL chat=' + chatId + ' err=' + e.message);
        bersihin(file);
        await bot.sendMessage(chatId, '❌ Gagal ngasih watermark. Coba lagi ya.');
      }
      return;
    }
    if (t.aksi === 'password') {
      const file = t.file;
      delete tunggu[chatId];
      try {
        const keluar = path.join(tmpDir(chatId), 'kunci-' + Date.now() + '.pdf');
        await passwordPdf(file, keluar, text);
        await bot.sendDocument(chatId, keluar, { caption: '🔒 PDF udah dikunci. Passwordnya yang barusan kamu tulis.' });
        bersihin(file); bersihin(keluar);
        console.log('PASSWORD_OK chat=' + chatId);
      } catch (e) {
        console.log('PASSWORD_FAIL chat=' + chatId);
        bersihin(file);
        await bot.sendMessage(chatId, '❌ Gagal ngunci PDF. Coba file lain.');
      }
      return;
    }
    if (t.aksi === 'hapus') {
      if (!/^\d+$/.test(text)) return bot.sendMessage(chatId, 'Nomornya ga valid, tulis angka aja ya (contoh: 2).');
      const nomor = parseInt(text, 10);
      const file = t.file;
      try {
        const keluar = path.join(tmpDir(chatId), 'hapus-' + Date.now() + '.pdf');
        await hapusHalamanPdf(file, keluar, nomor);
        await bot.sendDocument(chatId, keluar, { caption: '🗑️ Halaman ' + nomor + ' udah dihapus ✅' });
        bersihin(file); bersihin(keluar);
        delete tunggu[chatId];
        delete aturPdf[chatId];
        console.log('HAPUS_OK chat=' + chatId + ' nomor=' + nomor);
      } catch (e) {
        console.log('HAPUS_FAIL chat=' + chatId + ' err=' + e.message);
        await bot.sendMessage(chatId, 'Nomor halaman ga ada, coba angka lain ya.');
      }
      return;
    }
    if (t.aksi === 'countcam') {
      const file = t.file;
      delete tunggu[chatId];
      try {
        const hasil = await hitungObjek(file, text);
        bersihin(file);
        await bot.sendMessage(chatId, '🧮 ' + hasil);
        console.log('COUNTCAM_OK chat=' + chatId);
      } catch (e) {
        bersihin(file);
        const kunciKosong = aiPesanError(e);
        if (kunciKosong) return bot.sendMessage(chatId, kunciKosong);
        aiLogGagal('hitungObjek', e);
        await bot.sendMessage(chatId, 'AI-nya lagi error, coba lagi bentar ya.');
      }
      return;
    }
  }

  bot.sendMessage(chatId, 'Kirim foto dulu, atau pencet tombol di bawah.', MENU);
});

// bikin pdf dari foto-foto yang udah dikumpulin
async function bikinPdf(chatId, mode) {
  const daftar = antrianScan[chatId] || [];
  if (!daftar.length) return bot.sendMessage(chatId, 'Belum ada foto yang masuk. Kirim fotonya dulu ya.');
  delete antrianScan[chatId];
  const proc = await bot.sendMessage(chatId, '⏳ lagi dibikin PDF…');
  try {
    const keluar = path.join(tmpDir(chatId), 'scan-' + Date.now() + '.pdf');
    await fotoJadiPdf(daftar, keluar, mode);
    await bot.sendDocument(chatId, keluar, { caption: '📄 Scan kamu (' + daftar.length + ' halaman, ' + (mode === 'warna' ? 'berwarna' : 'hitam-putih') + ')' });
    daftar.forEach(bersihin); bersihin(keluar);
    await bot.deleteMessage(chatId, proc.message_id).catch(() => {});
    console.log('SCAN_OK chat=' + chatId + ' halaman=' + daftar.length + ' mode=' + mode);
  } catch (e) {
    console.log('SCAN_FAIL chat=' + chatId + ' err=' + e.message);
    daftar.forEach(bersihin);
    await bot.editMessageText('❌ Gagal bikin PDF. Coba foto lain.', { chat_id: chatId, message_id: proc.message_id }).catch(() => {});
  }
}

// gabung pdf dari antrean
async function bikinGabung(chatId) {
  const daftar = antrianGabung[chatId] || [];
  if (!daftar.length) return bot.sendMessage(chatId, 'Belum ada PDF yang masuk. Kirim PDF-nya dulu ya.');
  delete antrianGabung[chatId];
  const proc = await bot.sendMessage(chatId, '⏳ lagi digabung…');
  try {
    const keluar = path.join(tmpDir(chatId), 'gabung-' + Date.now() + '.pdf');
    await gabungPdf(daftar, keluar);
    let halaman = '';
    try { halaman = ', ' + (await hitungHalaman(keluar)) + ' halaman'; } catch (_) {}
    await bot.sendDocument(chatId, keluar, { caption: '🔗 PDF gabungan (' + daftar.length + ' file' + halaman + ')' });
    daftar.forEach(bersihin); bersihin(keluar);
    await bot.deleteMessage(chatId, proc.message_id).catch(() => {});
    console.log('GABUNG_OK chat=' + chatId + ' file=' + daftar.length);
  } catch (e) {
    console.log('GABUNG_FAIL chat=' + chatId + ' err=' + e.message);
    daftar.forEach(bersihin);
    await bot.editMessageText('❌ Gagal gabung PDF. Coba file lain.', { chat_id: chatId, message_id: proc.message_id }).catch(() => {});
  }
}

bot.on('callback_query', async (q) => {
  const chatId = q.message.chat.id;
  const data = q.data || '';
  try { await bot.answerCallbackQuery(q.id); } catch (e) {}
  const editMenu = (teks, kb) => bot.editMessageText(teks, {
    chat_id: chatId, message_id: q.message.message_id, ...kb,
  }).catch(() => bot.sendMessage(chatId, teks, kb));

  // kategori -> submenu
  if (data === 'cat_scan') return editMenu(TEKS_SCAN, KB_SCAN);
  if (data === 'cat_enhance') return editMenu(TEKS_ENHANCE, KB_ENHANCE);
  if (data === 'cat_ocr') return editMenu(TEKS_OCR, KB_OCR);
  if (data === 'cat_pdf') return editMenu(TEKS_PDF, KB_PDF);
  if (data === 'cat_aman') return editMenu(TEKS_AMAN, KB_AMAN);
  if (data === 'menu_utama') return editMenu(TEKS_UTAMA, KB_UTAMA);

  // fitur scan
  if (data === 'm_scan') return tanyaMode(chatId, 'scan');
  if (data === 'm_ktp') return tanyaMode(chatId, 'ktp');
  if (data === 'm_buku') return tanyaMode(chatId, 'buku');
  if (data === 'm_timestamp') return tanyaMode(chatId, 'timestamp');
  if (data === 'm_qr') return tanyaMode(chatId, 'qr');
  if (data === 'm_countcam') return tanyaMode(chatId, 'countcam');
  // fitur enhance
  if (data === 'm_filter') return tanyaMode(chatId, 'filter');
  if (data === 'm_bersihin') return tanyaMode(chatId, 'bersihin');
  // fitur ocr
  if (data === 'm_ocr') return tanyaMode(chatId, 'ocr');
  if (data === 'm_excel') {
    mode[chatId] = 'ocr';
    return bot.sendMessage(chatId, '📷 Kirim fotonya, nanti abis dibaca muncul tombol 📊 Jadiin Excel.');
  }
  if (data === 'm_rangkum') return tanyaMode(chatId, 'rangkum');
  if (data === 'm_terjemah') {
    return bot.editMessageText('Mau diterjemahin ke bahasa apa?', {
      chat_id: chatId, message_id: q.message.message_id,
      reply_markup: { inline_keyboard: [[{ text: '🇬🇧 Inggris', callback_data: 'terjemah_en' }], [{ text: '🇮🇩 Indonesia', callback_data: 'terjemah_id' }]] },
    }).catch(() => {});
  }
  if (data === 'terjemah_en' || data === 'terjemah_id') {
    terjemahTarget[chatId] = data === 'terjemah_en' ? 'en' : 'id';
    return tanyaMode(chatId, 'terjemah');
  }
  // fitur pdf tools
  if (data === 'm_pdfgambar') return tanyaMode(chatId, 'pdfgambar');
  if (data === 'm_pdfteks') return tanyaMode(chatId, 'pdfteks');
  if (data === 'm_gabung') return tanyaMode(chatId, 'gabung', '📄 Kirim file PDF-nya satu-satu (GABUNG PDF). Nanti pencet SELESAI kalau udah semua.');
  if (data === 'm_pisah') return tanyaMode(chatId, 'pisah');
  if (data === 'm_kompres') return tanyaMode(chatId, 'kompres');
  if (data === 'm_tandatangan') return tanyaMode(chatId, 'tandatangan');
  if (data === 'm_watermark') return tanyaMode(chatId, 'watermark');
  if (data === 'm_atur') return tanyaMode(chatId, 'atur');
  // fitur keamanan
  if (data === 'm_password') return tanyaMode(chatId, 'password');
  if (data === 'm_manipulasi') return tanyaMode(chatId, 'manipulasi');

  // filter: pilih jenis filter
  if (data === 'filter_magic' || data === 'filter_gray' || data === 'filter_bw') {
    const file = filterFotoFile[chatId];
    if (!file) return bot.sendMessage(chatId, 'Fotonya udah ga ada, kirim ulang ya.');
    const fmode = data === 'filter_magic' ? 'magic' : data === 'filter_gray' ? 'gray' : 'bw';
    try {
      const keluar = path.join(tmpDir(chatId), 'filter-' + Date.now() + '.jpg');
      await filterFoto(file, keluar, fmode);
      await bot.sendPhoto(chatId, keluar, { caption: '🎨 Hasil filter ✅' });
      bersihin(file); bersihin(keluar);
      delete filterFotoFile[chatId];
      await bot.deleteMessage(chatId, q.message.message_id).catch(() => {});
      console.log('FILTER_OK chat=' + chatId + ' mode=' + fmode);
    } catch (e) {
      console.log('FILTER_FAIL chat=' + chatId + ' err=' + e.message);
      await bot.sendMessage(chatId, '❌ Gagal nge-filter. Coba foto lain.');
    }
    return;
  }

  // gabung pdf: selesai / batal
  if (data === 'gabung_selesai') return bikinGabung(chatId);
  if (data === 'gabung_batal') {
    (antrianGabung[chatId] || []).forEach(bersihin);
    delete antrianGabung[chatId];
    return bot.sendMessage(chatId, 'Dibatalin, PDF-nya udah dihapus.');
  }

  // atur halaman: putar / hapus
  if (data === 'atur_putar') {
    const file = aturPdf[chatId];
    if (!file) return bot.sendMessage(chatId, 'PDF-nya udah ga ada, kirim ulang ya.');
    try {
      const keluar = path.join(tmpDir(chatId), 'putar-' + Date.now() + '.pdf');
      await putarPdf(file, keluar, tmpDir(chatId));
      await bot.sendDocument(chatId, keluar, { caption: '🔄 PDF udah diputar 90° ✅' });
      bersihin(file); bersihin(keluar);
      delete aturPdf[chatId];
      console.log('PUTAR_OK chat=' + chatId);
    } catch (e) {
      console.log('PUTAR_FAIL chat=' + chatId + ' err=' + e.message);
      await bot.sendMessage(chatId, '❌ Gagal muter PDF. Coba file lain.');
    }
    return;
  }
  if (data === 'atur_hapus') {
    const file = aturPdf[chatId];
    if (!file) return bot.sendMessage(chatId, 'PDF-nya udah ga ada, kirim ulang ya.');
    tunggu[chatId] = { aksi: 'hapus', file };
    return bot.sendMessage(chatId, 'Nomor halaman berapa yang mau dihapus? (contoh: 2)');
  }

  // scan lama: batal / selesai / warna / bw
  if (data === 'scan_batal') {
    (antrianScan[chatId] || []).forEach(bersihin);
    delete antrianScan[chatId];
    return bot.sendMessage(chatId, 'Dibatalin, fotonya udah dihapus.');
  }
  if (data === 'scan_selesai') {
    const daftar = antrianScan[chatId] || [];
    if (!daftar.length) return bot.sendMessage(chatId, 'Belum ada foto yang masuk. Kirim fotonya dulu ya.');
    // tanya dulu mau yang berwarna atau hitam-putih
    return bot.editMessageText('Mau PDF-nya yang mana?', {
      chat_id: chatId, message_id: q.message.message_id,
      reply_markup: { inline_keyboard: [[{ text: '📄 Berwarna', callback_data: 'scan_pdf_warna' }], [{ text: '⬛ Hitam-Putih', callback_data: 'scan_pdf_bw' }]] },
    });
  }
  if (data === 'scan_pdf_warna' || data === 'scan_pdf_bw') {
    return bikinPdf(chatId, data === 'scan_pdf_warna' ? 'warna' : 'bw');
  }

  // ocr -> excel
  if (data === 'ocr_excel') {
    const teks = teksTerakhir[chatId];
    if (!teks) return bot.sendMessage(chatId, 'Teksnya udah ga ada, kirim ulang fotonya ya.');
    try {
      const t = parseTableText(teks);
      let buf, nama;
      if (t.headers && t.rows.length) {
        buf = await buildTableXlsx(t.headers, t.rows, t.stats);
        nama = 'hasil-scan-tabel.xlsx';
      } else {
        const p = parseDataText(teks);
        if (!p.rows.length) return bot.sendMessage(chatId, 'Teksnya ga ada pola yang bisa dijadiin Excel.');
        buf = await buildXlsx(p.rows, p.stats);
        nama = 'hasil-scan.xlsx';
      }
      await bot.sendDocument(chatId, buf, { filename: nama });
      console.log('OCR_EXCEL_OK chat=' + chatId);
    } catch (e) {
      console.log('OCR_EXCEL_FAIL chat=' + chatId + ' err=' + e.message);
      await bot.sendMessage(chatId, '❌ Gagal bikin Excel. Coba foto lain.');
    }
    return;
  }
});

bot.on('polling_error', (e) => { console.log('polling_error:', e.message || e); });

console.log('Bot scanner jalan (polling). Owner: ' + OWNER);
