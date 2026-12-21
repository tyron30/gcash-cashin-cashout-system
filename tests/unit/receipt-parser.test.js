import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  checkReceiptAge,
  cleanNameText,
  nameWordsBox,
  parseReceipt,
  pickBetterName,
  rowBoxesFromWords,
  rowsFromText,
  rowsFromWords,
} from '../../src/utils/receiptParser.js'

// Helper: a word with a box, like the scanner returns.
const word = (text, x, y, w = 60, h = 20) => ({ text, bbox: { x0: x, y0: y, x1: x + w, y1: y + h } })

describe('a "sent" receipt (cash-in: the store sent the money)', () => {
  const result = parseReceipt([
    'Sent via GCash',
    'Recipient: JU**** DE**',
    '+63 917 *** 4567',
    'Amount 500.00',
    'Total Amount Sent PHP 500.00',
    'Ref No. 7034 187 429812',
    'Oct 22, 2026 3:39 PM',
  ])
  it('reads every field', () => {
    assert.equal(result.reference.value, '7034 187 429812')
    assert.equal(result.reference.confident, true)
    assert.equal(result.amount.value, 500)
    assert.equal(result.name.value, 'JU**** DE**')
    assert.deepEqual([result.date.date, result.date.time], ['2026-10-22', '15:39'])
    assert.equal(result.direction, 'sent')
  })
})

describe('a "received" message (cash-out: the customer sent money to the store)', () => {
  it('one long line, with a new-balance trap', () => {
    const result = parseReceipt([
      'You have received PHP 2,000.00 of GCash from RU.Y G. with mobile number 0917 123 4567. Your new balance is PHP 15,250.75.',
      'Ref. No. 5890 214 773045',
      'Oct 22, 2026 3:40 PM',
    ])
    assert.equal(result.amount.value, 2000) // NOT the balance
    assert.equal(result.name.value, 'RU.Y G.')
    assert.equal(result.reference.value, '5890 214 773045')
    assert.equal(result.direction, 'received')
  })
  it('amount without a space after PHP, name at the end of the sentence', () => {
    const result = parseReceipt(['You have received PHP100.00 of GCash from JUAN D. Ref No. 1234567890123'])
    assert.equal(result.amount.value, 100)
    assert.equal(result.name.value, 'JUAN D.')
    assert.equal(result.reference.value, '1234 567 890123')
  })
})

describe('messy scan output', () => {
  it('letters mistaken for digits in the reference, and 0ct for Oct', () => {
    const result = parseReceipt(['Ref No. 7O34 I87 429812', 'Amount 1,500.00', '0ct 22, 2026 11:05 AM'])
    assert.equal(result.reference.value, '7034 187 429812')
    assert.equal(result.amount.value, 1500)
    assert.deepEqual([result.date.date, result.date.time], ['2026-10-22', '11:05'])
  })
  it('reference number on the row AFTER its label', () => {
    const result = parseReceipt(['Reference Number', '8126 750 394602', 'Amount PHP 3,500.00'])
    assert.equal(result.reference.value, '8126 750 394602')
    assert.equal(result.amount.value, 3500)
  })
  it('a reference with no label is found by its shape', () => {
    const result = parseReceipt(['Amount 200.00', '9560 418 827193'])
    assert.equal(result.reference.value, '9560 418 827193')
  })
  it('a short or cut-off reference is returned but NOT marked confident', () => {
    const result = parseReceipt(['Ref No. 7034 187 4298'])
    assert.equal(result.reference.confident, false)
  })
  it('a couple of stray digits after "Ref" are NOT a reference number', () => {
    assert.equal(parseReceipt(['Ref No. 12', 'Amount 100.00']).reference, null)
    assert.equal(parseReceipt(['Reference: see below', 'Amount 100.00']).reference, null)
    assert.equal(parseReceipt(['Ref 7034 18']).reference, null)
  })
  it('asterisk look-alikes in a masked name', () => {
    assert.equal(parseReceipt(['Sent to: JU•••• DE••']).name.value, 'JU**** DE**')
  })
  it('does not use a mobile number as a name or keep it anywhere', () => {
    const result = parseReceipt(['Sent to: 0917 123 4567', 'Amount 100.00'])
    assert.equal(result.name, null)
    assert.ok(!JSON.stringify(result).includes('0917'))
  })
})

