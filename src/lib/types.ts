export type Role = 'admin' | 'member'

export interface Profile {
  id: string
  name: string
  color: string
  role: Role
  points_multiplier: number
  has_pin: boolean
  sort_order: number
  archived: boolean
}

export interface Zone { id: string; name: string; sort_order: number; archived: boolean }

export type FieldKind = 'zone' | 'yesno' | 'note' | 'choice'
export interface ChoiceOption { id: string; label: string; points: number }
export interface TaskField {
  id: string; task_id: string; kind: FieldKind; label: string; sort_order: number
  /** Solo 'choice'. Puede faltar en la caché de versiones anteriores. */
  options?: ChoiceOption[]
  /** Solo 'yesno': puntos que se suman si responde "Sí". */
  yes_points?: number
}

export interface Task {
  id: string
  name: string
  icon: string
  points: number
  sort_order: number
  archived: boolean
  task_fields: TaskField[]
}

export interface Household {
  id: number
  name: string
  timezone: string
  featured_task_id: string | null
  featured_multiplier: number
  featured_on: string | null
  /** v1.6: cada registro necesita el PIN de otra persona. Falta en cachés antiguas. */
  approval_required?: boolean
}

export interface Reaction { log_id: string; profile_id: string; kind: ReactionKind; created_at: string }
export type ReactionKind = 'heart' | 'star' | 'flame'

export interface Log {
  id: string
  profile_id: string
  task_id: string | null
  task_name: string
  task_icon: string
  base_points: number
  multiplier: number
  points: number
  featured: boolean
  zone_id: string | null
  answers: Record<string, string | boolean>
  note: string | null
  logged_on: string
  created_at: string
  /** v1.6: quién aprobó (solo en consultas de administración). */
  approved_by?: string | null
}

export interface FeedLog extends Log { reactions: Reaction[] }

export interface Reward { id: string; name: string; cost: number; sort_order: number; archived: boolean }

export interface LeaderRow { profile_id: string; points: number; logs: number }
export interface PointsRow { profile_id: string; total: number; spent: number; available: number }
export interface StreakRow { profile_id: string; current: number; best: number; last_day: string | null }

export interface Redemption { id: string; profile_id: string; reward_id: string | null; reward_name: string; cost: number; created_at: string }

export interface Badge { id: string; name: string; description: string; progress: number; goal: number; earned: boolean }

export interface Device { user_id: string; active_profile_id: string | null; label: string | null; joined_at: string; last_seen_at: string }
