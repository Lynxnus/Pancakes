import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useBadges, useMe, usePoints, useRedeem, useRedemptions, useRewards, useStreaks } from '../lib/data'
import { useSession } from '../lib/session'
import { fmt } from '../lib/points'
import { ago } from '../lib/dates'
import { haptic, useEnterClass, useGo } from '../lib/native'
import { errMsg, supabase } from '../lib/supabase'
import type { Badge, Reward } from '../lib/types'
import { TopBar } from '../components/TopBar'
import { Avatar } from '../components/Avatar'
import { Icon } from '../components/Icon'
import { Sheet, useSheet } from '../components/Sheet'
import { PinFlow } from '../components/PinFlow'
import { ErrorText, useFlash } from '../components/Kit'

// ---------------------------------------------------------------------
// Mi perfil (P13)
// ---------------------------------------------------------------------

export function Perfil() {
  const me = useMe()
  const { data: points } = usePoints()
  const { data: streaks } = useStreaks()
  const { data: badges } = useBadges()
  const go = useGo()
  const switcher = useSheet('perfiles')
  const pinSheet = useSheet('pin')
  const enter = useEnterClass('perfil')
  const [flash, showFlash] = useFlash()

  const pts = points?.find((p) => p.profile_id === me?.id)
  const st = streaks?.find((s) => s.profile_id === me?.id)
  const earned = badges?.filter((b) => b.earned) ?? []
  // Destacadas: las últimas conseguidas en el orden de la lista y, si faltan, las más cercanas.
  const shown = [...earned.slice(-4), ...(badges ?? []).filter((b) => !b.earned).sort((a, b) => b.progress / b.goal - a.progress / a.goal)].slice(0, 4)

  if (!me) return null
  return (
    <main className={`screen ui ${enter}`} style={{ paddingBottom: 'calc(var(--sab) + 32px)' }}>
      <TopBar title="Mi perfil" />
      <div className="stack center gap-8" style={{ paddingTop: 12 }}>
        <Avatar name={me.name} color={me.color} size={96} />
        <h2 className="t-xl">{me.name}</h2>
        <span className={`pill${me.role === 'admin' ? ' gold' : ''}`}>{me.role === 'admin' ? 'Administración' : 'Miembro'}</span>
      </div>

      <div className="badge-grid" style={{ paddingTop: 20 }}>
        <Stat icon="flame" value={st ? String(st.current) : '–'} label={st?.current === 1 ? 'día de racha' : 'días de racha'} color="var(--flame)" />
        <Stat icon="trophy" value={pts ? fmt(pts.total) : '–'} label="puntos totales" />
        <Stat icon="gift" value={pts ? fmt(pts.available) : '–'} label="disponibles" color="var(--prim-d)" />
      </div>
      <p className="t-cap" style={{ paddingTop: 10 }}>
        Los puntos totales definen el ranking. Los disponibles se gastan en premios y canjear no te baja de lugar.
        {st && st.best > st.current ? ` Tu mejor racha: ${st.best} días.` : ''}
      </p>

      <button type="button" className="row gap-8" style={{ paddingTop: 22, paddingBottom: 10, minHeight: 44 }} onClick={() => { haptic(); go('/insignias') }}>
        <h3 className="t-label grow" style={{ textAlign: 'left' }}>Insignias</h3>
        <span className="t-sm num">{badges ? `${earned.length} de ${badges.length}` : ''}</span>
        <Icon name="next" size={18} />
      </button>
      {!badges && <div className="card skeleton" style={{ height: 112, border: 0, boxShadow: 'none' }} />}
      {badges && badges.length > 0 && (
        <button type="button" className="card tap" style={{ padding: 12 }} onClick={() => { haptic(); go('/insignias') }} aria-label="Ver todas las insignias">
          <div className="row gap-8" style={{ justifyContent: 'space-around' }}>
            {shown.map((b) => <BadgeMedal key={b.id} b={b} size={56} />)}
          </div>
        </button>
      )}

      <div className="stack gap-12" style={{ paddingTop: 24 }}>
        <button type="button" className="btn gold block" onClick={() => { haptic(); go('/premios') }}><Icon name="gift" size={22} /> Canjear premios</button>
        <button type="button" className="btn ghost block plain" onClick={() => { haptic(); pinSheet.show() }}>
          <Icon name="lock" size={20} /> {me.has_pin ? 'Cambiar mi PIN' : 'Ponerle PIN a mi perfil'}
        </button>
        {me.role === 'admin' && (
          <button type="button" className="btn blue block plain" onClick={() => { haptic(); go('/admin') }}><Icon name="settings" size={20} /> Administración</button>
        )}
        <button type="button" className="btn ghost block plain" onClick={() => { haptic(); switcher.show() }}><Icon name="user" size={20} /> Cambiar de perfil</button>
      </div>
      <PinSheet onSaved={(m) => showFlash(m)} />
      {flash}
    </main>
  )
}