describe('names with no label (the usual GCash receipt)', () => {
  it('the masked name sits on its own line under the header, above the mobile number', () => {
    const result = parseReceipt([
      'Express Send',
      'Sent via GCash',
      'JU**** DE**',
      '+63 917 *** 4567',
      'Amount 500.00',
      'Total Amount Sent PHP 500.00',
      'Ref No. 7034 187 429812',
      'Oct 22, 2026 3:39 PM',
    ])
    assert.equal(result.name.value, 'JU**** DE**')
    assert.equal(result.name.confident, false) // a guess: the form asks the person to check it
  })
  it('name and mobile number on the same row', () => {
    assert.equal(parseReceipt(['RU** Y. 0917 *** 4567', 'Amount 100.00']).name.value, 'RU** Y.')
  })
  it('asterisks printed as other marks, and an icon mark in front', () => {
    assert.equal(parseReceipt(['Sent via GCash', '© JU°°°° DE°°', '09XX XXX 1234']).name.value, 'JU**** DE**')
    assert.equal(parseReceipt(['Sent via GCash', 'MA### SA####', '+63 998 *** 1111']).name.value, 'MA*** SA****')
  })
  it('a plain name right next to the mobile number', () => {
    assert.equal(parseReceipt(['Sent via GCash', 'Juan Dela Cruz', '+63 917 123 4567']).name.value, 'Juan Dela Cruz')
  })
  it('a label still wins over a guess, and is marked sure', () => {
    const result = parseReceipt(['Sent via GCash', 'AN** BA**', 'Recipient: JU**** DE**', '+63 917 *** 4567'])
    assert.equal(result.name.value, 'JU**** DE**')
    assert.equal(result.name.confident, true)
  })
  it('"from" at the end of a row, name on the next row', () => {
    const result = parseReceipt(['You have received PHP 500.00 of GCash from', 'JU** DE** with mobile number 0917 123 4567'])
    assert.equal(result.name.value, 'JU** DE**')
  })
  it('does not mistake headings, labels, dates, amounts or references for a name', () => {
    const rows = ['Transaction Receipt', 'Sent via GCash', 'Amount 500.00', 'Total Amount Sent PHP 500.00', 'Ref No. 7034 187 429812', 'Oct 22, 2026 3:39 PM', 'Share Receipt', 'Back to Home', 'Available Balance']
    assert.equal(parseReceipt(rows).name, null)
  })
  it('a reference number is never taken for a mobile number (so it cannot make a name look likely)', () => {
    assert.equal(parseReceipt(['Sent via GCash', 'Ref No. 9560 418 827193', 'Done']).name, null)
  })
  it('a masked name is recognised even with no heading and no phone number nearby', () => {
    assert.equal(parseReceipt(['JU**** DE**', 'Amount 100.00']).name.value, 'JU**** DE**')
    assert.equal(parseReceipt(['RU** Y.', 'Amount 100.00']).name.value, 'RU** Y.')
  })
  it('but a plain unmasked name with nothing around it is NOT guessed (too risky)', () => {
    assert.equal(parseReceipt(['JUAN DELA CRUZ', 'Amount 100.00']).name, null)
  })
  it('a plain unmasked word on its own is not a name', () => {
    assert.equal(parseReceipt(['Hello', 'Amount 100.00']).name, null)
  })
})

describe('keeping the asterisks exactly as on the receipt', () => {
  it('copies a masked name with its asterisks, like VI*N IZ*A J.', () => {
    const result = parseReceipt(['VI*N IZ*A J.', '+63 992 259 1960', 'Sent via GCash', 'Amount 150.00', 'Ref No. 3045 632 269855'])
    assert.equal(result.name.value, 'VI*N IZ*A J.')
    assert.equal(result.name.rowIndex, 0)
  })
  it('asterisks printed as dots or other marks still come out as asterisks', () => {
    assert.equal(cleanNameText('VI•N IZ•A J.'), 'VI*N IZ*A J.')
    assert.equal(cleanNameText('VI·N IZ·A J.'), 'VI*N IZ*A J.')
    assert.equal(cleanNameText('VI°N IZ°A J.'), 'VI*N IZ*A J.')
  })
  it('the name is NOT cut short by a digit the scanner misread inside a word', () => {
    // the real case: "VI*N IZ*A J." was read as "VIN I2A J." and used to be saved as "VIN I"
    assert.equal(cleanNameText('VIN I2A J.'), 'VIN IZA J.')
    assert.equal(parseReceipt(['VIN I2A J.', '+63 992 259 1960', 'Sent via GCash']).name.value, 'VIN IZA J.')
  })
  it('stray digits in a word become the letter they look like (0 O, 1 I, 5 S, 8 B), or a mask mark', () => {
    assert.equal(cleanNameText('J0HN'), 'JOHN')
    assert.equal(cleanNameText('MAR1A'), 'MARIA')
    assert.equal(cleanNameText('RO5A'), 'ROSA')
    assert.equal(cleanNameText('JU4N'), 'JU*N')
  })
  it('still stops at the mobile number', () => {
    assert.equal(cleanNameText('VI*N IZ*A J. +63 992 259 1960'), 'VI*N IZ*A J.')
    assert.equal(cleanNameText('VI*N IZ*A J. 0992 259 1960'), 'VI*N IZ*A J.')
    assert.equal(cleanNameText('+63 992 259 1960'), null)
    assert.equal(cleanNameText('09921234567'), null)
  })
})

