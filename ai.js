// ai.js - modul AI buat bot Telegram @Scannerfilebot
// Tanpa dependensi npm baru, pakai global fetch (Node 20+).
// Semua kunci dibaca dari env var SAAT fungsi dipanggil (lazy),
// supaya bot tetap start walau kunci kosong.
// Env var: CROWLLM_API_KEY, GEMINI_API_KEY.
// JANGAN hardcode kunci di sini, JANGAN log kunci / isi respons.
const fs = require('fs');
const path = require('path');

const CROWLLM_URL = 'https://crowllm.com/v1/chat/completions';
const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:generateContent';
const CROWLLM_MODEL = 'deepseek-v4.1-flash:free';
const CROWLLM_MODEL_CADANGAN = 'minimax-m3.1-flash:free';
const MAKS_HASIL = 3500; // batas aman Telegram
const MAKS_PESAN_ERROR = 150;

function potong(str, maks) {
  str = String(str == null ? '' : str);
  return str.length > maks ? str.slice(0, maks) : str;
}

// Pesan error singkat dari respons API, tanpa kunci, tanpa newline.
function pesanErrorSingkat(teks) {
  let s = String(teks || '').replace(/\s+/g, ' ').trim();
  // Buang jejak kunci kalau kebetulan ada di pesan server (jaga-jaga).
  s = s.replace(/(Bearer|api[_-]?key|key=)[^\s"'}]*/gi, '$1 ***');
  return potong(s || 'AI error', MAKS_PESAN_ERROR);
}

function fetchTimeout(url, opsi, ms) {
  const kontrol = new AbortController();
  const timer = setTimeout(() => kontrol.abort(), ms);
  return fetch(url, { ...opsi, signal: kontrol.signal })
    .finally(() => clearTimeout(timer));
}

// Ambil teks balasan CrowLLM: choices[0].message.content
function ambilIsiCrowllm(data) {
  const isi = data && data.choices && data.choices[0]
    && data.choices[0].message && data.choices[0].message.content;
  return isi ? String(isi) : '';
}

// Ambil teks balasan Gemini: candidates[0].content.parts[].text
function ambilIsiGemini(data) {
  const kandidat = data && data.candidates && data.candidates[0];
  const bagian = kandidat && kandidat.content && kandidat.content.parts;
  if (!Array.isArray(bagian)) return '';
  return bagian.map((p) => p.text || '').join('');
}

// CrowLLM (teks). modelParam cuma dipakai buat fallback sekali.
async function panggilCrowllm(pesanSistem, pesanUser, modelParam) {
  const kunci = process.env.CROWLLM_API_KEY || '';
  if (!kunci) throw new Error('AI_KEY_KOSONG');
  const model = modelParam || CROWLLM_MODEL;
  const res = await fetchTimeout(CROWLLM_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer ' + kunci,
    },
    body: JSON.stringify({
      model,
      messages: [
        { role: 'system', content: pesanSistem },
        { role: 'user', content: pesanUser },
      ],
      max_tokens: 800,
    }),
  }, 60000);
  if (!res.ok) {
    const teksErr = await res.text().catch(() => '');
    const err = new Error(pesanErrorSingkat(teksErr) || ('CrowLLM HTTP ' + res.status));
    err.status = res.status;
    err.body = teksErr;
    throw err;
  }
  const data = await res.json();
  return ambilIsiCrowllm(data);
}

// CrowLLM + fallback model sekali kalau 503 / model ga ada channel.
async function crowllmDenganFallback(pesanSistem, pesanUser) {
  try {
    return await panggilCrowllm(pesanSistem, pesanUser, CROWLLM_MODEL);
  } catch (err) {
    const badan = String(err.body || '');
    const modelBermasalah = err.status === 503
      || /no channel|model.*not|not.*found|model.*unavailable/i.test(badan);
    if (!modelBermasalah) throw err;
    return await panggilCrowllm(pesanSistem, pesanUser, CROWLLM_MODEL_CADANGAN);
  }
}

// Gemini (teks). JANGAN kirim temperature/top_p/top_k,
// JANGAN kirim thinking_budget, JANGAN thinking_level 'minimal'.
async function panggilGeminiTeks(prompt) {
  const kunci = process.env.GEMINI_API_KEY || '';
  if (!kunci) throw new Error('AI_KEY_KOSONG');
  const res = await fetchTimeout(GEMINI_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': kunci,
    },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { thinking_level: 'low' },
    }),
  }, 60000);
  if (!res.ok) {
    const teksErr = await res.text().catch(() => '');
    let pesan = teksErr;
    try {
      const j = JSON.parse(teksErr);
      if (j.error && j.error.message) pesan = j.error.message;
    } catch (_) { /* bukan JSON, pakai teks mentah */ }
    throw new Error(pesanErrorSingkat(pesan) || ('Gemini HTTP ' + res.status));
  }
  const data = await res.json();
  return ambilIsiGemini(data);
}

