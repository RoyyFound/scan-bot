// bot scanner file - kirim foto, jadi pdf / teks / qr / file kecil
// jalan di hp (termux), semua tool lokal gratis, ga pake AI sama sekali
require('dotenv').config();
const TelegramBot = require('node-telegram-bot-api');
const fs = require('fs');
const path = require('path');
const { bacaTeks, fotoJadiPdf, bacaKode, kecilinFoto, kecilinPdf, ukuran, bagusinUkuran } = require('./scan');
const { parseDataText } = require('./parser');
const { buildXlsx } = require('./excel');
const { parseTableText, buildTableXlsx } = require('./table');

const TOKEN = process.env.BOT_TOKEN || '';
const OWNER = Number(process.env.OWNER_CHAT_ID || '6690512207');
if (!TOKEN) { console.error('BOT_TOKEN kosong di .env'); process.exit(1); }

const bot = new TelegramBot(TOKEN, { polling: true });

const mode = {}; // chatId -> scan / ocr / qr / kompres
const antrianScan = {}; // chatId -> [file foto] (buat pdf multi halaman)
const teksTerakhir = {}; // chatId -> teks hasil ocr (buat tombol jadiin excel)

function tmpDir(chatId) {
  const d = path.join(__dirname, 'tmp', String(chatId));
  fs.mkdirSync(d, { recursive: true });
  return d;
}

function bersihin(file) { try { fs.unlinkSync(file); } catch (_) {} }

const MENU = {
  reply_markup: {
    inline_keyboard: [
      [{ text: '📄 SCAN PDF', callback_data: 'm_scan' }],
      [{ text: '🔤 BACA TEKS', callback_data: 'm_ocr' }],
      [{ text: '🔍 SCAN QR', callback_data: 'm_qr' }],
      [{ text: '🗜️ KOMPRES', callback_data: 'm_kompres' }],
    ],
  },
};

const REPLY = {
  reply_markup: {
    keyboard: [
      [{ text: 'SCAN PDF' }],
      [{ text: 'BACA TEKS' }],
      [{ text: 'SCAN QR' }],
      [{ text: 'KOMPRES' }],
    ],
    resize_keyboard: true,
  },
};

const HELP = '📝 Panduan — GRATIS\n\n'
  + '📄 SCAN PDF: kirim foto dokumen (boleh banyak), terus pencet SELESAI — pilih mau yang berwarna atau hitam-putih, jadi 1 file PDF.\n'
  + '🔤 BACA TEKS: kirim foto tulisan, bot bacain teksnya. Kalo polanya rapi bisa lanjut jadi Excel.\n'
  + '🔍 SCAN QR: kirim foto kode QR/barcode, bot bacain isinya.\n'
  + '🗜️ KOMPRES: kirim foto atau file PDF, ukurannya dikecilin.\n\n'
  + 'Tips: foto yang terang dan lurus hasilnya paling bagus. Tulisan tangan susah dibaca, cetakan lebih akurat.';

function tanyaMode(chatId, m) {
  const label = { scan: 'SCAN PDF', ocr: 'BACA TEKS', qr: 'SCAN QR', kompres: 'KOMPRES' }[m] || '';
  mode[chatId] = m;
  return bot.sendMessage(chatId, '📷 Kirim fotonya (' + label + ').');
}

bot.onText(/\/start/, (msg) => {
  bot.sendMessage(msg.chat.id, 'Haii 👋 Aku bot scanner file. Foto dokumen kamu, aku jadiin PDF / teks / QR / file kecil. Pilih dulu di bawah ya.', MENU);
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
}

bot.on('photo', async (msg) => {
  const chatId = msg.chat.id;
  const m = mode[chatId];
  if (!m) return bot.sendMessage(chatId, 'Pilih dulu mau ngapain: SCAN PDF, BACA TEKS, SCAN QR, atau KOMPRES.', MENU);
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

bot.on('document', async (msg) => {
  const chatId = msg.chat.id;
  const doc = msg.document;
  if (!doc) return;
  // dokumen gambar (kirim sebagai file) -> anggap aja foto biasa
  if (doc.mime_type && doc.mime_type.startsWith('image/')) {
    const m = mode[chatId];
    if (!m) return bot.sendMessage(chatId, 'Pilih dulu mau ngapain: SCAN PDF, BACA TEKS, SCAN QR, atau KOMPRES.', MENU);
    const proc = await bot.sendMessage(chatId, '⏳ bentar ya…');
    try {
      const file = await bot.downloadFile(doc.file_id, tmpDir(chatId));
      await prosesFoto(chatId, file, m, proc);
    } catch (e) {
      await bot.editMessageText('❌ Gagal ambil file. Coba kirim ulang.', { chat_id: chatId, message_id: proc.message_id }).catch(() => {});
    }
    return;
  }
  // file pdf -> cuma bisa dikompres
  if (doc.mime_type === 'application/pdf') {
    if (mode[chatId] && mode[chatId] !== 'kompres') {
      return bot.sendMessage(chatId, 'Kamu lagi di mode ' + mode[chatId] + '. Pencet KOMPRES dulu kalo mau ngecilin PDF.');
    }
    const proc = await bot.sendMessage(chatId, '⏳ lagi dikecilin…');
    try {
      const file = await bot.downloadFile(doc.file_id, tmpDir(chatId));
      const keluar = path.join(tmpDir(chatId), 'kecil-' + Date.now() + '.pdf');
      await kecilinPdf(file, keluar);
      const a = ukuran(file), b = ukuran(keluar);
      await bot.sendDocument(chatId, keluar, { caption: 'Dari ' + bagusinUkuran(a) + ' jadi ' + bagusinUkuran(b) + ' ✅' });
      bersihin(file); bersihin(keluar);
      await bot.deleteMessage(chatId, proc.message_id).catch(() => {});
      console.log('KOMPRES_PDF_OK chat=' + chatId + ' ' + a + '->' + b);
    } catch (e) {
      console.log('KOMPRES_PDF_FAIL chat=' + chatId + ' err=' + e.message);
      await bot.editMessageText('❌ Gagal ngecilin PDF. Coba file lain.', { chat_id: chatId, message_id: proc.message_id }).catch(() => {});
    }
    return;
  }
  bot.sendMessage(chatId, 'Yang bisa diproses itu foto atau file PDF ya.');
});

bot.on('message', async (msg) => {
  if (!msg.text || msg.text.startsWith('/')) return;
  const chatId = msg.chat.id;
  const text = msg.text.trim();
  if (text === 'SCAN PDF') return tanyaMode(chatId, 'scan');
  if (text === 'BACA TEKS') return tanyaMode(chatId, 'ocr');
  if (text === 'SCAN QR') return tanyaMode(chatId, 'qr');
  if (text === 'KOMPRES') return tanyaMode(chatId, 'kompres');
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

bot.on('callback_query', async (q) => {
  const chatId = q.message.chat.id;
  const data = q.data || '';
  try { await bot.answerCallbackQuery(q.id); } catch (e) {}
  if (data === 'm_scan') return tanyaMode(chatId, 'scan');
  if (data === 'm_ocr') return tanyaMode(chatId, 'ocr');
  if (data === 'm_qr') return tanyaMode(chatId, 'qr');
  if (data === 'm_kompres') return tanyaMode(chatId, 'kompres');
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