describe('re-reading the name line', () => {
  const w = (text, x0, x1, y0 = 100, y1 = 130) => ({ text, x0, x1, y0, y1 })
  const words = [w('©', 10, 30), w('VI*N', 40, 120), w('IZ*A', 130, 210), w('J.', 220, 250), w('+63', 400, 450), w('992', 460, 500)]

  it('rows keep their word boxes, and the text rows are the same as before', () => {
    const boxes = rowBoxesFromWords([
      { text: 'Amount', bbox: { x0: 20, y0: 100, x1: 80, y1: 120 } },
      { text: '500.00', bbox: { x0: 420, y0: 102, x1: 480, y1: 122 } },
    ])
    assert.equal(boxes.length, 1)
    assert.equal(boxes[0].text, 'Amount 500.00')
    assert.equal(boxes[0].words.length, 2)
    assert.deepEqual(rowsFromWords([{ text: 'A', bbox: { x0: 1, y0: 1, x1: 5, y1: 9 } }]), ['A'])
  })
  it('the box covers the name words only: no icon in front, no phone number after', () => {
    assert.deepEqual(nameWordsBox(words), { x0: 40, y0: 100, x1: 250, y1: 130 })
  })
  it('no name words, no box', () => {
    assert.equal(nameWordsBox([w('+63', 1, 5)]), null)
    assert.equal(nameWordsBox([]), null)
    assert.equal(nameWordsBox(undefined), null)
  })
  it('the second read wins when it found the asterisks the first read missed', () => {
    assert.equal(pickBetterName('VIN I', 'VI*N IZ*A J.'), 'VI*N IZ*A J.')
    assert.equal(pickBetterName('VIN IZA J.', 'VI*N IZ*A J.'), 'VI*N IZ*A J.')
  })
  it('the second read wins when it is more complete', () => {
    assert.equal(pickBetterName('VI*N', 'VI*N IZ*A J.'), 'VI*N IZ*A J.')
  })
  it('the first read is kept when the second is worse, empty, or missing', () => {
    assert.equal(pickBetterName('VI*N IZ*A J.', 'VIN'), 'VI*N IZ*A J.')
    assert.equal(pickBetterName('VI*N IZ*A J.', null), 'VI*N IZ*A J.')
    assert.equal(pickBetterName('VI*N IZ*A J.', ''), 'VI*N IZ*A J.')
    assert.equal(pickBetterName(null, 'VI*N IZ*A J.'), 'VI*N IZ*A J.')
    assert.equal(pickBetterName(null, null), null)
  })
})

describe('amounts: the plain Amount beats the total, and fees/balances are ignored', () => {
  it('Amount 500 with a transfer fee in the total', () => {
    const result = parseReceipt(['Amount 500.00', 'Service Fee 10.00', 'Total Amount Sent PHP 510.00'])
    assert.equal(result.amount.value, 500)
  })
  it('only a total is shown', () => {
    assert.equal(parseReceipt(['Total Amount Received PHP 750.00']).amount.value, 750)
  })
  it('a lone currency figure is used but not marked confident', () => {
    const result = parseReceipt(['PHP 320.00'])
    assert.equal(result.amount.value, 320)
    assert.equal(result.amount.confident, false)
  })
  it('never picks a balance or a fee', () => {
    assert.equal(parseReceipt(['Available Balance PHP 9,999.00', 'Fee PHP 10.00']).amount, null)
  })
  it('refuses nonsense amounts', () => {
    assert.equal(parseReceipt(['Amount 0.00']).amount, null)
    assert.equal(parseReceipt(['Amount 5,000,000.00']).amount, null)
  })
  it('peso sign read as P, the sign itself, or missing', () => {
    assert.equal(parseReceipt(['Amount P 500.00']).amount.value, 500)
    assert.equal(parseReceipt(['Amount ₱500.00']).amount.value, 500)
    assert.equal(parseReceipt(['Amount 1,250.50']).amount.value, 1250.5)
  })
})

