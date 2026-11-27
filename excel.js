// excel.js — susun baris data jadi file .xlsx yang rapih.
// Sheet "Data": header tebal + No/Nama/Jumlah, lalu ringkasan di bawah:
// total baris, total jumlah, rata-rata, tertinggi, terendah.
const ExcelJS = require('exceljs');

async function buildXlsx(rows, stats) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Bot Data';
  const ws = wb.addWorksheet('Data');

  ws.columns = [
    { header: 'No', key: 'no', width: 6 },
    { header: 'Nama', key: 'nama', width: 24 },
    { header: 'Jumlah', key: 'jumlah', width: 14 },
  ];
  const head = ws.getRow(1);
  head.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  head.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4472C4' } };
  head.alignment = { horizontal: 'center', vertical: 'middle' };

  rows.forEach((r, i) => {
    ws.addRow({ no: i + 1, nama: r.nama, jumlah: r.jumlah });
  });
  // SEMUA isi tabel wajib di tengah kolom (horizontal + vertikal) — angka
  // maupun tulisan. Bukan alignment default Excel (kiri/kanan).
  for (let i = 1; i <= rows.length + 1; i++) {
    const row = ws.getRow(i);
    row.eachCell((cell) => { cell.alignment = { horizontal: 'center', vertical: 'middle' }; });
    if (i > 1) row.getCell(3).numFmt = '#,##0.##';
  }

  const s0 = rows.length + 3; // baris kosong pemisah
  const sumRows = [
    ['Total baris', stats.count],
    ['Total jumlah', stats.total],
    ['Rata-rata', Math.round(stats.avg * 100) / 100],
    ['Tertinggi', stats.max],
    ['Terendah', stats.min],
  ];
  sumRows.forEach(([label, val], k) => {
    const row = ws.getRow(s0 + k);
    row.getCell(2).value = label;
    row.getCell(2).font = { bold: true };
    row.getCell(2).alignment = { horizontal: 'center', vertical: 'middle' };
    row.getCell(3).value = val;
    row.getCell(3).font = { bold: true };
    row.getCell(3).numFmt = '#,##0.##';
    row.getCell(3).alignment = { horizontal: 'center', vertical: 'middle' };
  });

  return wb.xlsx.writeBuffer();
}

module.exports = { buildXlsx };
