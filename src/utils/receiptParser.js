// Finds the reference number, amount, name and date inside the text read from a GCash receipt.
// Pure functions (no camera, no network), so they can be tested with sample text.
//
// IMPORTANT: this only SUGGESTS values. The person always checks them before saving.
// Mobile numbers are never extracted or kept.

import { toManilaTimestamp } from './date'
import { cleanText, normalizeReference, validateName } from './validation'

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 }
const MONTH_WORD = '(jan|feb|mar|apr|may|jun|jul|aug|sept|sep|oct|nov|dec)[a-z]*\\.?'
const CURRENCY = '(?:PHP|Php|php|PHp|₱|P|£)?'
const MAX_AMOUNT = 999999.99

// ---------------------------------------------------------------------------
// 1) Words with positions -> text rows.
// Receipts put labels on the left and values on the right. Reading by position
// keeps "Amount" and "500.00" on the same row.
// ---------------------------------------------------------------------------
export function rowBoxesFromWords(words) {
  const usable = (words ?? []).filter((w) => w && String(w.text ?? '').trim() && w.bbox)
  if (usable.length === 0) return []

  const heights = usable
    .map((w) => w.bbox.y1 - w.bbox.y0)
    .filter((h) => h > 0)
    .sort((a, b) => a - b)
  const median = heights.length ? heights[Math.floor(heights.length / 2)] : 10
  const tolerance = Math.max(4, median * 0.6)

  const items = usable
    .map((w) => ({
      text: String(w.text).trim(),
      x0: w.bbox.x0,
      y0: w.bbox.y0,
      x1: w.bbox.x1,
      y1: w.bbox.y1,
      yc: (w.bbox.y0 + w.bbox.y1) / 2,
    }))
    .sort((a, b) => a.yc - b.yc)

  const rows = []
  for (const item of items) {
    const last = rows[rows.length - 1]
    if (last && Math.abs(item.yc - last.yc) <= tolerance) {
      last.items.push(item)
      last.yc = (last.yc * (last.items.length - 1) + item.yc) / last.items.length
    } else {
      rows.push({ yc: item.yc, items: [item] })
    }
  }
  return rows.map((row) => {
    const words = row.items.sort((a, b) => a.x0 - b.x0)
    return { text: words.map((w) => w.text).join(' '), words }
  })
}

export function rowsFromWords(words) {
  return rowBoxesFromWords(words)
    .map((row) => row.text)
    .filter(Boolean)
}

