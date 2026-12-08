import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  dataUrlBytes,
  EVIDENCE_MAX_CHARS,
  EVIDENCE_STEPS,
  EVIDENCE_TARGET_CHARS,
  evidenceSize,
  formatBytes,
  isValidReceiptDataUrl,
} from '../../src/utils/receiptImage.js'

const tinyPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='

describe('the saved receipt picture follows the database rule', () => {
  it('accepts PNG, JPEG and WebP pictures', () => {
    assert.equal(isValidReceiptDataUrl(tinyPng), true)
    assert.equal(isValidReceiptDataUrl('data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ'), true)
    assert.equal(isValidReceiptDataUrl('data:image/webp;base64,UklGRiQAAABXRUJQVlA4'), true)
  })
  it('refuses SVG, HTML, web addresses, scripts and non-text', () => {
    for (const bad of [
      'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
      'data:text/html;base64,PGgxPmhpPC9oMT4=',
      'https://example.com/receipt.png',
      'javascript:alert(1)',
      'data:image/png;base64,<script>',
      '',
      null,
      undefined,
      7,
    ]) {
      assert.equal(isValidReceiptDataUrl(bad), false, String(bad))
    }
  })
  it('refuses a picture over the limit', () => {
    assert.equal(isValidReceiptDataUrl(`data:image/png;base64,${'A'.repeat(EVIDENCE_MAX_CHARS)}`), false)
  })
  it('the app aims below the database limit', () => {
    assert.ok(EVIDENCE_TARGET_CHARS < EVIDENCE_MAX_CHARS)
  })
})

describe('sizing the saved picture', () => {
  it('a tall phone screenshot keeps its text readable (width stays about 720 px)', () => {
    assert.deepEqual(evidenceSize(1080, 2400), { width: 720, height: 1600 })
  })
  it('a big camera photo is shrunk to fit, keeping its shape', () => {
    assert.deepEqual(evidenceSize(4000, 3000), { width: 1600, height: 1200 })
  })
  it('a small picture is never enlarged', () => {
    assert.deepEqual(evidenceSize(500, 800), { width: 500, height: 800 })
  })
  it('refuses a picture with no size', () => {
    assert.throws(() => evidenceSize(0, 100))
  })
  it('the fallback steps only ever get smaller', () => {
    for (let i = 1; i < EVIDENCE_STEPS.length; i += 1) {
      const before = EVIDENCE_STEPS[i - 1]
      const step = EVIDENCE_STEPS[i]
      assert.ok(step.scale <= before.scale && step.quality <= before.quality, `step ${i}`)
      assert.ok(step.scale < before.scale || step.quality < before.quality, `step ${i} must shrink something`)
    }
  })
})

describe('sizes in plain words', () => {
  it('bytes of a data URL', () => {
    assert.equal(dataUrlBytes('data:image/png;base64,QUJD'), 3) // "ABC"
    assert.equal(dataUrlBytes('data:image/png;base64,QUI='), 2)
    assert.equal(dataUrlBytes(''), 0)
  })
  it('formatting', () => {
    assert.equal(formatBytes(500), '500 B')
    assert.equal(formatBytes(150 * 1024), '150 KB')
    assert.equal(formatBytes(3 * 1024 * 1024), '3.0 MB')
    assert.equal(formatBytes(NaN), '')
  })
})
