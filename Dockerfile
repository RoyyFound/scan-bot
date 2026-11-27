# Bot Telegram Scanner File — jalan di Altare (Bot Hosting)
FROM node:20-slim

# tesseract (OCR ind+eng), zbar (QR/barcode), ghostscript (kompres PDF),
# python3 + Pillow (olah.py: rapihin foto + bikin PDF)
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 python3-pip \
    tesseract-ocr tesseract-ocr-ind tesseract-ocr-eng \
    zbar-tools ghostscript ca-certificates \
 && pip3 install --no-cache-dir --break-system-packages Pillow \
 && apt-get clean && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json ./
# npm install (bukan npm ci — npm ci pernah gagal di Altare)
RUN npm install --omit=dev

COPY bot.js scan.js ai.js parser.js excel.js table.js olah.py ./

# token bot DIISI dari env var Altare (BOT_TOKEN), bukan dari file .env
ENV NODE_ENV=production

CMD ["node", "bot.js"]
