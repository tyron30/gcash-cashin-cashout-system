// Small helpers for the receipt scanner. Pure functions, so they can be tested.

// Makes a picture easier to read: grey, light background, strong contrast.
// A dark-mode screenshot (light text on a dark background) is flipped first.
// `data` is canvas pixel data (RGBA). It is changed in place.
export function preprocessPixels(data, width, height) {
  const count = width * height
  if (count <= 0) return { inverted: false, mean: 0 }

  const gray = new Uint8ClampedArray(count)
  let sum = 0
  for (let i = 0, p = 0; i < count; i += 1, p += 4) {
    const value = Math.round(0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2])
    gray[i] = value
    sum += value
  }
  const mean = sum / count
  const inverted = mean < 110

  const histogram = new Array(256).fill(0)
  for (let i = 0; i < count; i += 1) histogram[inverted ? 255 - gray[i] : gray[i]] += 1

  // Ignore the darkest and lightest 1% so one speck cannot ruin the contrast.
  const cut = count * 0.01
  let low = 0
  let seen = 0
  while (low < 255 && seen + histogram[low] <= cut) seen += histogram[low++]
  let high = 255
  seen = 0
  while (high > 0 && seen + histogram[high] <= cut) seen += histogram[high--]
  const range = Math.max(1, high - low)

  for (let i = 0, p = 0; i < count; i += 1, p += 4) {
    const base = inverted ? 255 - gray[i] : gray[i]
    const value = Math.min(255, Math.max(0, Math.round(((base - low) * 255) / range)))
    data[p] = value
    data[p + 1] = value
    data[p + 2] = value
    data[p + 3] = 255
  }
  return { inverted, mean }
}

// How much to resize a picture before reading it: shrink huge photos, enlarge tiny screenshots.
export function targetScale(width, height, { maxSide = 3000, minWidth = 700, enlargeTo = 1000 } = {}) {
  if (!(width > 0) || !(height > 0)) return 1
  const longest = Math.max(width, height)
  if (longest > maxSide) return maxSide / longest
  if (width < minWidth) return Math.min(2, enlargeTo / width)
  return 1
}

// Where to cut out a line of text, and how much to enlarge it (small print reads badly).
export function cropPlan(box, canvasWidth, canvasHeight, { targetHeight = 100, maxScale = 4 } = {}) {
  const height = Math.max(1, box.y1 - box.y0)
  const padX = Math.max(6, Math.round(height * 0.5))
  const padY = Math.max(4, Math.round(height * 0.35))
  const sx = Math.max(0, Math.floor(box.x0 - padX))
  const sy = Math.max(0, Math.floor(box.y0 - padY))
  const sw = Math.max(1, Math.min(canvasWidth - sx, Math.ceil(box.x1 + padX) - sx))
  const sh = Math.max(1, Math.min(canvasHeight - sy, Math.ceil(box.y1 + padY) - sy))
  const scale = Math.min(maxScale, Math.max(1, targetHeight / sh))
  return { sx, sy, sw, sh, outWidth: Math.round(sw * scale), outHeight: Math.round(sh * scale), scale }
}

// Words for the progress line, from the reading engine's status messages.
export function describeProgress(message) {
  if (message?.status === 'recognizing text') {
    const percent = Math.max(0, Math.min(100, Math.round((message.progress ?? 0) * 100)))
    return { percent, text: `Reading the receipt… ${percent}%` }
  }
  return { percent: null, text: 'Getting the scanner ready (first time only)…' }
}

// 1 -> "just now", 5 -> "5 minutes ago", 150 -> "3 hours ago", 3000 -> "2 days ago"
export function humanAge(minutes) {
  if (minutes === null || minutes === undefined || Number.isNaN(minutes)) return ''
  if (minutes < 2) return 'just now'
  if (minutes < 60) return `${minutes} minutes ago`
  if (minutes < 1440) {
    const hours = Math.round(minutes / 60)
    return `${hours} ${hours === 1 ? 'hour' : 'hours'} ago`
  }
  const days = Math.round(minutes / 1440)
  return `${days} ${days === 1 ? 'day' : 'days'} ago`
}
