import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { fitWithin, isValidLogoDataUrl, LOGO_MAX_CHARS, validateLogoFile } from '../../src/utils/logo.js'

const tinyPng =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='

describe('choosing a logo file', () => {
  it('accepts PNG, JPG and WebP', () => {
    for (const type of ['image/png', 'image/jpeg', 'image/webp']) {
      assert.equal(validateLogoFile({ type, size: 100000 }), '', type)
    }
  })
  it('refuses SVG (it can carry scripts), GIF, documents, and nothing at all', () => {
    for (const type of ['image/svg+xml', 'image/gif', 'application/pdf', 'text/html', '']) {
      assert.notEqual(validateLogoFile({ type, size: 100 }), '', type)
    }
    assert.notEqual(validateLogoFile(undefined), '')
    assert.notEqual(validateLogoFile(null), '')
  })
  it('refuses a huge file', () => {
    assert.notEqual(validateLogoFile({ type: 'image/png', size: 9 * 1024 * 1024 }), '')
  })
})

describe('shrinking the picture', () => {
  it('keeps the shape and fits inside the box', () => {
    assert.deepEqual(fitWithin(1000, 500), { width: 256, height: 128 })
    assert.deepEqual(fitWithin(500, 1000), { width: 128, height: 256 })
    assert.deepEqual(fitWithin(4000, 4000), { width: 256, height: 256 })
  })
  it('never makes a small picture bigger', () => {
    assert.deepEqual(fitWithin(100, 80), { width: 100, height: 80 })
  })
  it('never returns a zero-size picture', () => {
    assert.deepEqual(fitWithin(5000, 1), { width: 256, height: 1 })
  })
  it('refuses a picture with no size', () => {
    assert.throws(() => fitWithin(0, 10))
    assert.throws(() => fitWithin(10, NaN))
  })
})

describe('the same rule the database applies', () => {
  it('accepts a real small PNG', () => {
    assert.equal(isValidLogoDataUrl(tinyPng), true)
    assert.equal(isValidLogoDataUrl(tinyPng.replace('png', 'jpeg')), true) // type check is by prefix; the database checks the real bytes
  })
  it('refuses SVG, HTML, other text, and missing values', () => {
    for (const bad of [
      'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
      'data:text/html;base64,PGgxPmhpPC9oMT4=',
      'data:image/png;base64,<script>alert(1)</script>',
      'javascript:alert(1)',
      'https://example.com/logo.png',
      'hello',
      '',
      null,
      undefined,
      42,
    ]) {
      assert.equal(isValidLogoDataUrl(bad), false, String(bad))
    }
  })
  it('refuses a picture that is too big', () => {
    assert.equal(isValidLogoDataUrl(`data:image/png;base64,${'A'.repeat(LOGO_MAX_CHARS)}`), false)
  })
})
