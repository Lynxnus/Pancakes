// Emojis de las tareas: sugerencia por palabras clave (español de Chile) y equivalencias
// de los íconos dibujados que se usaban hasta la v1.8 (los registros antiguos los conservan).

/** Nombres de íconos antiguos → emoji. Debe coincidir con la migración 20261214000000_cantidades.sql. */
export const LEGACY_ICONS: Record<string, string> = {
  dish: '🍽️', broom: '🧹', trash: '🗑️', table: '🪑', laundry: '🧺', bed: '🛏️', leaf: '🪴', pot: '🍳',
  dog: '🐕', window: '🪟', bath: '🛁', cart: '🛒', spray: '🧴', home: '🏠', star: '⭐',
}

/** Muestra cualquier ícono guardado como emoji (los nombres antiguos se traducen). */
export function toEmoji(icon: string | null | undefined) {
  if (!icon) return '⭐'
  if (/^[a-z_-]+$/.test(icon)) return LEGACY_ICONS[icon] ?? '⭐'
  return icon
}

/** Minúsculas, sin tildes ni signos. */
export function normalize(s: string) {
  return s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9ñ ]+/g, ' ').trim()
}

/** Plural simple → singular ("platos" → "plato", "sabanas" → "sabana", "luces" → "luz"). */
function singular(w: string) {
  if (w.length > 4 && w.endsWith('ces')) return w.slice(0, -3) + 'z'
  if (w.length > 4 && /(ones|ores|eles|ales|anes|enes)$/.test(w)) return w.slice(0, -2)
  if (w.length > 3 && w.endsWith('s')) return w.slice(0, -1)
  return w
}

