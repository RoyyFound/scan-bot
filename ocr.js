// ocr.js - baca teks (OCR) + baca QR/barcode, semua library JS murni.
// OCR: tesseract.js (WASM, data bahasa diunduh sekali lalu di-cache).
// QR: jsQR (piksel mentah dari sharp). Barcode: @zxing/library.
const fs = require('fs');
const sharp = require('sharp');
const Tesseract = require('tesseract.js');
const jsQR = require('jsqr');
const { MultiFormatReader, BarcodeFormat, DecodeHintType, RGBLuminanceSource, BinaryBitmap, HybridBinarizer } = require('@zxing/library');

async function bacaTeks(file) {
  // tesseract.js, bahasa indo + inggris
  try {
    const { data } = await Tesseract.recognize(file, 'ind+eng');
    return (data.text || '').trim();
  } catch (e) {
    // kalo data bahasa indonya gagal dimuat, coba inggris aja
    if (/ind|traineddata|language/i.test(e.message || '')) {
      const { data } = await Tesseract.recognize(file, 'eng');
      return (data.text || '').trim();
    }
    throw e;
  }
}

async function pikselMentah(file) {
  // piksel RGBA mentah buat jsQR / zxing
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

function bacaQrJsQR(data, width, height) {
  try {
    const hasil = jsQR(new Uint8ClampedArray(data), width, height);
    return hasil ? hasil.data : null;
  } catch (_) { return null; }
}

function bacaKodeZxing(data, width, height) {
  // zxing butuh array luminance (1 byte/piksel), bukan RGBA
  const lum = new Uint8ClampedArray(width * height);
  for (let i = 0, j = 0; i < data.length; i += 4, j++) {
    lum[j] = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
  }
  const hints = new Map();
  hints.set(DecodeHintType.POSSIBLE_FORMATS, [
    BarcodeFormat.QR_CODE, BarcodeFormat.CODE_128, BarcodeFormat.CODE_39,
    BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A,
    BarcodeFormat.UPC_E, BarcodeFormat.ITF, BarcodeFormat.DATA_MATRIX,
    BarcodeFormat.AZTEC, BarcodeFormat.PDF_417,
  ]);
  const reader = new MultiFormatReader();
  reader.setHints(hints);
  // zxing nulis console.warn berisik tiap reader gagal, diredam selama decode
  const warnAsli = console.warn;
  console.warn = () => {};
  try {
    const res = reader.decode(new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(lum, width, height))));
    return res.getText();
  } catch (_) {
    return null;
  } finally {
    console.warn = warnAsli;
  }
}

async function bacaKode(file) {
  // jsQR dulu (paling akurat buat QR), zxing buat barcode + cadangan QR
  const { data, width, height } = await pikselMentah(file);
  const hasil = [];
  const qr = bacaQrJsQR(data, width, height);
  if (qr) hasil.push(qr);
  const zx = bacaKodeZxing(data, width, height);
  if (zx && !hasil.includes(zx)) hasil.push(zx);
  return hasil;
}

module.exports = { bacaTeks, bacaKode };
