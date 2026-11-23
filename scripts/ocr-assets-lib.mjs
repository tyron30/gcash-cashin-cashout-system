// Helpers for copying the scanner (OCR) files into public/ocr. Kept separate so they can be tested.
import { existsSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

// All files under `dir` (up to a few levels deep) that pass `test(name, fullPath)`.
export function findFiles(dir, test, depth = 0, found = []) {
  if (depth > 6 || !existsSync(dir)) return found
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) findFiles(full, test, depth + 1, found)
    else if (test(name, full)) found.push(full)
  }
  return found
}

// Prefer the small/fast English data. Any other copy is the fallback.
export function pickTrainedData(paths) {
  const order = ['best_int', 'fast']
  for (const keyword of order) {
    const hit = paths.find((p) => p.includes(keyword))
    if (hit) return hit
  }
  return paths[0] ?? null
}

export const isCoreFile = (name) => /^tesseract-core.*\.(js|wasm)$/.test(name)

export function firstExisting(paths) {
  return paths.find((p) => existsSync(p)) ?? null
}

export function coreDirCandidates(root) {
  return [
    join(root, 'node_modules', 'tesseract.js-core'),
    join(root, 'node_modules', 'tesseract.js', 'node_modules', 'tesseract.js-core'),
  ]
}