// Palabra clave → emoji. Las frases de varias palabras pesan más que una sola.
const KEYWORDS: [string, string][] = [
  // Cocina y comida
  ['loza', '🍽️'], ['plato', '🍽️'], ['olla', '🍽️'], ['vaso', '🍽️'], ['taza', '🍽️'], ['cubierto', '🍽️'], ['servicio', '🍽️'],
  ['lavaloza', '🍽️'], ['lavavajilla', '🍽️'], ['secador', '🍽️'], ['sarten', '🍳'], ['cocinar', '🍳'], ['cocina', '🍳'],
  ['almuerzo', '🍳'], ['cena', '🍳'], ['once', '🫖'], ['desayuno', '🍳'], ['comida', '🍳'], ['huevo', '🍳'], ['tetera', '🫖'],
  ['cafe', '☕'], ['pan', '🍞'], ['tostada', '🍞'], ['leche', '🥛'], ['mesa', '🪑'], ['poner la mesa', '🪑'],
  ['recoger la mesa', '🍽️'], ['levantar la mesa', '🍽️'], ['refri', '🧊'], ['refrigerador', '🧊'], ['congelador', '🧊'],
  ['hielo', '🧊'], ['microonda', '🍳'], ['horno', '🍳'], ['colacion', '🥪'], ['sandwich', '🥪'], ['fruta', '🍎'],
  ['verdura', '🥕'], ['ensalada', '🥗'], ['pelar', '🥕'], ['picar', '🔪'], ['cuchillo', '🔪'], ['postre', '🍰'],
  ['torta', '🍰'], ['queque', '🍰'], ['galleta', '🍪'], ['jugo', '🧃'], ['agua', '💧'], ['botella', '🍼'], ['mamadera', '🍼'],
  ['despensa', '🥫'], ['alacena', '🥫'], ['conserva', '🥫'],
  // Limpieza
  ['barrer', '🧹'], ['escoba', '🧹'], ['pala', '🧹'], ['polvo', '🧹'], ['sacudir', '🪶'], ['plumero', '🪶'], ['trapear', '🪣'],
  ['trapero', '🪣'], ['mopa', '🪣'], ['balde', '🪣'], ['piso', '🪣'], ['aspirar', '🧹'], ['aspiradora', '🧹'], ['limpiar', '🧽'],
  ['limpieza', '🧽'], ['esponja', '🧽'], ['fregar', '🧽'], ['jabon', '🧼'], ['desinfectar', '🧴'], ['cloro', '🧴'],
  ['basura', '🗑️'], ['bolsa', '🗑️'], ['basurero', '🗑️'], ['reciclar', '♻️'], ['reciclaje', '♻️'], ['carton', '📦'],
  ['vidrio', '🪟'], ['ventana', '🪟'], ['espejo', '🪞'], ['cortina', '🪟'], ['bano', '🚽'], ['wc', '🚽'], ['inodoro', '🚽'],
  ['taza del bano', '🚽'], ['ducha', '🚿'], ['tina', '🛁'], ['lavamano', '🚰'], ['lavaplato', '🚰'], ['llave', '🚰'],
  ['ordenar', '🧺'], ['orden', '🧺'], ['guardar', '📦'], ['caja', '📦'], ['closet', '🚪'], ['puerta', '🚪'], ['mueble', '🛋️'],
  ['sillon', '🛋️'], ['sofa', '🛋️'], ['living', '🛋️'], ['cojin', '🛋️'], ['comedor', '🪑'], ['silla', '🪑'], ['escalera', '🪜'],
  ['pieza', '🛏️'], ['dormitorio', '🛏️'], ['cama', '🛏️'], ['hacer la cama', '🛏️'], ['sabana', '🛏️'], ['almohada', '🛏️'],
  ['frazada', '🛏️'], ['cubrecama', '🛏️'], ['plumon', '🛏️'],
  // Ropa
  ['ropa', '👕'], ['lavar ropa', '🧺'], ['lavadora', '🧺'], ['secadora', '🧺'], ['tender', '🧺'], ['colgar', '🧺'],
  ['doblar', '👕'], ['planchar', '👔'], ['plancha', '👔'], ['camisa', '👔'], ['polera', '👕'], ['pantalon', '👖'],
  ['calcetin', '🧦'], ['zapato', '👟'], ['zapatilla', '👟'], ['uniforme', '👔'], ['canasto', '🧺'], ['costura', '🪡'],
  ['coser', '🪡'], ['boton', '🪡'],
  // Mascotas
  ['perro', '🐕'], ['perrito', '🐕'], ['pasear', '🐕'], ['paseo', '🐕'], ['mascota', '🐾'], ['gato', '🐈'], ['arena', '🐈'],
  ['pez', '🐟'], ['pecera', '🐟'], ['acuario', '🐟'], ['pajaro', '🐦'], ['jaula', '🐦'], ['conejo', '🐇'], ['hamster', '🐹'],
  ['caca', '💩'], ['popo', '💩'],
  // Exterior
  ['regar', '🪴'], ['planta', '🪴'], ['macetero', '🪴'], ['jardin', '🌱'], ['pasto', '🌱'], ['cortar el pasto', '🌱'],
  ['patio', '🌳'], ['terraza', '🌳'], ['balcon', '🌳'], ['hoja', '🍂'], ['rastrillar', '🍂'], ['arbol', '🌳'], ['huerto', '🥕'],
  ['piscina', '🏊'], ['auto', '🚗'], ['lavar el auto', '🚗'], ['bencina', '⛽'], ['bicicleta', '🚲'], ['bici', '🚲'],
  ['garage', '🚗'], ['garaje', '🚗'], ['bodega', '📦'], ['compra', '🛒'], ['compras', '🛒'], ['supermercado', '🛒'],
  ['feria', '🛒'], ['almacen', '🛒'], ['mercadeo', '🛒'], ['correo', '📬'], ['carta', '📬'], ['paquete', '📦'],
  ['vereda', '🏘️'], ['nieve', '❄️'], ['lena', '🪵'], ['estufa', '🔥'], ['chimenea', '🔥'], ['parrilla', '🔥'],
  ['asado', '🔥'],
  // Cuidado personal y niños
  ['diente', '🪥'], ['dientes', '🪥'], ['cepillar', '🪥'], ['cepillo', '🪥'], ['banarse', '🛁'], ['bano de tina', '🛁'],
  ['duchar', '🚿'], ['ducharse', '🚿'], ['pelo', '💇'], ['peinar', '💇'], ['peinarse', '💇'], ['manos', '🧼'],
  ['lavarse', '🧼'], ['remedio', '💊'], ['medicamento', '💊'], ['vitamina', '💊'], ['pijama', '🛌'], ['dormir', '🛌'],
  ['siesta', '🛌'], ['vestirse', '👕'], ['tarea', '📚'], ['tareas del colegio', '📚'], ['estudiar', '📚'], ['leer', '📖'],
  ['lectura', '📖'], ['libro', '📖'], ['colegio', '🎒'], ['mochila', '🎒'], ['juguete', '🧸'], ['jugar', '🧸'], ['lego', '🧸'],
  ['bebe', '🍼'], ['guagua', '🍼'], ['panal', '🍼'], ['cuidar', '🤝'], ['ayudar', '🤝'],
  ['ejercicio', '🏃'], ['deporte', '⚽'], ['piano', '🎹'], ['musica', '🎵'], ['practicar', '🎵'],
  // Casa y arreglos
  ['casa', '🏠'], ['hogar', '🏠'], ['arreglar', '🔧'], ['reparar', '🔧'], ['herramienta', '🔧'], ['ampolleta', '💡'], ['luz', '💡'],
  ['luces', '💡'], ['pintar', '🎨'], ['pared', '🧱'], ['enchufe', '🔌'], ['cargador', '🔌'], ['computador', '💻'], ['tele', '📺'],
  ['television', '📺'], ['control', '📺'], ['pagar', '💵'], ['cuenta', '🧾'], ['boleta', '🧾'],
]

