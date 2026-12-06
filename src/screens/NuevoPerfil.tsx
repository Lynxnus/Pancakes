import { useState } from 'react'
import { Navigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { useSession } from '../lib/session'
import { useProfiles } from '../lib/data'
import { PALETTE } from '../lib/colors'
import { haptic, useBack, useKeyboardInset } from '../lib/native'
import { errMsg, supabase } from '../lib/supabase'
import { Avatar } from '../components/Avatar'
import { Icon } from '../components/Icon'
import { ErrorText } from '../components/Kit'
import { PinFlow } from '../components/PinFlow'
import { Sheet, useSheet } from '../components/Sheet'
import { TopBar } from '../components/TopBar'

/**
 * Crear un perfil desde cualquier teléfono vinculado (v1.5).
 * Siempre como miembro con multiplicador x1; rol y multiplicador los cambia quien administra.
 */
export function NuevoPerfil() {
  const { status, profileId } = useSession()
  useKeyboardInset()
  const qc = useQueryClient()
  const back = useBack(profileId ? '/app' : '/')
  const { data: profiles } = useProfiles()
  const used = new Set(profiles?.map((p) => p.color))
  const [name, setName] = useState('')
  const [color, setColor] = useState(() => (PALETTE.find(([c]) => !used.has(c)) ?? PALETTE[0])[0])
  const [pin, setPin] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const pinSheet = useSheet('pin-nuevo')

  if (status !== 'joined') return <Navigate to="/" replace />

  const save = async () => {
    const n = name.trim()
    if (!n) { setErr('Escribe un nombre.'); return }
    if (profiles?.some((p) => p.name.trim().toLowerCase() === n.toLowerCase())) { setErr('Ya existe un perfil con ese nombre.'); return }
    setErr(null); setBusy(true); haptic()
    try {
      const { error } = await supabase.rpc('create_profile', { p_name: n, p_color: color, p_role: 'member', p_multiplier: 1, p_pin: pin })
      if (error) throw error
      await qc.invalidateQueries({ queryKey: ['profiles'] })
      void qc.invalidateQueries({ queryKey: ['admin'] })
      back()
    } catch (e) { setErr(errMsg(e)) } finally { setBusy(false) }
  }

  return (
    <main className="screen ui with-cta">
      <TopBar title="Nuevo perfil" fallback={profileId ? '/app' : '/'} />
      <div className="stack gap-20" style={{ paddingTop: 12 }}>
        <div className="stack center"><Avatar name={name || '?'} color={color} size={84} /></div>
        <label className="stack gap-8">
          <span className="field-label">Nombre</span>
          <input className="input" value={name} maxLength={24} onChange={(e) => setName(e.target.value)} placeholder="Tomi"
            autoComplete="off" autoCapitalize="words" enterKeyHint="done" />
        </label>
        <fieldset className="stack gap-8" style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="field-label" style={{ marginBottom: 8 }}>Color</legend>
          <div className="row gap-10" style={{ flexWrap: 'wrap' }}>
            {PALETTE.map(([c, d], i) => (
              <button key={c} type="button" aria-label={`Color ${i + 1}${used.has(c) ? ' (ya usado)' : ''}`} aria-pressed={color === c}
                onClick={() => { haptic(); setColor(c) }}
                style={{ width: 44, height: 44, borderRadius: '50%', background: c, boxShadow: `0 3px 0 ${d}`,
                  outline: color === c ? '3px solid var(--ink)' : 'none', outlineOffset: 3 }} />
            ))}
          </div>
        </fieldset>
        <div className="stack gap-8">
          <span className="field-label">PIN (opcional)</span>
          <div className="row gap-10" style={{ flexWrap: 'wrap' }}>
            <span className="pill">{pin ? 'Con PIN' : 'Sin PIN'}</span>
            <button type="button" className="btn ghost sm plain" onClick={() => { haptic(); pinSheet.show() }}>
              <Icon name="lock" size={18} /> {pin ? 'Cambiar PIN' : 'Poner PIN'}
            </button>
            {pin && <button type="button" className="btn ghost sm plain" onClick={() => { haptic(); setPin(null) }}>Quitar PIN</button>}
          </div>
          <span className="t-cap">Útil si comparten teléfono. El rol y el multiplicador los ajusta quien administra.</span>
        </div>
        <ErrorText>{err}</ErrorText>
      </div>
      <div className="cta-dock">
        <button type="button" className="btn block lg" disabled={busy} onClick={() => void save()}>{busy ? 'Creando…' : 'Crear perfil'}</button>
      </div>
      <Sheet open={pinSheet.open} onClose={pinSheet.hide} label="PIN del perfil">
        <div className="stack gap-12">
          <h2 className="t-lg">PIN de {name.trim() || 'este perfil'}</h2>
          {pinSheet.open && <PinFlow onDone={(p) => { setPin(p); pinSheet.hide() }} />}
        </div>
      </Sheet>
    </main>
  )
}