describe('dates and times', () => {
  const dateOf = (text) => parseReceipt([text]).date
  it('common formats', () => {
    assert.deepEqual(dateOf('Oct 22, 2026 3:39 PM'), { date: '2026-10-22', time: '15:39', ambiguous: false })
    assert.deepEqual(dateOf('October 22, 2026 03:39 PM')?.date, '2026-10-22')
    assert.deepEqual(dateOf('22 Oct 2026, 3:39 PM')?.time, '15:39')
    assert.deepEqual(dateOf('2026-10-22 15:39:12'), { date: '2026-10-22', time: '15:39', ambiguous: false })
    assert.equal(dateOf('Oct 22, 2026 12:05 AM').time, '00:05')
    assert.equal(dateOf('Oct 22, 2026 12:05 PM').time, '12:05')
    assert.equal(dateOf('Oct 22, 2026 11:59 PM').time, '23:59')
  })
  it('numeric dates: month first, or day first when the first number is above 12', () => {
    assert.equal(dateOf('10/22/2026 3:39 PM').date, '2026-10-22')
    assert.equal(dateOf('22/10/2026 15:39').date, '2026-10-22')
  })
  it('an ambiguous numeric date is flagged', () => {
    assert.equal(dateOf('03/04/2026 3:39 PM').ambiguous, true)
  })
  it('time on the next row; no time at all', () => {
    const result = parseReceipt(['Oct 22, 2026', '3:39 PM'])
    assert.equal(result.date.time, '15:39')
    assert.equal(parseReceipt(['Oct 22, 2026']).date.time, null)
  })
  it('rejects impossible dates', () => {
    assert.equal(dateOf('Feb 30, 2026 3:39 PM'), null)
    assert.equal(dateOf('Oct 22, 1999 3:39 PM'), null)
  })
})

describe('nothing useful', () => {
  it('empty or unrelated text finds nothing (so the person types it in)', () => {
    for (const rows of [[], undefined, ['Hello world'], ['']]) {
      const result = parseReceipt(rows)
      assert.equal(result.found, 0)
      assert.equal(result.reference, null)
      assert.equal(result.amount, null)
    }
  })
})

describe('direction', () => {
  it('sent vs received, and unknown', () => {
    assert.equal(parseReceipt(['Express Send', 'Amount 100.00']).direction, 'sent')
    assert.equal(parseReceipt(['You have received PHP 100.00']).direction, 'received')
    assert.equal(parseReceipt(['Amount 100.00']).direction, null)
  })
})

describe('reading by position (two-column receipts)', () => {
  it('puts a label and its value on the same row, even when far apart', () => {
    const rows = rowsFromWords([
      word('Amount', 20, 100),
      word('500.00', 420, 102),
      word('Ref', 20, 160),
      word('No.', 70, 161),
      word('7034', 300, 160),
      word('187', 370, 159),
      word('429812', 420, 162),
    ])
    assert.deepEqual(rows, ['Amount 500.00', 'Ref No. 7034 187 429812'])
    const result = parseReceipt(rows)
    assert.equal(result.amount.value, 500)
    assert.equal(result.reference.value, '7034 187 429812')
  })
  it('keeps words in left-to-right order and rows top to bottom, whatever order they arrive in', () => {
    const rows = rowsFromWords([word('B', 200, 100), word('second', 20, 200), word('A', 20, 101), word('first', 100, 100)])
    assert.deepEqual(rows, ['A first B', 'second'])
  })
  it('ignores empty words and handles nothing', () => {
    assert.deepEqual(rowsFromWords([]), [])
    assert.deepEqual(rowsFromWords(undefined), [])
    assert.deepEqual(rowsFromWords([word('  ', 1, 1)]), [])
  })
  it('plain text becomes rows too', () => {
    assert.deepEqual(rowsFromText('a\r\n\n  b  \nc'), ['a', 'b', 'c'])
  })
})

describe('is the receipt from just now? (catches an old receipt being shown again)', () => {
  const now = new Date('2026-10-22T07:45:00Z').getTime() // 3:45 PM in Manila
  it('a few minutes ago is fine', () => {
    assert.deepEqual(checkReceiptAge('2026-10-22', '15:39', now), { status: 'ok', minutes: 6 })
  })
  it('an hour ago, or yesterday, is flagged', () => {
    assert.equal(checkReceiptAge('2026-10-22', '14:30', now).status, 'old')
    assert.equal(checkReceiptAge('2026-10-21', '15:39', now).status, 'old')
  })
  it('a receipt from the future is flagged', () => {
    assert.equal(checkReceiptAge('2026-10-22', '16:30', now).status, 'future')
  })
  it('only a date: same day passes, another day is flagged', () => {
    assert.equal(checkReceiptAge('2026-10-22', null, now).status, 'ok')
    assert.equal(checkReceiptAge('2026-10-20', null, now).status, 'old')
  })
  it('no date: unknown', () => {
    assert.equal(checkReceiptAge(null, null, now).status, 'unknown')
  })
  it('uses Manila time (11:50 pm there is still that day)', () => {
    const lateNow = new Date('2026-10-22T15:55:00Z').getTime() // 11:55 PM Manila
    assert.equal(checkReceiptAge('2026-10-22', '23:50', lateNow).status, 'ok')
  })
})
