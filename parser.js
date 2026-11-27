// parser.js — ubah teks berantakan jadi baris data rapih.
// Pola: tiap baris = <nama> <angka>, angka di akhir baris.
// Nama boleh lebih dari 1 kata ("Budi Santoso 15"). Baris yang tidak ada
// angkanya di akhir masuk daftar gagal (dilaporkan, tidak dibuang diam-diam).
function parseDataText(text) {
  const rows = [];
  const failed = [];
  const lines = String(text || '').split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim().replace(/\s+/g, ' ');
    if (!line) continue;
    // angka di ujung: bulat atau desimal (koma/titik), boleh minus.
    const m = line.match(/^(.*?)\s+(-?[\d]+(?:[.,]\d+)?)\s*$/);
    if (!m || !m[1]) { failed.push(line); continue; }
    const num = Number(m[2].replace(',', '.'));
    if (!Number.isFinite(num)) { failed.push(line); continue; }
    rows.push({ nama: m[1].trim(), jumlah: num });
  }
  const total = rows.reduce((a, r) => a + r.jumlah, 0);
  const nums = rows.map((r) => r.jumlah);
  const stats = {
    count: rows.length,
    total,
    avg: rows.length ? total / rows.length : 0,
    max: rows.length ? Math.max(...nums) : 0,
    min: rows.length ? Math.min(...nums) : 0,
  };
  return { rows, failed, stats };
}

module.exports = { parseDataText };
