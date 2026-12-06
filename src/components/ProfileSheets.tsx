import { useCallback, useState } from 'react'
import { flushSync } from 'react-dom'
import { Icon } from './Icon'
import { Avatar } from './Avatar'
import { PinPad } from './PinPad'
import { Sheet, useSheet } from './Sheet'
import { useMe, useProfiles } from '../lib/data'
import { forgetProfileHere, isTrustedHere, useSession } from '../lib/session'
import { haptic, useGo, withTransition } from '../lib/native'
import { errMsg, supabase } from '../lib/supabase'
import type { Profile } from '../lib/types'

/**
 * Cambio de perfil sin salir de la pantalla actual: pensado para un teléfono
 * que usan varias personas. Sin PIN, el cambio es instantáneo.
 */
export function ProfileSwitcher() {
  const sheet = useSheet('perfiles')
  const { data: profiles } = useProfiles()
  const { profileId, switchProfile, enterProfile } = useSession()
  const [asking, setAsking] = useState<Profile | null>(null)
  const go = useGo()
  // Reemplaza la entrada de la hoja: "volver" desde el perfil regresa a la pantalla de antes.
  const openPage = (to: string) => { setAsking(null); go(to, { replace: true }) }

  const close = useCallback(() => { setAsking(null); sheet.hide() }, [sheet])
  // Cierra la hoja y, cuando terminó de bajar, cambia de perfil con animación.
  const switchTo = useCallback((p: Profile) => {
    close()
    setTimeout(() => {
      withTransition('profile', () => {
        flushSync(() => {
          // Si el servidor ya no confía en este teléfono para ese perfil, pedir el PIN
          switchProfile(p.id).catch(() => { if (p.has_pin) { sheet.show(); setAsking(p) } })
        })
      })
    }, 280)
  }, [close, switchProfile, sheet])
  const check = useCallback((pin: string) => enterProfile(asking!.id, pin, false), [enterProfile, asking])
  const onPinOk = useCallback(() => { if (asking) switchTo(asking) }, [asking, switchTo])

  return (
    <Sheet open={sheet.open} onClose={close} label="Cambiar de perfil">
      {asking
        ? <div className="stack center gap-8">
            <div className="row gap-12" style={{ alignSelf: 'stretch' }}>
              <button type="button" className="iconbtn" aria-label="Volver a perfiles" onClick={() => setAsking(null)}><Icon name="back" size={22} /></button>
              <div className="t-lg grow">PIN de {asking.name}</div>
            </div>
            <PinPad compact check={check} onOk={onPinOk} />
          </div>
        : <div className="stack gap-16">
            <h2 className="t-lg">¿Quién está usando el teléfono?</h2>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 12 }}>
              {profiles?.map((p) => {
                const current = p.id === profileId
                const locked = p.has_pin && !isTrustedHere(p.id)
                return (
                  <button key={p.id} type="button" className="card tap stack center gap-8" aria-pressed={current}
                    style={{ padding: '14px 6px 10px', borderColor: current ? 'var(--sec)' : undefined, boxShadow: current ? '0 3px 0 var(--sec)' : undefined }}
                    onClick={() => {
                      haptic()
                      if (current) { openPage('/perfil'); return }
                      if (p.has_pin && !isTrustedHere(p.id)) { setAsking(p); return }
                      switchTo(p)
                    }}>
                    <div style={{ position: 'relative' }}>
                      <Avatar name={p.name} color={p.color} size={64} />
                      {(current || locked) && (
                        <span style={{ position: 'absolute', right: -4, bottom: -4, width: 26, height: 26, borderRadius: '50%',
                          background: current ? 'var(--sec)' : '#fff', border: `2px solid ${current ? 'var(--sec-d)' : 'var(--line)'}`,
                          display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          <Icon name={current ? 'check' : 'lock'} size={14} stroke={3.4} color={current ? 'var(--sec-ink)' : 'var(--mute)'} />
                        </span>
                      )}
                    </div>
                    <span className="t-sm" style={{ maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.name}</span>
                  </button>
                )
              })}
              <button type="button" className="card tap stack center gap-8" style={{ padding: '14px 6px 10px', borderStyle: 'dashed' }}
                onClick={() => { haptic(); openPage('/nuevo-perfil') }}>
                <span style={{ width: 64, height: 64, borderRadius: '50%', border: '2px dashed var(--line)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <Icon name="plus" size={28} stroke={3} color="var(--mute)" /></span>
                <span className="t-sm">Agregar</span>
              </button>
            </div>
            <div className="grid2">
              <button type="button" className="btn ghost plain" onClick={() => { haptic(); openPage('/perfil') }}>
                <Icon name="user" size={20} stroke={2.4} /> Mi perfil
              </button>
              <button type="button" className="btn ghost plain" onClick={() => sheet.swap('ajustes')}>
                <Icon name="settings" size={20} stroke={2.4} /> Ajustes
              </button>
            </div>
          </div>}
    </Sheet>
  )
}

/** Botón de avatar que abre el selector rápido. */
export function MeButton({ size = 46 }: { size?: number }) {
  const me = useMe()
  const sheet = useSheet('perfiles')
  if (!me) return <div style={{ width: size, height: size }} />
  return (
    <button type="button" aria-label={`Perfil: ${me.name}. Cambiar de perfil`} onClick={() => { haptic(); sheet.show() }}>
      <Avatar name={me.name} color={me.color} size={size} />
    </button>
  )
}

export function SettingsSheet() {
  const sheet = useSheet('ajustes')
  const me = useMe()
  const { remember, setRemember, leaveProfile } = useSession()
  const [forgot, setForgot] = useState(false)
  const go = useGo()
  const [code, setCode] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  return (
    <Sheet open={sheet.open} onClose={sheet.hide} label="Ajustes">
      <div className="stack gap-16">
        {me && (
          <div className="row gap-12">
            <Avatar name={me.name} color={me.color} size={56} />
            <div className="grow">
              <div className="t-lg">{me.name}</div>
              <div className="t-cap">{me.role === 'admin' ? 'Administrador' : 'Miembro'}</div>
            </div>
          </div>
        )}

        <label className="card row gap-12" style={{ padding: '12px 14px', minHeight: 56 }}>
          <span className="grow"><span className="t-sm" style={{ display: 'block' }}>Abrir en el último perfil</span><span className="t-cap">Desactívalo si varias personas usan este teléfono: al abrir, preguntará quién eres.</span></span>
          <input type="checkbox" {...{ switch: '' }} checked={remember} onChange={(e) => setRemember(e.target.checked)}
            style={{ appearance: 'auto', width: 52, height: 32 }} />
        </label>

        {me?.role === 'admin' && (
          <div className="card stack gap-10" style={{ padding: 14 }}>
            <div className="t-sm">Vincular otro teléfono</div>
            <p className="t-cap">El código anterior deja de servir al crear uno nuevo. Los teléfonos ya vinculados siguen funcionando.</p>
            {code
              ? <div className="t-xl num selectable" style={{ letterSpacing: 4, textAlign: 'center' }}>{code}</div>
              : <button type="button" className="btn ghost sm plain" disabled={busy} onClick={async () => {
                  setBusy(true); setErr(null)
                  const { data, error } = await supabase.rpc('regenerate_join_code', { p_revoke_others: false })
                  setBusy(false)
                  if (error) setErr(errMsg(error)); else setCode(data as string)
                }}><Icon name="key" size={20} /> Crear código</button>}
            {err && <p className="t-cap" style={{ color: 'var(--red)' }}>{err}</p>}
          </div>
        )}

        {me?.role === 'admin' && (
          <button type="button" className="btn blue block plain" onClick={() => { haptic(); go('/admin', { replace: true }) }}>
            <Icon name="settings" size={20} /> Administración
          </button>
        )}
        {me?.has_pin && isTrustedHere(me.id) && !forgot && (
          <button type="button" className="btn ghost block plain" onClick={async () => {
            haptic(); await forgetProfileHere(me.id); setForgot(true)
          }}>
            <Icon name="lock" size={20} /> Pedir mi PIN en este teléfono
          </button>
        )}
        {forgot && <p className="t-cap" role="status" style={{ textAlign: 'center' }}>Listo: la próxima vez que entres a {me?.name} desde este teléfono se pedirá el PIN.</p>}
        <button type="button" className="btn ghost block plain" onClick={() => location.reload()}>
          <Icon name="refresh" size={20} /> Recargar la app
        </button>
        <button type="button" className="btn ghost block plain" onClick={async () => {
          await leaveProfile()
          go('/', { replace: true, kind: 'fade' })
        }}>
          Cerrar sesión de este perfil
        </button>
        <p className="t-cap" style={{ textAlign: 'center' }}>Pancakes {__APP_VERSION__}</p>
      </div>
    </Sheet>
  )
}
