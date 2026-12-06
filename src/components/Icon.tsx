// Íconos de trazo propio (sin emojis). Nombres usados también por las tareas.
export const ICONS: Record<string, string> = {
  back: 'M15 5l-7 7 7 7',
  next: 'M9 5l7 7-7 7',
  close: 'M6 6l12 12M18 6L6 18',
  check: 'M5 12l5 5 9-10',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  trophy: 'M8 4h8v5a4 4 0 0 1-8 0zM8 6H4v1a4 4 0 0 0 4 4M16 6h4v1a4 4 0 0 1-4 4M12 13v4M8 20h8M10 17h4',
  cal: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  feed: 'M4 6h16M4 12h16M4 18h10',
  home: 'M4 11l8-7 8 7M6 10v10h12V10',
  flame: 'M12 2c1 4 5 6 5 11a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-4-1-6 1-10z',
  star: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z',
  heart: 'M12 20s-8-5-8-11a4.5 4.5 0 0 1 8-2.5A4.5 4.5 0 0 1 20 9c0 6-8 11-8 11z',
  gift: 'M4 11h16v9H4zM3 8h18v3H3zM12 8v12M12 8c-2-4-6-3-4 0M12 8c2-4 6-3 4 0',
  user: 'M12 12a4 4 0 1 0 0-8a4 4 0 1 0 0 8M4 21a8 8 0 0 1 16 0',
  undo: 'M9 7L4 12l5 5M4 12h11a5 5 0 0 1 0 10h-3',
  lock: 'M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3',
  share: 'M12 3v12M7 8l5-5 5 5M5 13v7h14v-7',
  copy: 'M8 8h12v12H8zM4 16V4h12',
  refresh: 'M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7',
  key: 'M14 10a4 4 0 1 0-1.2 2.8L20 20M17 17l2-2',
  settings: 'M12 15a3 3 0 1 0 0-6a3 3 0 1 0 0 6M19 12l2-1-1-3-2 .3-1.4-1.4.3-2-3-1-1 2h-2l-1-2-3 1 .3 2L5.3 7.3 3.3 7l-1 3 2 1v2l-2 1 1 3 2-.3 1.4 1.4-.3 2 3 1 1-2h2l1 2 3-1-.3-2 1.4-1.4 2 .3 1-3-2-1z',
  // Tareas
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6',
  broom: 'M15 3l-4 8M7 11l10 2-1.5 7H6zM9 16v4M12 16v4',
  dish: 'M12 4a8 8 0 1 0 0 16a8 8 0 1 0 0-16M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8',
  table: 'M3 6h18M5 6v13M19 6v13M3 12h18',
  laundry: 'M5 3h14v18H5zM12 17a4 4 0 1 0 0-8a4 4 0 1 0 0 8M8 6h.01',
  bed: 'M3 18V7M3 14h18v4M21 14v-3a3 3 0 0 0-3-3h-7v6',
  leaf: 'M5 19c0-9 5-14 14-14 0 9-5 14-14 14zM5 19l8-8',
  pot: 'M4 10h16v4a6 6 0 0 1-6 6h-4a6 6 0 0 1-6-6zM2 10h20M9 6c0-2 2-2 2-4M14 6c0-2 2-2 2-4',
  dog: 'M5 9l2-5 3 3h4l3-3 2 5v4a7 7 0 0 1-14 0zM10 12h.01M14 12h.01M11 15h2',
  window: 'M4 4h16v16H4zM12 4v16M4 12h16',
  bath: 'M4 12h16v3a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM6 12V5a2 2 0 0 1 4 0M7 20l-1 2M17 20l1 2',
  cart: 'M3 4h3l2 11h10l2-8H7M9 20h.01M17 20h.01',
  spray: 'M9 9h6v12H9zM10 9V5h4v4M14 5h3M17 3v4M19 4v2',
}

export const TASK_ICONS = ['dish', 'broom', 'trash', 'table', 'laundry', 'bed', 'leaf', 'pot', 'dog', 'window', 'bath', 'cart', 'spray', 'home', 'star']

export function Icon({ name, size = 24, color = 'currentColor', stroke = 3, fill = 'none', label }:
  { name: string; size?: number; color?: string; stroke?: number; fill?: string; label?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={fill} stroke={color} strokeWidth={stroke}
      strokeLinecap="round" strokeLinejoin="round" role={label ? 'img' : undefined}
      aria-label={label} aria-hidden={label ? undefined : true}>
      <path d={ICONS[name] ?? ICONS.star} />
    </svg>
  )
}

/** Cuadro de color con relieve para el ícono de una tarea. */
const TILE_COLORS: [string, string, string][] = [
  ['#1CB0F6', '#1483B5', '#052A3B'], ['#FFC800', '#D9A700', '#3A2C00'], ['#58CC02', '#3F9A00', '#14300A'],
  ['#CE82FF', '#A560D6', '#2A1040'], ['#FF9600', '#CC7700', '#2B1900'], ['#FF86D0', '#D460A8', '#3A0F2A'],
]
export function tileColor(seed: string) {
  let h = 0
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) | 0
  return TILE_COLORS[Math.abs(h) % TILE_COLORS.length]
}

export function TaskTile({ icon, seed, size = 52, radius = 16 }: { icon: string; seed: string; size?: number; radius?: number }) {
  const [c, d, ink] = tileColor(seed)
  return (
    <div style={{ width: size, height: size, flex: 'none', borderRadius: radius, background: c, boxShadow: `0 4px 0 ${d}`,
      display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <Icon name={icon} size={Math.round(size * 0.54)} color={ink} stroke={2.6} />
    </div>
  )
}
