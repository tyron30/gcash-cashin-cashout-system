// Copies the receipt-scanner files from node_modules into public/ocr, so the website serves
// them itself (the site's security rules do not allow loading them from the internet).
// Runs automatically before "npm run dev" and "npm run build".
//   --strict  = fail (used for the real build) when something is missing
import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { coreDirCandidates, findFiles, firstExisting, isCoreFile, pickTrainedData } from './ocr-assets-lib.mjs'

const strict = process.argv.includes('--strict')
const root = process.cwd()
const out = join(root, 'public', 'ocr')

function fail(message) {
  console.warn(`\n[scanner] ${message}`)
  console.warn('[scanner] The receipt scanner will not work until this is fixed. Try:  npm install\n')
  process.exit(strict ? 1 : 0)
}

const workerFile = join(root, 'node_modules', 'tesseract.js', 'dist', 'worker.min.js')
if (!existsSync(workerFile)) fail('tesseract.js is not installed (worker.min.js not found).')

const coreDir = firstExisting(coreDirCandidates(root))
if (!coreDir) fail('tesseract.js-core is not installed.')
const coreFiles = readdirSync(coreDir).filter(isCoreFile)
if (coreFiles.length === 0) fail('No scanner engine files were found in tesseract.js-core.')

const dataFiles = findFiles(join(root, 'node_modules', '@tesseract.js-data', 'eng'), (name) => name === 'eng.traineddata.gz')
const langFile = pickTrainedData(dataFiles)
if (!langFile) fail('English reading data (@tesseract.js-data/eng) is not installed.')

mkdirSync(join(out, 'lang'), { recursive: true })

function copyIfChanged(from, to) {
  if (existsSync(to) && statSync(to).size === statSync(from).size) return
  copyFileSync(from, to)
}

copyIfChanged(workerFile, join(out, 'worker.min.js'))
for (const name of coreFiles) copyIfChanged(join(coreDir, name), join(out, name))
copyIfChanged(langFile, join(out, 'lang', 'eng.traineddata.gz'))

writeFileSync(
  join(out, 'manifest.json'),
  JSON.stringify({ worker: 'worker.min.js', core: coreFiles, lang: 'lang/eng.traineddata.gz' }, null, 2),
)
console.log(`[scanner] Copied ${coreFiles.length + 2} files to public/ocr`)