export function rowsFromText(text) {
  return String(text ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
}

// ---------------------------------------------------------------------------
// 2) Reference number (GCash uses 13 digits, shown like 7034 187 429812)
// ---------------------------------------------------------------------------
const LOOKALIKE = { O: '0', o: '0', Q: '0', I: '1', l: '1', '|': '1', S: '5', s: '5', B: '8', Z: '2' }

// "7O34" -> "7034". Returns null if the token is not number-like.
function tokenToDigits(token) {
  let digits = ''
  for (const char of token) {
    if (/\d/.test(char)) digits += char
    else if (LOOKALIKE[char] && /\d/.test(token)) digits += LOOKALIKE[char] // only fix letters inside a token that already has real digits
    else return null
  }
  return digits
}

// Reads number-like tokens from the start of the text ("7034 187 429812 Oct 22" -> "7034187429812").
function leadingDigits(text) {
  let digits = ''
  for (const token of String(text).trim().split(/\s+/)) {
    const fixed = tokenToDigits(token.replace(/[.,:;]+$/, ''))
    if (fixed === null || fixed === '') break
    digits += fixed
    if (digits.length >= 20) break
  }
  return digits
}

function extractReference(rows) {
  let best = null

  rows.forEach((row, index) => {
    const label = row.match(/\bref(?:erence)?\b\.?\s*(?:no|number|num|#)?\.?\s*[:#.-]?\s*(.*)$/i)
    if (!label) return
    let digits = leadingDigits(label[1])
    if (digits.length < 8 && rows[index + 1]) digits = leadingDigits(rows[index + 1]) // number on the next row
    if (digits.length >= 10 && digits.length <= 16) {
      if (!best || (digits.length === 13 && best.digits.length !== 13)) best = { digits, labelled: true }
    }
  })

  if (!best || best.digits.length !== 13) {
    // No (good) label: look for a 13-digit number printed like 1234 567 890123 or 1234567890123.
    const text = rows.join(' ')
    const match = text.match(/(?<!\d)(\d{4})\s?(\d{3})\s?(\d{6})(?!\d)/)
    if (match && (!best || best.digits.length < 13)) best = { digits: match[1] + match[2] + match[3], labelled: false }
  }

  if (!best) return null
  const value = best.digits.length === 13 ? normalizeReference(best.digits) : best.digits
  return { value, confident: best.digits.length === 13 }
}

// ---------------------------------------------------------------------------
// 3) Amount
// ---------------------------------------------------------------------------
function toAmount(text) {
  const cleaned = String(text).replace(/,/g, '')
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null
  const value = Number(cleaned)
  return value > 0 && value <= MAX_AMOUNT ? value : null
}

const NUMBER = '(\\d{1,3}(?:,\\d{3})+(?:\\.\\d{1,2})?|\\d+(?:\\.\\d{1,2})?)'

function numberAfter(row, startIndex = 0) {
  const part = row.slice(startIndex)
  const withDecimals = part.match(new RegExp(`${CURRENCY}\\s*(\\d{1,3}(?:,\\d{3})*\\.\\d{2}|\\d+\\.\\d{2})`))
  if (withDecimals) return toAmount(withDecimals[1])
  const plain = part.match(new RegExp(`(?:PHP|Php|php|₱|P|£)\\s*${NUMBER}`))
  return plain ? toAmount(plain[1]) : null
}

function extractAmount(rows) {
  const found = { event: null, amount: null, total: null, currency: null }

  for (const row of rows) {
    const isTotal = /total\s+amount/i.test(row)

    // "You have received PHP 500.00 ..."  /  "... sent PHP 500.00"
    if (!isTotal) {
      const event = row.match(new RegExp(`\\b(?:received|sent)\\s+${CURRENCY}\\s*${NUMBER}`, 'i'))
      if (event && !found.event) {
        const value = toAmount(event[1])
        if (value) found.event = value
        continue
      }
    }

    if (isTotal) {
      const label = row.search(/total\s+amount/i)
      const value = numberAfter(row, label)
      if (value && !found.total) found.total = value
      continue
    }

    const labelled = row.match(/\bamount\b/i)
    if (labelled) {
      const value = numberAfter(row, labelled.index)
      if (value && !found.amount) found.amount = value
      continue
    }

    if (!/balance|fee|charge/i.test(row)) {
      const value = numberAfter(row)
      if (value && !found.currency && /(?:PHP|Php|php|₱|P|£)\s*\d/.test(row)) found.currency = value
    }
  }

  // The plain "Amount" is what was moved; "Total Amount" can include a transfer fee.
  const picks = [
    ['event', found.event],
    ['amount', found.amount],
    ['total', found.total],
    ['currency', found.currency],
  ]
  const pick = picks.find(([, value]) => value)
  if (!pick) return null
  return { value: pick[1], confident: pick[0] !== 'currency', source: pick[0] }
}

// ---------------------------------------------------------------------------
// 4) Date and time (Philippine time, as printed on the receipt)
// ---------------------------------------------------------------------------
const pad = (n) => String(n).padStart(2, '0')

function validDate(year, month, day) {
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return false
  const probe = new Date(Date.UTC(year, month - 1, day))
  return probe.getUTCMonth() === month - 1 && probe.getUTCDate() === day
}

function matchDate(rawRow) {
  const row = rawRow.replace(/\b0ct\b/gi, 'Oct').replace(/\bN0v\b/gi, 'Nov')

  let m = row.match(new RegExp(`\\b${MONTH_WORD}\\s+(\\d{1,2})\\s*,?\\s*(\\d{4})`, 'i')) // Oct 22, 2026
  if (m) {
    const month = MONTHS[m[1].toLowerCase()]
    const day = Number(m[2])
    const year = Number(m[3])
    if (validDate(year, month, day)) return { date: `${year}-${pad(month)}-${pad(day)}`, end: m.index + m[0].length }
  }

  m = row.match(new RegExp(`\\b(\\d{1,2})\\s+${MONTH_WORD}\\s*,?\\s*(\\d{4})`, 'i')) // 22 Oct 2026
  if (m) {
    const day = Number(m[1])
    const month = MONTHS[m[2].toLowerCase()]
    const year = Number(m[3])
    if (validDate(year, month, day)) return { date: `${year}-${pad(month)}-${pad(day)}`, end: m.index + m[0].length }
  }

  m = row.match(/\b(\d{4})-(\d{2})-(\d{2})\b/) // 2026-10-22
  if (m && validDate(Number(m[1]), Number(m[2]), Number(m[3]))) {
    return { date: `${m[1]}-${m[2]}-${m[3]}`, end: m.index + m[0].length }
  }

  m = row.match(/\b(\d{1,2})[/-](\d{1,2})[/-](\d{4})\b/) // 10/22/2026 (month first) or 22/10/2026
  if (m) {
    const first = Number(m[1])
    const second = Number(m[2])
    const year = Number(m[3])
    // A first number above 12 must be the day (22/10/2026). Otherwise assume month first (10/22/2026).
    const [month, day] = first > 12 ? [second, first] : [first, second]
    if (validDate(year, month, day)) {
      return { date: `${year}-${pad(month)}-${pad(day)}`, end: m.index + m[0].length, ambiguous: first <= 12 && second <= 12 && first !== second }
    }
  }
  return null
}

function matchTime(text) {
  if (!text) return null
  const m = text.match(/(\d{1,2})\s*:\s*(\d{2})(?:\s*:\s*\d{2})?\s*(?:([AaPp])\.?\s*[Mm]\.?)?/)
  if (!m) return null
  let hour = Number(m[1])
  const minute = Number(m[2])
  if (minute > 59) return null
  if (m[3]) {
    if (hour < 1 || hour > 12) return null
    hour = (hour % 12) + (m[3].toLowerCase() === 'p' ? 12 : 0)
  } else if (hour > 23) {
    return null
  }
  return `${pad(hour)}:${pad(minute)}`
}

function extractDate(rows) {
  for (let i = 0; i < rows.length; i += 1) {
    const found = matchDate(rows[i])
    if (!found) continue
    const time = matchTime(rows[i].slice(found.end)) ?? matchTime(rows[i + 1]?.slice(0, 14))
    return { date: found.date, time, ambiguous: Boolean(found.ambiguous) }
  }
  return null
}

// Is the receipt from "just now"? Used to catch an old receipt being shown again.
export function checkReceiptAge(date, time, nowMs = Date.now()) {
  if (!date) return { status: 'unknown' }
  if (!time) {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date(nowMs))
    return { status: date === today ? 'ok' : 'old', minutes: null }
  }
  const instant = new Date(toManilaTimestamp(date, time)).getTime()
  const minutes = Math.round((nowMs - instant) / 60000)
  if (minutes < -10) return { status: 'future', minutes }
  if (minutes <= 30) return { status: 'ok', minutes }
  return { status: 'old', minutes }
}

// ---------------------------------------------------------------------------
// 5) Customer name (masked names are normal, like JU**** DE**)
// ---------------------------------------------------------------------------
// Scanners often print the asterisks of a masked name as some other mark.
const MASK_LOOKALIKES = /[•·∗＊✱°×#~^"“”]/g

// A stray digit inside a word is a misread letter ("I2A" is really "IZA") or a misread mask mark.
const DIGIT_TO_LETTER = { 0: 'O', 1: 'I', 2: 'Z', 5: 'S', 8: 'B' }

function fixToken(token) {
  if (/[A-Za-z*]/.test(token) && /\d/.test(token)) {
    return token.replace(/\d/g, (digit) => DIGIT_TO_LETTER[digit] ?? '*')
  }
  return token
}

// The cleaned-up name, or null if the text does not look like a name. (Also used on the re-read name line.)
export function cleanNameText(raw) {
  let text = String(raw ?? '').replace(MASK_LOOKALIKES, '*')
  text = text.replace(/^[^A-Za-z*]+/, '') // leftover icon marks in front of the name
  text = text.split(/\s+(?:w\/|with\b|mobile\b|number\b|your\b|ref\b|via\b)/i)[0]

  // Keep words until the mobile number starts (a word that begins with a digit or +, or is mostly digits).
  const kept = []
  for (const token of text.split(/\s+/)) {
    if (/^[+\d]/.test(token) || (token.match(/\d/g) ?? []).length >= 3) break
    kept.push(fixToken(token))
  }
  text = cleanText(kept.join(' ').replace(/[\s,;:|_-]+$/, ''))
  if (text.replace(/[^A-Za-z]/g, '').length < 2) return null
  if (validateName(text)) return null
  return text
}

const cleanName = cleanNameText

// Rows that say "Name: ..." / "Sent to ..." / "... received ... from ...".
const NAME_PATTERNS = [
  /\breceived\b.*?\bfrom\b\s*(.*)$/i, // You have received PHP 500.00 of GCash from JU**** DE**
  /\bsent\s+to\b\s*[:\-]?\s*(.*)$/i,
  /^(?:recipient|receiver|beneficiary)(?:\s+name)?\s*[:\-]?\s*(.*)$/i,
  /^sender(?:\s+name)?\s*[:\-]?\s*(.*)$/i,
  /^(?:from|to|name)\s*[:\-]\s*(.*)$/i,
]

function labelledName(rows) {
  for (let i = 0; i < rows.length; i += 1) {
    for (const pattern of NAME_PATTERNS) {
      const match = rows[i].match(pattern)
      if (!match) continue
      const name = cleanName(match[1])
      if (name) return { name, index: i }
      if (match[1].trim() === '') {
        const next = cleanName(rows[i + 1])
        if (next) return { name: next, index: i + 1 }
      }
    }
  }
  return null
}

// ---- Names with NO label ----------------------------------------------------
// GCash shows the other person's masked name on its own line (like "JU**** DE**"),
// usually just above the mobile number. We look for rows shaped like a name.
const HEADER_ROW = /\b(?:sent via gcash|express send|send money|you sent|sent to gcash)\b/i

const NOT_A_NAME = new Set(
  (
    'amount total ref reference no number balance fee fees charge gcash sent send received receive transaction transactions ' +
    'details receipt date time mobile php message msg bank wallet account done share save successful thank you express via ' +
    'payment cash to from recipient receiver sender name with your new available of the and in out free transfer instapay ' +
    'pesonet for email help back home ok close view history status paid'
  ).split(' '),
)

// +63 917 *** 4567, 0917 123 4567, 09XX XXX 1234 (but never a 13-digit reference number)
function isPhoneRow(row) {
  if (!row) return false
  const compact = row.replace(/[\s-]/g, '')
  return /(?:\+63|63|0)9[\dxX*•]{9}(?!\d)/.test(compact) || /(?<!\d)9[\dxX*•]{9}(?!\d)/.test(compact)
}

function unlabelledName(rows) {
  let best = null
  rows.forEach((row, index) => {
    const name = cleanName(row)
    if (!name) return

    const words = name.split(/\s+/)
    if (words.length > 5 || name.length > 45) return
    if (words.some((word) => NOT_A_NAME.has(word.toLowerCase().replace(/[.,]/g, '')))) return

    let score = 0
    if (name.includes('*')) score += 3 // masked, the usual GCash look
    if (/^[A-Z*.' -]+$/.test(name)) score += 1 // ALL CAPS
    if (words.length >= 2) score += 1
    if (HEADER_ROW.test(rows[index - 1] ?? '')) score += 2 // right under "Sent via GCash"
    if (isPhoneRow(row) || isPhoneRow(rows[index - 1]) || isPhoneRow(rows[index + 1])) score += 2 // next to the mobile number

    if (score >= 3 && (!best || score > best.score)) best = { name, score, index }
  })
  return best ? { name: best.name, index: best.index } : null
}

function extractName(rows) {
  const labelled = labelledName(rows)
  if (labelled) return { value: labelled.name, confident: true, rowIndex: labelled.index }
  const guessed = unlabelledName(rows)
  return guessed ? { value: guessed.name, confident: false, rowIndex: guessed.index } : null
}

// ---- Re-reading the name line ----------------------------------------------
// The small masked name is the hardest part for a scanner, so after the first read the app cuts
// out JUST the name line, enlarges it, and reads it again with only name characters allowed.

// The box around the name words of a row (stops before the mobile number).
export function nameWordsBox(rowWords) {
  const picked = []
  for (const word of rowWords ?? []) {
    const text = String(word.text ?? '').trim()
    if (/^[+\d]/.test(text) || (text.match(/\d/g) ?? []).length >= 3) break
    if (picked.length === 0 && !/[A-Za-z*•·∗＊✱°×#]/.test(text)) continue // an icon mark in front
    picked.push(word)
  }
  if (picked.length === 0) return null
  return {
    x0: Math.min(...picked.map((w) => w.x0)),
    y0: Math.min(...picked.map((w) => w.y0)),
    x1: Math.max(...picked.map((w) => w.x1)),
    y1: Math.max(...picked.map((w) => w.y1)),
  }
}

// Which of the two reads to keep: the second read wins when it found masks the first one missed, or is more complete.
export function pickBetterName(first, refined) {
  if (!refined) return first
  if (!first) return refined
  const stars = (text) => (text.match(/\*/g) ?? []).length
  const letters = (text) => (text.match(/[A-Za-z]/g) ?? []).length
  if (stars(refined) > stars(first) && letters(refined) >= letters(first) - 1) return refined
  if (letters(refined) > letters(first) && stars(refined) >= stars(first)) return refined
  return first
}

// ---------------------------------------------------------------------------
// 6) Was the money sent or received?
// ---------------------------------------------------------------------------
function detectDirection(text) {
  const received = /you have received|\breceived\b/i.test(text)
  const sent = /\bsent\b|send money|express send|you sent/i.test(text)
  if (received && !sent) return 'received'
  if (sent && !received) return 'sent'
  if (received && sent) return /you have received/i.test(text) ? 'received' : 'sent'
  return null
}

// ---------------------------------------------------------------------------
export function parseReceipt(rows) {
  const lines = (rows ?? []).map((row) => String(row).trim()).filter(Boolean)
  const reference = extractReference(lines)
  const amount = extractAmount(lines)
  const name = extractName(lines)
  const date = extractDate(lines)
  const direction = detectDirection(lines.join(' '))

  return {
    reference,
    amount,
    name,
    date,
    direction,
    found: [reference, amount, name, date].filter(Boolean).length,
  }
}
