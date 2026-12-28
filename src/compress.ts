import sharp from 'sharp'

const MAX_BYTES = 200 * 1024

function watermark(width: number, height: number, text: string) {
  const size = Math.round(Math.min(width, height) / 16)
  const tileWidth = Math.round(text.length * size * 0.75 + size * 2)
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <pattern id="w" width="${tileWidth}" height="${size * 4}" patternUnits="userSpaceOnUse" patternTransform="rotate(-30)">
      <text x="${size}" y="${size * 2}" font-family="sans-serif" font-weight="bold" font-size="${size}"
        fill="#fff" fill-opacity=".45" stroke="#000" stroke-opacity=".3" stroke-width="1">${Bun.escapeHTML(text)}</text>
    </pattern>
    <rect width="100%" height="100%" fill="url(#w)"/>
  </svg>`)
}

/** Sisi pendek 720px, watermark, JPEG maksimal 200 KB. */
export async function compress(path: string, text: string) {
  const { data, info } = await sharp(path)
    .autoOrient()
    .resize(720, 720, { fit: 'outside', withoutEnlargement: true })
    .flatten({ background: '#fff' })
    .toColourspace('srgb')
    .raw()
    .toBuffer({ resolveWithObject: true })
  const raw = { width: info.width, height: info.height, channels: info.channels }
  const marked = await sharp(data, { raw })
    .composite([{ input: watermark(info.width, info.height, text) }])
    .png({ compressionLevel: 0 })
    .toBuffer()

  // shortcut: panorama sangat lebar bisa tetap >200 KB di kualitas 20, perkecil dimensinya kalau itu jadi masalah
  let jpeg: Buffer
  let quality = 80
  do {
    jpeg = await sharp(marked).jpeg({ quality, mozjpeg: true }).toBuffer()
    quality -= 10
  } while (jpeg.length > MAX_BYTES && quality >= 20)
  return { jpeg, width: info.width, height: info.height }
}

/** Gambar kecil untuk dashboard, tanpa watermark karena hanya dilihat admin. */
export const thumbnail = (path: string) => sharp(path).autoOrient().resize({ height: 240 }).jpeg({ quality: 70 }).toBuffer()
