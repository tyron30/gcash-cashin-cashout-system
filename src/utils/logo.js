// Preparing the business logo. The browser shrinks the picture BEFORE it is sent,
// and the database checks it again.

export const LOGO_MAX_SIDE = 256
export const LOGO_MAX_CHARS = 150000 // same limit as the database
export const LOGO_TARGET_CHARS = 140000 // leave some room
export const LOGO_MAX_FILE_BYTES = 8 * 1024 * 1024
export const LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp']

// SVG is refused on purpose: it can carry scripts.
export function validateLogoFile(file) {
  if (!file) return 'Choose a picture.'
  if (!LOGO_TYPES.includes(file.type)) return 'Use a PNG, JPG, or WebP picture.'
  if (file.size > LOGO_MAX_FILE_BYTES) return 'That picture is too big. Choose one under 8 MB.'
  return ''
}

// Scales down to fit inside maxSide x maxSide, keeping the shape. Never scales up.
export function fitWithin(width, height, maxSide = LOGO_MAX_SIDE) {
  if (!(width > 0) || !(height > 0)) throw new Error('That picture has no size.')
  const scale = Math.min(1, maxSide / Math.max(width, height))
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}

const LOGO_PATTERN = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/

// The same rule the database applies.
export function isValidLogoDataUrl(value) {
  return typeof value === 'string' && value.length <= LOGO_MAX_CHARS && LOGO_PATTERN.test(value)
}

// Browser only. Reads the file, shrinks it on a canvas, and returns a small data URL.
// (Uses FileReader, not a blob: address, because the site's security policy allows data: pictures only.)
export async function prepareLogo(file) {
  const problem = validateLogoFile(file)
  if (problem) throw new Error(problem)

  const source = await new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = () => reject(new Error('That file could not be read.'))
    reader.readAsDataURL(file)
  })

  const image = await new Promise((resolve, reject) => {
    const element = new Image()
    element.onload = () => resolve(element)
    element.onerror = () => reject(new Error('That file could not be read as a picture.'))
    element.src = source
  })

  for (const side of [LOGO_MAX_SIDE, 192, 128, 96]) {
    const { width, height } = fitWithin(image.naturalWidth, image.naturalHeight, side)
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    canvas.getContext('2d').drawImage(image, 0, 0, width, height)

    for (const type of ['image/png', 'image/webp']) {
      const data = canvas.toDataURL(type, 0.9)
      // Some browsers quietly fall back to PNG, so check what we really got.
      if (data.startsWith(`data:${type};`) && data.length <= LOGO_TARGET_CHARS && isValidLogoDataUrl(data)) return data
    }
  }
  throw new Error('That picture is too detailed. Try a simpler logo.')
}