// Gemini (vision): prompt + gambar base64.
async function panggilGeminiVision(file, prompt) {
  const kunci = process.env.GEMINI_API_KEY || '';
  if (!kunci) throw new Error('AI_KEY_KOSONG');
  let buf;
  try {
    buf = fs.readFileSync(file);
  } catch (_) {
    throw new Error('File gambar tidak ditemukan');
  }
  const ext = path.extname(String(file)).toLowerCase();
  const mime = ext === '.png' ? 'image/png' : 'image/jpeg';
  const res = await fetchTimeout(GEMINI_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': kunci,
    },
    body: JSON.stringify({
      contents: [{
        parts: [
          { text: prompt },
          { inline_data: { mime_type: mime, data: buf.toString('base64') } },
        ],
      }],
      generationConfig: { thinking_level: 'low' },
    }),
  }, 90000);
  if (!res.ok) {
    const teksErr = await res.text().catch(() => '');
    let pesan = teksErr;
    try {
      const j = JSON.parse(teksErr);
      if (j.error && j.error.message) pesan = j.error.message;
    } catch (_) { /* bukan JSON, pakai teks mentah */ }
    throw new Error(pesanErrorSingkat(pesan) || ('Gemini HTTP ' + res.status));
  }
  const data = await res.json();
  return ambilIsiGemini(data);
}

// Jalur teks: CrowLLM dulu, kalau gagal fallback Gemini.
// Kunci dua-duanya kosong -> AI_KEY_KOSONG.
async function teksCrowllmAtauGemini(pesanSistem, pesanUser, promptGemini) {
  const adaCrowllm = Boolean(process.env.CROWLLM_API_KEY);
  const adaGemini = Boolean(process.env.GEMINI_API_KEY);
  if (!adaCrowllm && !adaGemini) throw new Error('AI_KEY_KOSONG');
  let errTerakhir = null;
  if (adaCrowllm) {
    try {
      const hasil = await crowllmDenganFallback(pesanSistem, pesanUser);
      if (hasil) return hasil;
      errTerakhir = new Error('CrowLLM tidak mengembalikan teks');
    } catch (err) {
      errTerakhir = err;
    }
  }
  if (adaGemini) {
    try {
      const hasil = await panggilGeminiTeks(promptGemini);
      if (hasil) return hasil;
      errTerakhir = new Error('Gemini tidak mengembalikan teks');
    } catch (err) {
      errTerakhir = err;
    }
  }
  throw errTerakhir || new Error('AI gagal');
}

// Ringkas teks hasil OCR jadi poin-poin penting Bahasa Indonesia.
async function rangkumTeks(teks) {
  const sistem = 'Kamu asisten yang merangkum dokumen. Jawab Bahasa Indonesia, singkat, poin-poin, tanpa basa-basi.';
  const user = 'Ringkas teks berikut jadi poin-poin penting (maksimal sekitar 1500 karakter hasil):\n\n' + teks;
  const hasil = await teksCrowllmAtauGemini(sistem, user, sistem + '\n\n' + user);
  console.log('AI_OK rangkumTeks');
  return potong(hasil.trim(), MAKS_HASIL);
}

// Terjemahkan teks. target: 'en' (ke Inggris) atau 'id' (ke Indonesia).
async function terjemahTeks(teks, target) {
  const bahasa = target === 'en' ? 'Inggris' : 'Indonesia';
  const sistem = 'Kamu penerjemah. Jawab hanya dengan hasil terjemahan, tanpa penjelasan tambahan.';
  const user = 'Terjemahkan teks berikut ke bahasa ' + bahasa
    + ', pertahankan artinya, jangan tambah penjelasan:\n\n' + teks;
  const hasil = await teksCrowllmAtauGemini(sistem, user, sistem + '\n\n' + user);
  console.log('AI_OK terjemahTeks');
  return potong(hasil.trim(), MAKS_HASIL);
}

// Tanya soal gambar ke Gemini vision.
async function tanyaGambar(file, prompt) {
  const hasil = await panggilGeminiVision(file, prompt);
  console.log('AI_OK tanyaGambar');
  return potong(String(hasil).trim(), MAKS_HASIL);
}

// Hitung objek di foto. benda boleh kosong/null.
async function hitungObjek(file, benda) {
  const apa = (benda && String(benda).trim()) || 'objek sejenis yang paling banyak';
  const prompt = 'Hitung berapa ' + apa
    + ' yang terlihat di foto ini, jawab dengan angka dulu lalu penjelasan singkat 1-2 kalimat.';
  const hasil = await tanyaGambar(file, prompt);
  console.log('AI_OK hitungObjek');
  return hasil;
}

// Cek tanda-tanda edit/manipulasi di gambar.
async function cekKeaslian(file) {
  const prompt = 'Periksa gambar ini, adakah tanda-tanda edit/manipulasi/photoshop '
    + '(pencahayaan tidak konsisten, tepi aneh, bayangan salah, teks berubah, artefak)? '
    + 'Jawab: kemungkinan asli / kemungkinan diedit + alasannya singkat. '
    + 'Ingatkan bahwa ini penilaian AI, bukan bukti forensik.';
  const hasil = await tanyaGambar(file, prompt);
  console.log('AI_OK cekKeaslian');
  return hasil;
}

module.exports = { rangkumTeks, terjemahTeks, tanyaGambar, hitungObjek, cekKeaslian };
