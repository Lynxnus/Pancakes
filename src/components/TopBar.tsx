import type { ReactNode } from 'react'
import { Icon } from './Icon'
import { useBack } from '../lib/native'

export function TopBar({ title, right, fallback = '/app', progress }:
  { title?: string; right?: ReactNode; fallback?: string; progress?: number }) {
  const back = useBack(fallback)
  return (
    <div className="topbar">
      <button type="button" className="iconbtn" aria-label="Volver" onClick={back}>
        <Icon name="back" size={22} />
      </button>
      {progress != null
        ? <div className="progress grow"><i style={{ width: `${Math.round(progress * 100)}%` }} /></div>
        : <h1 className="t-lg grow">{title}</h1>}
      {right}
    </div>
  )
}
