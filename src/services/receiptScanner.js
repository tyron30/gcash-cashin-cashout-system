// Reads a receipt picture ON THIS DEVICE. The picture is never uploaded or saved.
// The reading engine (tesseract.js) is loaded only when someone first uses the scanner.
// Its files are served from this website's own /ocr folder (see scripts/copy-ocr-assets.mjs).

import { parseReceipt, rowsFromText, rowsFromWords } from '../utils/receiptParser'
import { EVIDENCE_STEPS, EVIDENCE_TARGET_CHARS, evidenceSize, isValidReceiptDataUrl } from '../utils/receiptImage'
import { preprocessPixels, targetScale } from '../utils/scanSupport'

const OCR_BASE = '/ocr'
const MAX_FILE_BYTES = 15 * 1024 * 1024
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/heic', 'image/heif']

let workerPromise = null
let progressHandler = null

// Explains exactly what is missing if the scanner cannot start.
export async function checkScannerFiles() {
  try {
    const response = await fetch(`${OCR_BASE}/manifest.json`, { cache: 'no-store' })
    if (!response.ok) return { ok: false, problem: 'The scanner files are not installed on this site yet. Run "npm install", then restart the app (or redeploy).' }
    const manifest = await response.json()
    const lang = await fetch(`${OCR_BASE}/${manifest.lang}`, { method: 'HEAD' })
    const worker = await fetch(`${OCR_BASE}/${manifest.worker}`, { method: 'HEAD' })
    if (!lang.ok || !worker.ok) return { ok: false, problem: 'Some scanner files are missing. Run "npm install", then restart the app (or redeploy).' }
    return { ok: true }
  } catch {
    return { ok: false, problem: 'Could not load the scanner. Check your internet connection and try again.' }
  }
}

function getWorker() {
  if (!workerPromise) {
    workerPromise = (async () => {
      const { createWorker } = await import('tesseract.js')
      return createWorker('eng', 1, {
        workerPath: `${OCR_BASE}/worker.min.js`,
        corePath: OCR_BASE,
        langPath: `${OCR_BASE}/lang`,
        workerBlobURL: false, // the site's security rules do not allow blob: workers
        gzip: true,
        logger: (message) => progressHandler?.(message),
      })
    })().catch((error) => {
      workerPromise = null // try again next time
      throw error
    })
  }
  return workerPromise
}

async function loadBitmap(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(file) // also turns phone photos the right way up
    } catch {
      // fall through to the older method
    }
  }
  const source = await new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = () => reject(new Error('That file could not be read.'))
    reader.readAsDataURL(file) // data: addresses are allowed by the site's security rules; blob: is not
  })
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('That file could not be read as a picture.'))
    image.src = source
  })
}

// The colour picture that gets SAVED with the transaction as evidence: readable, but small.
function makeEvidence(sourceCanvas) {
  const { width, height } = evidenceSize(sourceCanvas.width, sourceCanvas.height)
  for (const step of EVIDENCE_STEPS) {
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(width * step.scale))
    canvas.height = Math.max(1, Math.round(height * step.scale))
    const context = canvas.getContext('2d')
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(sourceCanvas, 0, 0, canvas.width, canvas.height)
    const data = canvas.toDataURL('image/jpeg', step.quality)
    if (data.length <= EVIDENCE_TARGET_CHARS && isValidReceiptDataUrl(data)) return data
  }
  throw new Error('That picture is too detailed to save. Try a simpler photo, or a screenshot.')
}

// Draws the picture on a canvas at a good size, with a white background, ready for reading.
async function prepareCanvas(file) {
  const bitmap = await loadBitmap(file)
  const width = bitmap.width ?? bitmap.naturalWidth
  const height = bitmap.height ?? bitmap.naturalHeight
  const scale = targetScale(width, height)

  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  const context = canvas.getContext('2d', { willReadFrequently: true })
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close?.()

  // Keep a clean colour copy BEFORE the picture is made grey for reading.
  let evidence = null
  let evidenceProblem = ''
  try {
    evidence = makeEvidence(canvas)
  } catch (error) {
    evidenceProblem = error.message
  }

  // A small picture to show the person what was scanned (a data: image, never uploaded).
  const thumbScale = Math.min(1, 160 / Math.max(canvas.width, canvas.height))
  const thumbCanvas = document.createElement('canvas')
  thumbCanvas.width = Math.max(1, Math.round(canvas.width * thumbScale))
  thumbCanvas.height = Math.max(1, Math.round(canvas.height * thumbScale))
  thumbCanvas.getContext('2d').drawImage(canvas, 0, 0, thumbCanvas.width, thumbCanvas.height)
  const thumb = thumbCanvas.toDataURL('image/jpeg', 0.6)

  const pixels = context.getImageData(0, 0, canvas.width, canvas.height)
  preprocessPixels(pixels.data, canvas.width, canvas.height)
  context.putImageData(pixels, 0, 0)

  return { canvas, thumb, evidence, evidenceProblem }
}

export function validateScanFile(file) {
  if (!file) return 'Choose a picture.'
  if (file.type && !IMAGE_TYPES.includes(file.type)) return 'Use a photo or screenshot (PNG, JPG, or WebP).'
  if (file.size > MAX_FILE_BYTES) return 'That picture is too big. Choose one under 15 MB.'
  return ''
}

// Returns { fields, rows, text, thumb }. Throws a short, friendly Error on failure.
export async function scanReceipt(file, { onProgress } = {}) {
  const problem = validateScanFile(file)
  if (problem) throw new Error(problem)

  progressHandler = onProgress ?? null
  try {
    const { canvas, thumb, evidence, evidenceProblem } = await prepareCanvas(file)

    let worker
    try {
      worker = await getWorker()
    } catch (error) {
      const check = await checkScannerFiles()
      throw new Error(check.ok ? 'The scanner could not start. Refresh the page and try again.' : check.problem)
    }

    const { data } = await worker.recognize(canvas)
    const wordRows = rowsFromWords(data.words)
    const textRows = rowsFromText(data.text)

    // Reading by position is best for two-column receipts; plain text is the backup. Keep whichever found more.
    const fromWords = parseReceipt(wordRows)
    const fromText = parseReceipt(textRows)
    const useWords = fromWords.found >= fromText.found
    return {
      fields: useWords ? fromWords : fromText,
      rows: useWords ? wordRows : textRows,
      text: data.text ?? '',
      thumb,
      evidence, // the picture to save with the transaction (a data: address), or null
      evidenceProblem,
    }
  } finally {
    progressHandler = null
  }
}

// For adding a receipt picture to a transaction later (no reading needed).
export async function prepareEvidenceFromFile(file) {
  const problem = validateScanFile(file)
  if (problem) throw new Error(problem)
  const bitmap = await loadBitmap(file)
  const width = bitmap.width ?? bitmap.naturalWidth
  const height = bitmap.height ?? bitmap.naturalHeight
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, width)
  canvas.height = Math.max(1, height)
  const context = canvas.getContext('2d')
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(bitmap, 0, 0)
  bitmap.close?.()
  return makeEvidence(canvas)
}
