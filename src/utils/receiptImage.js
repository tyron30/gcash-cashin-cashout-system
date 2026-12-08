// The receipt picture that is SAVED with a transaction as supporting evidence.
// It is a colour copy, big enough to read, and small enough to store (about 50-190 KB).
// The database applies the same limits again.

export const EVIDENCE_MAX_SIDE = 1600 // longest side, in pixels
export const EVIDENCE_TARGET_CHARS = 260000 // what the app aims for
export const EVIDENCE_MAX_CHARS = 400000 // the database limit

const PATTERN = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/

// The same rule as the database (it also checks the real file type bytes).
export function isValidReceiptDataUrl(value) {
  return typeof value === 'string' && value.length <= EVIDENCE_MAX_CHARS && PATTERN.test(value)
}

// Scales down to fit, keeps the shape, never scales up.
export function evidenceSize(width, height, maxSide = EVIDENCE_MAX_SIDE) {
  if (!(width > 0) || !(height > 0)) throw new Error('That picture has no size.')
  const scale = Math.min(1, maxSide / Math.max(width, height))
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}

// Tried in order until the picture is small enough. Each step is smaller than the one before.
export const EVIDENCE_STEPS = [
  { scale: 1, quality: 0.7 },
  { scale: 1, quality: 0.55 },
  { scale: 0.8, quality: 0.55 },
  { scale: 0.65, quality: 0.5 },
  { scale: 0.5, quality: 0.5 },
]

// Roughly how many bytes a data URL holds once decoded.
export function dataUrlBytes(dataUrl) {
  const body = String(dataUrl ?? '').split(',')[1] ?? ''
  const padding = (body.match(/=+$/) ?? [''])[0].length
  return Math.max(0, Math.floor((body.length * 3) / 4) - padding)
}

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
