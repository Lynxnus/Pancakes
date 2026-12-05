import { colorSet } from '../lib/colors'

export function Avatar({ name, color, size = 46 }: { name: string; color: string; size?: number }) {
  const c = colorSet(color)
  return (
    <div aria-hidden="true" style={{
      width: size, height: size, flex: 'none', borderRadius: '50%', background: c.fill,
      boxShadow: `0 ${size > 60 ? 5 : 3}px 0 ${c.dark}`, color: c.ink,
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      fontWeight: 900, fontSize: Math.round(size * 0.5), lineHeight: 1,
    }}>
      {name.trim().charAt(0).toUpperCase()}
    </div>
  )
}
