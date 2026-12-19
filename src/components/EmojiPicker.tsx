import { useEffect, useMemo, useState } from 'react'
import { EMOJI_CATEGORIES, firstEmoji, suggestEmojis, toEmoji } from '../lib/emoji'
import { useTasks } from '../lib/data'
import { haptic } from '../lib/native'
import { Sheet, useSheet } from './Sheet'

/** Emojis más usados en las tareas de la casa (para cuando el nombre no coincide con nada). */
export function usePopularEmojis() {
  const { data: tasks } = useTasks()
  return useMemo(() => {
    const c = new Map<string, number>()
    for (const t of tasks ?? []) { const e = toEmoji(t.icon); c.set(e, (c.get(e) ?? 0) + 1) }
    return [...c.entries()].sort((a, b) => b[1] - a[1]).map(([e]) => e)
  }, [tasks])
}

/**
 * Emoji de una tarea: grande, con 3 sugerencias que cambian al escribir el nombre y "Más…".
 * Mientras `manual` sea falso, la primera sugerencia se aplica sola.
 */
export function EmojiField({ name, value, manual, onChange, size = 72 }: {
  name: string; value: string; manual: boolean; onChange: (emoji: string, manual: boolean) => void; size?: number
}) {
  const popular = usePopularEmojis()
  const sugg = useMemo(() => suggestEmojis(name, popular), [name, popular])
  const more = useSheet('emoji')
  const [paste, setPaste] = useState('')

  useEffect(() => {
    if (!manual && sugg[0] && sugg[0] !== value) onChange(sugg[0], false)
  }, [manual, sugg, value, onChange])

  const pick = (e: string) => { haptic(); onChange(e, true) }

  return (
    <div className="row gap-16" style={{ alignItems: 'center' }}>
      <span className="emoji emoji-box" aria-label={`Emoji elegido: ${toEmoji(value)}`} role="img"
        style={{ width: size, height: size, fontSize: Math.round(size * 0.56), borderRadius: Math.round(size * 0.26) }}>{toEmoji(value)}</span>
      <div className="stack gap-8" style={{ minWidth: 0 }}>
        <span className="t-label">{name.trim() ? 'Sugeridos' : 'Elige uno'}</span>
        <div className="row gap-8" role="group" aria-label="Emojis sugeridos">
          {sugg.map((e) => (
            <button key={e} type="button" className="emoji emoji-opt" aria-pressed={toEmoji(value) === e} aria-label={`Usar ${e}`} onClick={() => pick(e)}>{e}</button>
          ))}
          <button type="button" className="emoji-more" onClick={() => { haptic(); more.show() }}>Más…</button>
        </div>
      </div>

      <Sheet open={more.open} onClose={more.hide} label="Elegir emoji">
        <div className="stack gap-12">
          <h2 className="t-lg">Elegir emoji</h2>
          <label className="stack gap-8">
            <span className="t-label">Pegar otro emoji</span>
            <div className="row gap-8">
              <input className="input grow" value={paste} placeholder="Toca y usa el teclado de emojis" autoComplete="off"
                onChange={(ev) => setPaste(ev.target.value)} aria-label="Pegar emoji" />
              <button type="button" className="btn" style={{ width: 'auto', padding: '0 18px' }} disabled={!firstEmoji(paste)}
                onClick={() => { const e = firstEmoji(paste); if (e) { pick(e); setPaste(''); more.hide() } }}>Usar</button>
            </div>
          </label>
          {EMOJI_CATEGORIES.map((c) => (
            <section key={c.name} className="stack gap-6">
              <h3 className="t-label">{c.name}</h3>
              <div className="emoji-grid">
                {c.emojis.map((e) => (
                  <button key={e} type="button" className="emoji emoji-cell" aria-pressed={toEmoji(value) === e} aria-label={`Usar ${e}`}
                    onClick={() => { pick(e); more.hide() }}>{e}</button>
                ))}
              </div>
            </section>
          ))}
        </div>
      </Sheet>
    </div>
  )
}
