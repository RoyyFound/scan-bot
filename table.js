// table.js — parse tabel ber-pemisah (|, tab, atau ;) jadi baris + header,
// lalu susun jadi .xlsx. Baris SYS_DUMP_START/END dan baris tanpa pemisah
// dilewati. Sel angka dikenali otomatis (bulat/desimal).
const ExcelJS = require('exceljs');

function splitRow(line) {
  for (const sep of ['|', '\t', ';']) {
    if (line.includes(sep)) return line.split(sep).map((s) => s.trim());
  }
  return null;
}

function toNumber(s) {
  if (!/^-?[\d]+([.,]\d+)?$/.test(s)) return null;
  const n = Number(s.replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

function parseTableText(text) {
  const lines = String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const rows = [];
  const failed = [];
  let headers = null;
  for (const line of lines) {
    const cells = splitRow(line);
    if (!cells) continue; // marker SYS_DUMP_START/END, judul, dsb.
    if (!headers) { headers = cells; continue; }
    if (cells.length !== headers.length) { failed.push(line); continue; }
    rows.push(cells.map((c) => {
      const n = toNumber(c);
      return n === null ? c : n;
    }));
  }
  if (!headers) return { headers: null, rows: [], failed, stats: { count: 0 } };
  // ringkasan: total baris + jumlah per kolom angka. Kalau ada kolom CURR/
  // CURRENCY, jumlah dipisah per mata uang (IDR dan USD tidak dicampur).
  const stats = { count: rows.length, sums: [] };
  const currIdx = headers.findIndex((h) => /^(curr|currency|mata_uang)$/i.test(h));
  headers.forEach((h, i) => {
    const vals = rows.map((r) => r[i]).filter((v) => typeof v === 'number');
    if (!vals.length) return;
    if (currIdx >= 0 && currIdx !== i) {
      const groups = {};
      rows.forEach((r) => { if (typeof r[i] === 'number') { const k = String(r[currIdx]); groups[k] = (groups[k] || 0) + r[i]; } });
      for (const [k, total] of Object.entries(groups)) {
        stats.sums.push({ col: h + ' (' + k + ')', total, n: rows.filter((r) => typeof r[i] === 'number' && String(r[currIdx]) === k).length });
      }
    } else {
      stats.sums.push({ col: h, total: vals.reduce((a, b) => a + b, 0), n: vals.length });
    }
  });
  return { headers, rows, failed, stats };
}

async function buildTableXlsx(headers, rows, stats) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Bot Data';
  const ws = wb.addWorksheet('Data');

  // lebar kolom: dari isi terpanjang (dibatasi), deskripsi panjang boleh lebar.
  ws.columns = headers.map((h, i) => {
    let max = h.length;
    for (const r of rows) max = Math.max(max, String(r[i] == null ? '' : r[i]).length);
    return { header: h, key: 'c' + i, width: Math.min(Math.max(max + 2, 12), 60) };
  });
  const head = ws.getRow(1);
  head.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  head.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4472C4' } };

  rows.forEach((r) => {
    const row = ws.addRow(r);
    row.eachCell((cell) => {
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      if (typeof cell.value === 'number') cell.numFmt = '#,##0.##';
    });
  });
  // header juga di tengah (setelah addRow agar tidak ketimpa)
  ws.getRow(1).eachCell((cell) => {
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  });

  // ringkasan di bawah (baris kosong pemisah)
  let s0 = rows.length + 3;
  const sumRows = [['Total baris', stats.count]];
  for (const s of stats.sums) sumRows.push(['Total ' + s.col, s.total]);
  sumRows.forEach(([label, val]) => {
    const row = ws.getRow(s0++);
    row.getCell(1).value = label;
    row.getCell(1).font = { bold: true };
    row.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };
    row.getCell(2).value = val;
    row.getCell(2).font = { bold: true };
    row.getCell(2).numFmt = '#,##0.##';
    row.getCell(2).alignment = { horizontal: 'center', vertical: 'middle' };
  });

  return wb.xlsx.writeBuffer();
}

module.exports = { parseTableText, buildTableXlsx };
