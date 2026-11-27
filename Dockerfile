# Bot Telegram Scanner File — jalan di Altare (Bot Hosting)
# Semua olah file pakai library JS murni (tesseract.js, sharp, pdf-lib,
# pdfjs-dist, jsQR, @zxing/library) — TIDAK butuh tool sistem lagi,
# jadi Dockerfile ini tidak install tesseract/zbar/ghostscript/python.
FROM node:20-slim

WORKDIR /app

COPY package.json package-lock.json ./
# npm install (bukan npm ci — npm ci pernah gagal di Altare)
RUN npm install --omit=dev

COPY bot.js scan.js ocr.js gambar.js pdf.js ai.js parser.js excel.js table.js ./

# token bot DIISI dari env var Altare (BOT_TOKEN), bukan dari file .env
ENV NODE_ENV=production

CMD ["node", "bot.js"]
