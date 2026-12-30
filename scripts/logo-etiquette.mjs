// Version noir et blanc du logo pour les étiquettes imprimées en thermique (le fond gris du logo
// sortirait en grisé) : public/logo.png -> public/logo-etiquette.png.
//
//   node scripts/logo-etiquette.mjs [sortie.png] [--style=contour|plein]
//
// contour : seuls les traits foncés du logo (contours, ombre, cadre, téléphone) sont imprimés ;
// plein : les lettres bleues et jaunes sont aussi remplies en noir.
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const out = args.find((a) => !a.startsWith('--')) || path.join(ROOT, 'public/logo-etiquette.png')
const style = (args.find((a) => a.startsWith('--style=')) || '--style=contour').split('=')[1]

// ---------- lecture PNG (8 bits, non entrelacé, RGB ou RGBA)
function decodePng(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('pas un PNG')
  let pos = 8
  let width = 0
  let height = 0
  let colorType = 0
  const idat = []
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos)
    const type = buf.toString('ascii', pos + 4, pos + 8)
    const data = buf.subarray(pos + 8, pos + 8 + len)
    if (type === 'IHDR') {
      width = data.readUInt32BE(0)
      height = data.readUInt32BE(4)
      if (data[8] !== 8 || data[12] !== 0) throw new Error('PNG 8 bits non entrelacé attendu')
      colorType = data[9]
    } else if (type === 'IDAT') idat.push(data)
    else if (type === 'IEND') break
    pos += 12 + len
  }
  const bpp = { 2: 3, 6: 4 }[colorType]
  if (!bpp) throw new Error(`type de couleur ${colorType} non géré`)
  const raw = zlib.inflateSync(Buffer.concat(idat))
  const stride = width * bpp
  const px = Buffer.alloc(height * stride)
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)]
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1))
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? px[y * stride + x - bpp] : 0
      const b = y > 0 ? px[(y - 1) * stride + x] : 0
      const c = x >= bpp && y > 0 ? px[(y - 1) * stride + x - bpp] : 0
      let v = line[x]
      if (f === 1) v += a
      else if (f === 2) v += b
      else if (f === 3) v += (a + b) >> 1
      else if (f === 4) {
        const p = a + b - c
        const pa = Math.abs(p - a)
        const pb = Math.abs(p - b)
        const pc = Math.abs(p - c)
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      }
      px[y * stride + x] = v & 0xff
    }
  }
  return { width, height, bpp, px }
}

// ---------- écriture PNG en niveaux de gris
function encodeGray(width, height, gray) {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4)
    len.writeUInt32BE(data.length)
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data])
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(zlib.crc32(td) >>> 0)
    return Buffer.concat([len, td, crc])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8 // 8 bits
  ihdr[9] = 0 // niveaux de gris
  const raw = Buffer.alloc(height * (width + 1))
  for (let y = 0; y < height; y++) gray.copy(raw, y * (width + 1) + 1, y * width, (y + 1) * width)
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

const src = decodePng(fs.readFileSync(path.join(ROOT, 'public/logo.png')))
// Zone utile du logo (comme loadLogo dans src/lib/pdfBrand.js) : sans le grand fond gris.
const crop = { x: 80, y: 235, w: 820, h: 515 }
const ink = new Uint8Array(crop.w * crop.h)
for (let y = 0; y < crop.h; y++) {
  for (let x = 0; x < crop.w; x++) {
    const i = ((crop.y + y) * src.width + crop.x + x) * src.bpp
    // Le fond du logo est transparent : on pose chaque pixel sur du blanc avant de seuiller.
    const a = src.bpp === 4 ? src.px[i + 3] / 255 : 1
    const [r, g, b] = [src.px[i], src.px[i + 1], src.px[i + 2]].map((v) => v * a + 255 * (1 - a))
    const lum = 0.299 * r + 0.587 * g + 0.114 * b
    const max = Math.max(r, g, b)
    const sat = max ? (max - Math.min(r, g, b)) / max : 0
    const dark = lum < 62
    const fill = style === 'plein' && sat > 0.5 && lum > 140 // lettres bleues et jaunes, pas leur halo
    ink[y * crop.w + x] = dark || fill ? 1 : 0
  }
}
// Cadrage serré sur le dessin, avec une petite marge.
let [x0, y0, x1, y1] = [crop.w, crop.h, 0, 0]
for (let y = 0; y < crop.h; y++) {
  for (let x = 0; x < crop.w; x++) {
    if (!ink[y * crop.w + x]) continue
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y)
  }
}
const pad = 6
x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad)
x1 = Math.min(crop.w - 1, x1 + pad); y1 = Math.min(crop.h - 1, y1 + pad)
const w = x1 - x0 + 1
const h = y1 - y0 + 1
const gray = Buffer.alloc(w * h)
for (let y = 0; y < h; y++) {
  for (let x = 0; x < w; x++) gray[y * w + x] = ink[(y0 + y) * crop.w + x0 + x] ? 0 : 255
}
fs.writeFileSync(out, encodeGray(w, h, gray))
console.log(`${out} : ${w} x ${h} px, style ${style}`)