const PHRASES = KEYWORDS.filter(([k]) => k.includes(' ')).map(([k, e]) => [normalize(k), e] as const)
const WORDS = new Map(KEYWORDS.filter(([k]) => !k.includes(' ')).map(([k, e]) => [normalize(k), e]))

/** Emojis del hogar por categoría para la grilla "Más…". */
export const EMOJI_CATEGORIES: { name: string; emojis: string[] }[] = [
  { name: 'Cocina', emojis: ['🍽️', '🍳', '🥘', '🫖', '☕', '🥛', '🍞', '🧊', '🥪', '🍎', '🥕', '🥗', '🔪', '🍰', '🧃', '🥫'] },
  { name: 'Limpieza', emojis: ['🧹', '🧽', '🧼', '🪣', '🧴', '🗑️', '♻️', '🪟', '🪞', '🚽', '🚿', '🛁', '🚰', '🪶', '📦', '🛋️'] },
  { name: 'Ropa', emojis: ['👕', '🧺', '👔', '👖', '🧦', '👟', '🪡', '🛏️'] },
  { name: 'Mascotas', emojis: ['🐕', '🐈', '🐾', '🐟', '🐦', '🐇', '🐹', '🦴'] },
  { name: 'Exterior', emojis: ['🪴', '🌱', '🌳', '🍂', '🚗', '🚲', '🛒', '📬', '🔥', '🪵', '🏊', '❄️'] },
  { name: 'Cuidado personal', emojis: ['🪥', '🛌', '💇', '💊', '📚', '📖', '🎒', '🧸', '🍼', '🏃', '⚽', '🎹'] },
  { name: 'Casa', emojis: ['🏠', '🔧', '💡', '🎨', '🔌', '💻', '📺', '🧾', '💵', '🎁', '🤝', '⭐'] },
]

/**
 * Hasta 3 emojis para un nombre de tarea. Gana una frase completa, luego la primera palabra
 * que coincida (en orden del nombre); después se completan con los más usados en la casa.
 */
export function suggestEmojis(name: string, popular: string[] = []): string[] {
  const n = normalize(name)
  const out: string[] = []
  const add = (e: string) => { if (!out.includes(e)) out.push(e) }
  if (n) {
    for (const [p, e] of PHRASES) if ((' ' + n + ' ').includes(' ' + p + ' ')) add(e)
    for (const w of n.split(/\s+/)) {
      const e = WORDS.get(w) ?? WORDS.get(singular(w))
      if (e) add(e)
    }
  }
  for (const e of popular) add(e)
  for (const e of ['🧹', '🧽', '⭐']) add(e)
  return out.slice(0, 3)
}

/** True si el nombre tiene al menos una palabra del diccionario. */
export function hasKeyword(name: string) {
  const n = normalize(name)
  return PHRASES.some(([p]) => (' ' + n + ' ').includes(' ' + p + ' ')) || n.split(/\s+/).some((w) => WORDS.has(w) || WORDS.has(singular(w)))
}

/** Un emoji pegado: el primer grafema, como máximo 16 bytes (lo que acepta el servidor). */
export function firstEmoji(s: string) {
  const seg = new Intl.Segmenter('es', { granularity: 'grapheme' })
  for (const { segment } of seg.segment(s.trim())) {
    if (new TextEncoder().encode(segment).length <= 16 && !/^[\p{L}\p{N}\s]$/u.test(segment)) return segment
    break
  }
  return null
}
