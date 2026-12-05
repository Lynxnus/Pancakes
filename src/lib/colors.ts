// Paleta de perfiles: [relleno, sombra, tinta]. La tinta oscura asegura contraste legible.
export const PALETTE: [string, string, string][] = [
  ['#FF9600', '#CC7700', '#2B1900'],
  ['#1CB0F6', '#1483B5', '#052A3B'],
  ['#CE82FF', '#A560D6', '#2A1040'],
  ['#58CC02', '#3F9A00', '#14300A'],
  ['#FF86D0', '#D460A8', '#3A0F2A'],
  ['#FFC800', '#D9A700', '#3A2C00'],
  ['#FF6B6B', '#D34545', '#3A0A0A'],
  ['#2BD4C0', '#1BA393', '#063A33'],
]

export function colorSet(hex: string): { fill: string; dark: string; ink: string } {
  const p = PALETTE.find(([f]) => f.toLowerCase() === hex.toLowerCase())
  if (p) return { fill: p[0], dark: p[1], ink: p[2] }
  return { fill: hex, dark: shade(hex, -0.22), ink: '#1F1F1F' }
}

function shade(hex: string, amt: number): string {
  const n = parseInt(hex.replace('#', ''), 16)
  const f = (c: number) => Math.max(0, Math.min(255, Math.round(c * (1 + amt))))
  const r = f((n >> 16) & 255), g = f((n >> 8) & 255), b = f(n & 255)
  return '#' + ((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')
}