function Stat({ icon, value, label, color = 'var(--ink)' }: { icon: string; value: string; label: string; color?: string }) {
  return (
    <div className="card stack center gap-6" style={{ padding: '12px 6px' }}>
      <Icon name={icon} size={24} color={color} stroke={2.6} />
      <span className="num" style={{ fontSize: 24, fontWeight: 900, lineHeight: 1 }}>{value}</span>
      <span className="t-cap" style={{ textAlign: 'center' }}>{label}</span>
    </div>
  )
}

/** Cambiar, poner o quitar el PIN propio. */
function PinSheet({ onSaved }: { onSaved: (msg: string) => void }) {
  const sheet = useSheet('pin')
  const me = useMe()
  const qc = useQueryClient()
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  if (!me) return null
  const save = async (pin: string | null) => {
    const { error } = await supabase.rpc('set_profile_pin', { p_profile: me.id, p_pin: pin })
    if (error) throw error
    await qc.invalidateQueries({ queryKey: ['profiles'] })
    onSaved(pin ? 'PIN guardado' : 'PIN quitado')
    sheet.hide()
  }
  return (
    <Sheet open={sheet.open} onClose={sheet.hide} label="PIN de mi perfil">
      <div className="stack gap-12">
        <h2 className="t-lg">{me.has_pin ? 'Cambiar mi PIN' : 'Ponerle PIN a mi perfil'}</h2>
        {sheet.open && <PinFlow verifyProfile={me.has_pin ? me.id : undefined} onDone={save} />}
        <ErrorText>{err}</ErrorText>
        {me.has_pin && me.role !== 'admin' && (
          <button type="button" className="btn ghost block plain" disabled={busy} onClick={async () => {
            setBusy(true); setErr(null)
            try { await save(null) } catch (e) { setErr(errMsg(e)) } finally { setBusy(false) }
          }}>Quitar el PIN</button>
        )}
        {me.role === 'admin' && <p className="t-cap" style={{ textAlign: 'center' }}>Quien administra siempre necesita PIN.</p>}
      </div>
    </Sheet>
  )
}

// ---------------------------------------------------------------------
// Insignias (P15)
// ---------------------------------------------------------------------

const BADGE_ICON: Record<string, string> = {
  first: 'star', ten: 'check', same10: 'heart', week: 'cal', streak7: 'flame', featured: 'star',
  zones: 'home', reward: 'gift', hundred: 'trophy', streak30: 'flame', k1: 'trophy', k5: 'trophy',
}

export function BadgeMedal({ b, size = 64 }: { b: Badge; size?: number }) {
  return (
    <div className="stack center gap-6" style={{ width: size + 16 }}>
      <div style={{ width: size, height: size, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: b.earned ? 'var(--acc)' : 'var(--line-soft)', boxShadow: `0 4px 0 ${b.earned ? 'var(--acc-d)' : 'var(--line)'}` }}>
        <Icon name={BADGE_ICON[b.id] ?? 'star'} size={Math.round(size * 0.5)} stroke={2.6}
          color={b.earned ? 'var(--acc-ink)' : '#9A9A9A'} fill={b.earned && ['star', 'heart', 'flame'].includes(BADGE_ICON[b.id]) ? 'var(--acc)' : 'none'} />
      </div>
      <span className="t-cap" style={{ textAlign: 'center', color: b.earned ? 'var(--ink)' : 'var(--mute)', fontWeight: 800, lineHeight: 1.2 }}>{b.name}</span>
    </div>
  )
}

export function Insignias() {
  const { data: badges } = useBadges()
  const enter = useEnterClass('insignias')
  const earned = badges?.filter((b) => b.earned).length ?? 0
  return (
    <main className={`screen ui ${enter}`} style={{ paddingBottom: 'calc(var(--sab) + 32px)' }}>
      <TopBar title="Insignias" fallback="/perfil" />
      {badges && <p className="t-sm mute" style={{ paddingTop: 8 }}>{earned} de {badges.length} conseguidas</p>}
      <div className="badge-grid" style={{ paddingTop: 16 }}>
        {!badges && [0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="card skeleton" style={{ height: 150, border: 0, boxShadow: 'none' }} />)}
        {badges?.map((b, i) => (
          <div key={b.id} className="card stack center gap-8 rise-in" style={{ padding: '14px 6px 12px', ['--i' as string]: i }}
            aria-label={`${b.name}: ${b.earned ? 'conseguida' : `${b.progress} de ${b.goal}`}`}>
            <BadgeMedal b={b} size={56} />
            {b.earned
              ? <span className="pill green" style={{ fontSize: 12 }}>Conseguida</span>
              : <>
                  <div className="progress" style={{ height: 8, width: '80%' }}><i style={{ transform: `scaleX(${b.progress / b.goal})`, background: 'var(--acc)' }} /></div>
                  <span className="t-cap num">{fmt(b.progress)} / {fmt(b.goal)}</span>
                </>}
            <span className="t-cap" style={{ textAlign: 'center', fontSize: 12 }}>{b.description}</span>
          </div>
        ))}
      </div>
    </main>
  )
}

