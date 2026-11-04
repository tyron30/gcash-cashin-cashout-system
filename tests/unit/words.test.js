import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { describe, it } from 'node:test'
import { WORDS, plainWords } from '../../src/utils/words.js'

describe('plain words', () => {
  it('database messages are shown in store language', () => {
    assert.equal(plainWords('Voided transactions cannot be edited.'), 'Cancelled transactions cannot be edited.')
    assert.equal(plainWords('This transaction is already voided.'), 'This transaction is already cancelled.')
    assert.equal(plainWords('Only the owner can void transactions.'), 'Only the owner can cancel transactions.')
    assert.equal(plainWords('Business date 2026-10-13 is closed.'), 'The day 2026-10-13 is closed.')
  })
  it('leaves normal sentences alone', () => {
    assert.equal(plainWords('Amount must be greater than zero.'), 'Amount must be greater than zero.')
    assert.equal(plainWords(''), '')
    assert.equal(plainWords(undefined), '')
  })
  it('does not break words that merely contain the letters', () => {
    assert.equal(plainWords('avoid the invoice'), 'avoid the invoice')
  })
  it('the main words are simple and distinct', () => {
    assert.equal(WORDS.totalHandled, 'Total Handled')
    assert.equal(WORDS.cashDifference, 'Cash Difference')
    assert.equal(WORDS.feesEarned, 'Fees Earned')
    assert.equal(WORDS.cancelled, 'Cancelled')
  })
})

// Fails if old technical wording comes back onto a screen.
describe('no jargon on screen', () => {
  const walk = (dir) =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(new URL(`${e.name}/`, dir)) : [new URL(e.name, dir)]))
  const files = walk(new URL('../../src/', import.meta.url)).filter(
    (u) => /\.jsx?$/.test(u.pathname) && !u.pathname.endsWith('/utils/words.js'), // words.js holds the translation table itself
  )
  const strip = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '')

  const banned = [
    /Combined Volume/, /Net Cash Movement/, /Net movement/, /\bVoided\b/, /\bVoid\b/, /Audit logs?/i,
    /\bShortage\b/, /\bOverage\b/, /Business date/, /Sender \/ ?[Rr]eceiver/, /Service charges/,
    /Daily [Cc]losing/, /Fees [Cc]ollected/, /Recorded cash balance/, /Actual cash counted/, /Reports (&|&amp;) [Ee]xport/,
  ]

  it('none of the old technical phrases appear in any screen text', () => {
    for (const url of files) {
      const text = strip(readFileSync(url, 'utf8'))
      for (const pattern of banned) {
        const hit = text.match(pattern)
        assert.ok(!hit, `"${hit?.[0]}" found in ${url.pathname.split('/src/')[1]}`)
      }
    }
  })
})
