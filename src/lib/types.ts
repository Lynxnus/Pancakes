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
  /** v1.9: packs de cantidades que usa la tarea. Falta en cachés anteriores. */
  task_packs?: TaskPack[]
}

/** v1.9: ítem que se cuenta al registrar. El estándar vale 1x; el peso es una proporción de esfuerzo. */
export interface PackItem {
  id: string; pack_id: string; name: string; label: string; standard: boolean
  weight: number; curve: number; max_qty: number; control: 'stepper' | 'slider'
  calibrated: boolean; sort_order: number; archived: boolean
}
export interface Pack { id: string; name: string; icon: string; sort_order: number; archived: boolean; items: PackItem[] }
/** Uso de un pack en una tarea: su escala (puntos por unidad de esfuerzo), ancla y ajustes propios. */
export interface TaskPack {
  task_id: string; pack_id: string; scale: number
  anchor: Record<string, number> | null; anchor_points: number | null
  item_weights: Record<string, number>; excluded_items: string[]; sort_order: number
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
  /** v1.9: cantidades por ítem de pack. */
  quantities?: Record<string, number>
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
