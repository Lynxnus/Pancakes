// Genera íconos y pantallas de arranque de iOS a partir de SVG.
// Uso (solo cuando cambie el diseño del ícono):
//   npm i -D sharp && npm run icons
import sharp from 'sharp'
import { mkdirSync, writeFileSync } from 'node:fs'

const GREEN = '#58CC02'

function stack(layers, cx, cy, w) {
  // Pila de panqueques con almíbar, mantequilla y cara. Coordenadas en una caja 120x130.
  const s = w / 120
  let g = `<g transform="translate(${cx - w / 2} ${cy - 65 * s}) scale(${s})">`
  g += `<ellipse cx="60" cy="114" rx="52" ry="8" fill="#FFFFFF" opacity=".9"/>`
  const top = 92 - (layers - 1) * 14
  for (let i = 0; i < layers; i++) {
    const y = 92 - i * 14
    const c = i === layers - 1 || i % 2 === 0 ? '#F7C46B' : '#E8A94A'
    g += `<rect x="20" y="${y}" width="80" height="20" rx="10" fill="${c}"/>`
  }
  g += `<rect x="24" y="${top - 2}" width="72" height="10" rx="5" fill="#B5561B"/>`
  g += `<rect x="26" y="${top + 2}" width="10" height="18" rx="5" fill="#B5561B"/>`
  g += `<rect x="84" y="${top + 2}" width="10" height="24" rx="5" fill="#B5561B"/>`
  g += `<rect x="50" y="${top - 12}" width="20" height="12" rx="3" fill="#FFE27A"/>`
  g += `<circle cx="48" cy="${top + 12}" r="2.6" fill="#3B2414"/><circle cx="72" cy="${top + 12}" r="2.6" fill="#3B2414"/>`
  g += `<path d="M54 ${top + 15}q6 5 12 0" fill="none" stroke="#3B2414" stroke-width="2.2" stroke-linecap="round"/>`
  return g + '</g>'
}

const icon = (size, pad = 0.14) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <rect width="${size}" height="${size}" fill="${GREEN}"/>${stack(4, size / 2, size / 2 - size * (1 - pad * 2) * 0.17, size * (1 - pad * 2))}</svg>`

const splash = (w, h) => {
  const m = Math.min(w, h) * 0.34
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <rect width="${w}" height="${h}" fill="#FFFFFF"/>${stack(4, w / 2, h / 2 - m * 0.17, m)}</svg>`
}

mkdirSync('public/icons', { recursive: true })
mkdirSync('public/splash', { recursive: true })

// apple-touch-icon: sin transparencia ni esquinas (iOS aplica su máscara)
await sharp(Buffer.from(icon(180))).png().toFile('public/icons/apple-touch-icon.png')
await sharp(Buffer.from(icon(192))).png().toFile('public/icons/icon-192.png')
await sharp(Buffer.from(icon(512))).png().toFile('public/icons/icon-512.png')
await sharp(Buffer.from(icon(512, 0.22))).png().toFile('public/icons/icon-maskable-512.png')
writeFileSync('public/favicon.svg', icon(64))

// Tamaños de iPhone en vertical: [ancho px, alto px, device-width, device-height, ratio]
export const SPLASH = [
  [1320, 2868, 440, 956, 3], // 16 Pro Max, 17 Pro Max
  [1206, 2622, 402, 874, 3], // 16 Pro, 17, 17 Pro
  [1290, 2796, 430, 932, 3], // 14 Pro Max, 15 Plus/Pro Max, 16 Plus
  [1179, 2556, 393, 852, 3], // 14 Pro, 15, 15 Pro, 16
  [1284, 2778, 428, 926, 3], // 12/13 Pro Max, 14 Plus
  [1170, 2532, 390, 844, 3], // 12, 13, 14, 16e
  [1125, 2436, 375, 812, 3], // X, XS, 11 Pro, 12/13 mini
  [828, 1792, 414, 896, 2],  // XR, 11
  [750, 1334, 375, 667, 2],  // SE 2/3, 8
]
for (const [w, h] of SPLASH) {
  await sharp(Buffer.from(splash(w, h))).png({ compressionLevel: 9 }).toFile(`public/splash/${w}x${h}.png`)
}
console.log('Íconos y splash generados')
