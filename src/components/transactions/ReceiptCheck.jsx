import { CircleCheck, TriangleAlert } from 'lucide-react'
import { checkReceiptAge } from '../../utils/receiptParser'
import { formatMediumDate } from '../../utils/date'
import { humanAge } from '../../utils/scanSupport'
import Button from '../common/Button'

function formatReceiptTime(time) {
  if (!time) return ''
  const [hour, minute] = time.split(':').map(Number)
  const suffix = hour >= 12 ? 'PM' : 'AM'
  return ` ${((hour + 11) % 12) + 1}:${String(minute).padStart(2, '0')} ${suffix}`
}

// Compares the receipt with "now" and with the kind of transaction. Warns, never blocks.
export default function ReceiptCheck({ receipt, type, isAdmin, onUseDateTime }) {
  if (!receipt) return null

  const age = checkReceiptAge(receipt.date, receipt.time)
  const when = receipt.date ? `${formatMediumDate(receipt.date)}${formatReceiptTime(receipt.time)}` : ''
  const notes = []

  if (age.status === 'ok') {
    notes.push({ ok: true, key: 'age', text: `The receipt is from ${when}${age.minutes !== null ? ` (${humanAge(age.minutes)})` : ''}. That matches now.` })
  } else if (age.status === 'old') {
    notes.push({
      key: 'age',
      text: `This receipt is from ${when}${age.minutes !== null ? ` (${humanAge(age.minutes)})` : ''}, not from just now. Make sure it is not an old receipt being shown again.`,
      canUse: true,
    })
  } else if (age.status === 'future') {
    notes.push({ key: 'age', text: `The receipt time (${when}) is later than this device's clock. Check the time on this device.` })
  }

  if (receipt.ambiguous) notes.push({ key: 'ambiguous', text: 'The date on the receipt could be read two ways (day/month). Check it.' })

  if (type === 'cash_in' && receipt.direction === 'received') {
    notes.push({ key: 'direction', text: 'This looks like money you RECEIVED. For a cash-in, use the receipt for the money you SENT.' })
  }

  if (notes.length === 0) return null

  return (
    <div className="space-y-2" aria-live="polite">
      {notes.map((note) => (
        <div
          key={note.key}
          className={`flex items-start gap-2 rounded-xl px-3 py-2.5 text-sm font-medium ${
            note.ok ? 'bg-emerald-50 text-emerald-900' : 'bg-amber-100 text-amber-900'
          }`}
        >
          {note.ok ? <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden="true" /> : <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />}
          <div className="min-w-0">
            <p>{note.text}</p>
            {note.canUse && isAdmin && receipt.date && (
              <Button variant="secondary" onClick={onUseDateTime} className="mt-2 min-h-10">
                Record it with the receipt's date and time
              </Button>
            )}
          </div>
        </div>
      ))}
      {!isAdmin && age.status === 'old' && (
        <p className="text-xs text-slate-600">The transaction is saved with today's time. Only the owner can record an earlier time.</p>
      )}
    </div>
  )
}
