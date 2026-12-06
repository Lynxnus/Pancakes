/** Mascota: pila de panqueques que crece con los puntos de la casa. */
export function Mascot({ layers = 4, width = 100, bounce = false }: { layers?: number; width?: number; bounce?: boolean }) {
  const H = 46 + layers * 14 + 26            // alto de la caja según capas
  const plateY = H - 10
  const base = plateY - 22                     // capa inferior
  const top = base - (layers - 1) * 14
  return (
    <svg width={width} height={(width * H) / 120} viewBox={`0 0 120 ${H}`} role="img"
      aria-label={`Mascota de la casa, ${layers} panqueques`}
      style={bounce ? { animation: 'pop-in 700ms var(--spring) both' } : undefined}>
      <ellipse cx="60" cy={plateY} rx="52" ry="8" fill="#DADADA" />
      {Array.from({ length: layers }, (_, i) => (
        <rect key={i} x="20" y={base - i * 14} width="80" height="20" rx="10"
          fill={i === layers - 1 || i % 2 === 0 ? '#F7C46B' : '#E8A94A'} />
      ))}
      <rect x="24" y={top - 2} width="72" height="10" rx="5" fill="#B5561B" />
      <rect x="26" y={top + 2} width="10" height="18" rx="5" fill="#B5561B" />
      <rect x="84" y={top + 2} width="10" height="24" rx="5" fill="#B5561B" />
      <rect x="50" y={top - 12} width="20" height="12" rx="3" fill="#FFE27A" />
      <circle cx="48" cy={top + 12} r="2.6" fill="#3B2414" />
      <circle cx="72" cy={top + 12} r="2.6" fill="#3B2414" />
      <path d={`M54 ${top + 15}q6 5 12 0`} fill="none" stroke="#3B2414" strokeWidth="2.2" strokeLinecap="round" />
      <circle cx="42" cy={top + 15} r="3" fill="#FF8F9C" opacity=".7" />
      <circle cx="78" cy={top + 15} r="3" fill="#FF8F9C" opacity=".7" />
    </svg>
  )
}