// ---------------------------------------------------------------------
// Premios (P14)
// ---------------------------------------------------------------------

export function Premios() {
  const me = useMe()
  const { profileId } = useSession()
  const { data: rewards } = useRewards()
  const { data: points } = usePoints()
  const { data: mine } = useRedemptions(profileId, 10)
  const redeem = useRedeem()
  const sheet = useSheet('canjear')
  const [picked, setPicked] = useState<Reward | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [flash, showFlash] = useFlash(3200)
  const enter = useEnterClass('premios')

  const pts = points?.find((p) => p.profile_id === me?.id)
  const available = pts?.available ?? 0

  return (
    <main className={`screen ui ${enter}`} style={{ paddingBottom: 'calc(var(--sab) + 32px)' }}>
      <TopBar title="Premios" fallback="/perfil" />
      <div className="card gold stack gap-4" style={{ padding: '14px 18px', marginTop: 12 }}>
        <span className="t-xl num">{pts ? fmt(available) : '–'} pts</span>
        <span className="t-cap" style={{ color: 'var(--acc-ink)' }}>disponibles · {pts ? fmt(pts.total) : '–'} totales para el ranking</span>
      </div>

      <h2 className="t-label" style={{ padding: '20px 0 10px' }}>Elige tu premio</h2>
      <div className="stack gap-10">
        {!rewards && [0, 1, 2].map((i) => <div key={i} className="card skeleton" style={{ height: 68, border: 0, boxShadow: 'none' }} />)}
        {rewards?.map((r, i) => {
          const missing = r.cost - available
          return (
            <div key={r.id} className="card list-row rise-in" style={{ ['--i' as string]: i }}>
              <div style={{ width: 44, height: 44, borderRadius: 14, flex: 'none', background: 'var(--acc)', boxShadow: '0 3px 0 var(--acc-d)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="gift" size={24} color="var(--acc-ink)" stroke={2.6} />
              </div>
              <div className="grow">
                <div className="t-sm">{r.name}</div>
                <div className="t-cap num">{fmt(r.cost)} pts</div>
              </div>
              {missing > 0 || !pts
                ? <span className="pill num" aria-label={`Te faltan ${missing} puntos`}>Faltan {fmt(Math.max(0, missing))}</span>
                : <button type="button" className="btn sm" onClick={() => { haptic(); setErr(null); setPicked(r); sheet.show() }}>Canjear</button>}
            </div>
          )
        })}
        {rewards?.length === 0 && <p className="t-body mute">Todavía no hay premios. Quien administra la casa puede crearlos.</p>}
      </div>

      {mine && mine.length > 0 && <>
        <h2 className="t-label" style={{ padding: '24px 0 10px' }}>Tus canjes</h2>
        <div className="card stack" style={{ padding: '4px 14px' }}>
          {mine.map((x, i) => (
            <div key={x.id} className="row gap-10" style={{ minHeight: 48, borderTop: i ? '2px solid var(--line-soft)' : undefined }}>
              <span className="t-sm grow">{x.reward_name}</span>
              <span className="t-cap">{ago(x.created_at)}</span>
              <span className="num" style={{ fontWeight: 900 }}>−{fmt(x.cost)}</span>
            </div>
          ))}
        </div>
      </>}

      <Sheet open={sheet.open && !!picked} onClose={sheet.hide} label="Canjear premio">
        {picked && (
          <div className="stack gap-16">
            <h2 className="t-lg">¿Canjear «{picked.name}»?</h2>
            <p className="t-body mute">
              Usas {fmt(picked.cost)} de tus {fmt(available)} puntos disponibles y te quedan {fmt(Math.max(0, available - picked.cost))}.
              Tu lugar en el ranking no cambia.
            </p>
            <ErrorText>{err}</ErrorText>
            <button type="button" className="btn gold block" disabled={redeem.isPending} onClick={async () => {
              haptic(); setErr(null)
              try {
                await redeem.mutateAsync(picked)
                sheet.hide()
                showFlash(`Canjeaste «${picked.name}». Avísale a la casa.`)
              } catch (e) { setErr(errMsg(e)) }
            }}>{redeem.isPending ? 'Canjeando…' : `Canjear por ${fmt(picked.cost)} pts`}</button>
            <button type="button" className="btn ghost block plain" onClick={sheet.hide}>Cancelar</button>
          </div>
        )}
      </Sheet>
      {flash}
    </main>
  )
}
