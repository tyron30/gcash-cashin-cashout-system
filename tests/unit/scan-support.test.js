import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { findFiles, isCoreFile, pickTrainedData } from '../../scripts/ocr-assets-lib.mjs'
import { cropPlan, describeProgress, humanAge, preprocessPixels, targetScale } from '../../src/utils/scanSupport.js'

// A picture where every pixel is the same grey level.
function flat(level, width = 10, height = 10) {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < data.length; i += 4) data.set([level, level, level, 255], i)
  return data
}

describe('preparing the picture for reading', () => {
  it('leaves a normal light screenshot light (not flipped)', () => {
    const data = flat(240)
    for (let i = 0; i < 40; i += 4) data.set([20, 20, 20, 255], i) // some dark text pixels
    const result = preprocessPixels(data, 10, 10)
    assert.equal(result.inverted, false)
    assert.ok(data[200] > 200, 'background stays light')
  })
  it('flips a dark-mode screenshot so the background becomes light and the text dark', () => {
    const data = flat(20)
    for (let i = 0; i < 40; i += 4) data.set([240, 240, 240, 255], i) // light text on dark
    const result = preprocessPixels(data, 10, 10)
    assert.equal(result.inverted, true)
    assert.ok(data[200] > 200, 'background became light')
    assert.ok(data[0] < 60, 'text became dark')
  })
  it('stretches a dull, low-contrast picture', () => {
    const data = flat(150)
    for (let i = 0; i < data.length / 2; i += 4) data.set([130, 130, 130, 255], i)
    preprocessPixels(data, 10, 10)
    const values = new Set()
    for (let i = 0; i < data.length; i += 4) values.add(data[i])
    assert.ok(Math.max(...values) - Math.min(...values) > 150)
  })
  it('makes every pixel opaque and grey', () => {
    const data = new Uint8ClampedArray([200, 10, 10, 0, 10, 200, 10, 128])
    preprocessPixels(data, 2, 1)
    assert.equal(data[3], 255)
    assert.equal(data[7], 255)
    assert.equal(data[0], data[1])
    assert.equal(data[1], data[2])
  })
  it('does not crash on an empty picture', () => {
    assert.deepEqual(preprocessPixels(new Uint8ClampedArray(0), 0, 0), { inverted: false, mean: 0 })
  })
})

describe('resizing before reading', () => {
  it('leaves normal phone screenshots alone', () => {
    assert.equal(targetScale(1080, 2400), 1)
  })
  it('shrinks huge camera photos', () => {
    assert.equal(targetScale(6000, 4000), 0.5)
  })
  it('enlarges tiny pictures (up to 2x)', () => {
    assert.equal(targetScale(500, 900), 2)
    assert.equal(targetScale(690, 900), 1000 / 690)
  })
  it('copes with bad sizes', () => {
    assert.equal(targetScale(0, 0), 1)
  })
})

describe('cutting out and enlarging the name line', () => {
  it('adds some room around the text and enlarges small print', () => {
    const plan = cropPlan({ x0: 100, y0: 200, x1: 400, y1: 230 }, 1080, 2400)
    assert.ok(plan.sx < 100 && plan.sy < 200)
    assert.ok(plan.sx + plan.sw > 400 && plan.sy + plan.sh > 230)
    assert.ok(plan.scale > 1 && plan.scale <= 4)
    assert.equal(plan.outHeight, Math.round(plan.sh * plan.scale))
  })
  it('never cuts outside the picture', () => {
    const plan = cropPlan({ x0: 0, y0: 0, x1: 1080, y1: 40 }, 1080, 2400)
    assert.equal(plan.sx, 0)
    assert.equal(plan.sy, 0)
    assert.ok(plan.sx + plan.sw <= 1080)
    const bottom = cropPlan({ x0: 900, y0: 2380, x1: 1080, y1: 2400 }, 1080, 2400)
    assert.ok(bottom.sy + bottom.sh <= 2400)
  })
  it('does not enlarge text that is already big, and caps the enlargement', () => {
    assert.equal(cropPlan({ x0: 0, y0: 0, x1: 300, y1: 200 }, 1080, 2400).scale, 1)
    assert.equal(cropPlan({ x0: 100, y0: 100, x1: 160, y1: 104 }, 1080, 2400).scale <= 4, true)
  })
})

describe('progress and ages in plain words', () => {
  it('first-time setup versus reading', () => {
    assert.match(describeProgress({ status: 'loading tesseract core' }).text, /ready/)
    assert.deepEqual(describeProgress({ status: 'recognizing text', progress: 0.456 }), { percent: 46, text: 'Reading the receipt… 46%' })
    assert.equal(describeProgress({ status: 'recognizing text', progress: 5 }).percent, 100)
    assert.equal(describeProgress(undefined).percent, null)
  })
  it('how old a receipt is', () => {
    assert.equal(humanAge(0), 'just now')
    assert.equal(humanAge(5), '5 minutes ago')
    assert.equal(humanAge(60), '1 hour ago')
    assert.equal(humanAge(150), '3 hours ago')
    assert.equal(humanAge(3000), '2 days ago')
    assert.equal(humanAge(null), '')
  })
})

describe('the script that installs the scanner files', () => {
  it('finds the English data and prefers the small/fast copy', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ocr-'))
    try {
      for (const sub of ['4.0.0', '4.0.0_best_int', '4.0.0_fast']) {
        mkdirSync(join(dir, sub), { recursive: true })
        writeFileSync(join(dir, sub, 'eng.traineddata.gz'), 'x')
      }
      writeFileSync(join(dir, 'readme.txt'), 'x')
      const found = findFiles(dir, (name) => name === 'eng.traineddata.gz')
      assert.equal(found.length, 3)
      assert.match(pickTrainedData(found), /best_int/)
      assert.match(pickTrainedData(found.filter((p) => !p.includes('best_int'))), /fast/)
      assert.match(pickTrainedData(found.filter((p) => p.endsWith('4.0.0/eng.traineddata.gz'))), /4\.0\.0/)
      assert.equal(pickTrainedData([]), null)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
  it('recognises engine files by name', () => {
    for (const ok of ['tesseract-core.wasm.js', 'tesseract-core-simd.wasm', 'tesseract-core-lstm.wasm.js']) assert.equal(isCoreFile(ok), true, ok)
    for (const bad of ['package.json', 'readme.md', 'core.js']) assert.equal(isCoreFile(bad), false, bad)
  })
  it('a missing folder finds nothing instead of crashing', () => {
    assert.deepEqual(findFiles('/no/such/folder', () => true), [])
  })
})
