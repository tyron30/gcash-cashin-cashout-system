import { useRef, useState } from 'react'
import { Camera, CircleCheck, Paperclip, TriangleAlert, Upload, X } from 'lucide-react'
import { scanReceipt } from '../../services/receiptScanner'
import { dataUrlBytes, formatBytes } from '../../utils/receiptImage'
import { describeProgress } from '../../utils/scanSupport'
import Button from '../common/Button'

const FIELD_LABELS = [
  ['reference', 'Reference number'],
  ['amount', 'Amount'],
  ['name', 'Name'],
  ['date', 'Date & time'],
]

// Two buttons (camera / upload), then shows what was read. The form fills itself in through onResult.
export default function ReceiptScanner({ type, onResult, onClear, disabled }) {
  const cameraRef = useRef(null)
  const uploadRef = useRef(null)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState({ percent: null, text: '' })
  const [error, setError] = useState('')
  const [last, setLast] = useState(null)

  const isCashOut = type === 'cash_out'

  async function handleFile(event) {
    const file = event.target.files?.[0]
    event.target.value = '' // so the same picture can be chosen again
    if (!file) return

    setBusy(true)
    setError('')
    setLast(null)
    setProgress({ percent: null, text: 'Getting the scanner ready (first time only)…' })
    try {
      const result = await scanReceipt(file, { onProgress: (message) => setProgress(describeProgress(message)) })
      setLast(result)
      if (result.fields.found === 0) {
        setError('Could not find the details in that picture. Try a clearer photo, or type them in.')
      }
      onResult(result)
    } catch (caught) {
      setError(caught.message || 'Could not read that picture.')
    } finally {
      setBusy(false)
    }
  }

  function clear() {
    setLast(null)
    setError('')
    onClear?.()
  }

  const camera = (
    <Button key="camera" variant={isCashOut ? 'primary' : 'secondary'} disabled={disabled || busy} onClick={() => cameraRef.current?.click()} className="min-h-12 flex-1">
      <Camera className="size-5" aria-hidden="true" />
      Take a photo
    </Button>
  )
  const upload = (
    <Button key="upload" variant={isCashOut ? 'secondary' : 'primary'} disabled={disabled || busy} onClick={() => uploadRef.current?.click()} className="min-h-12 flex-1">
      <Upload className="size-5" aria-hidden="true" />
      Upload screenshot
    </Button>
  )

  return (
    <section aria-label="Scan a receipt" className="space-y-3 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-3">
      <div>
        <p className="text-sm font-bold">Scan the receipt</p>
        <p className="text-xs text-slate-600">
          {isCashOut
            ? 'Take a photo of the receipt the customer sent, or upload your screenshot. The details fill in by themselves.'
            : 'Upload the screenshot of the money you sent. The details fill in by themselves.'}
        </p>
      </div>

      <div className="flex gap-2">{isCashOut ? [camera, upload] : [upload, camera]}</div>

      {/* "capture" opens the phone camera. The other one opens the gallery / files. */}
      <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={handleFile} />
      <input ref={uploadRef} type="file" accept="image/*" className="hidden" onChange={handleFile} />

      {busy && (
        <div role="status" className="space-y-1.5">
          <p className="text-sm font-medium text-slate-700">{progress.text}</p>
          <div className="h-2 overflow-hidden rounded-full bg-slate-200">
            <div
              className={`h-full rounded-full bg-emerald-600 transition-all ${progress.percent === null ? 'w-1/3 animate-pulse motion-reduce:animate-none' : ''}`}
              style={progress.percent === null ? undefined : { width: `${progress.percent}%` }}
            />
          </div>
        </div>
      )}

      {error && (
        <p role="alert" className="text-sm font-medium text-red-700">
          {error}
        </p>
      )}

      {last && !busy && (
        <div className="space-y-2 rounded-xl bg-white p-3">
          <div className="flex items-start gap-3">
            {last.thumb && <img src={last.thumb} alt="The receipt you scanned" className="h-16 w-12 shrink-0 rounded-lg border border-slate-200 object-cover" />}
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-1.5 text-sm font-semibold text-emerald-800">
                <CircleCheck className="size-4" aria-hidden="true" />
                Read from the receipt
              </p>
              <ul className="mt-1 text-xs text-slate-700">
                {FIELD_LABELS.map(([key, label]) => (
                  <li key={key}>
                    {label}: <span className={last.fields[key] ? 'font-semibold' : 'text-slate-500'}>{last.fields[key] ? 'found' : 'not found'}</span>
                  </li>
                ))}
              </ul>
            </div>
            <button
              type="button"
              onClick={clear}
              aria-label="Clear the scanned receipt"
              className="-m-1 flex size-9 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>
          {last.evidence ? (
            <p className="flex items-start gap-1.5 text-xs font-medium text-slate-700">
              <Paperclip className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              This receipt picture ({formatBytes(dataUrlBytes(last.evidence))}) will be saved with the transaction as proof.
            </p>
          ) : (
            <p className="flex items-start gap-1.5 text-xs font-medium text-amber-900">
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              {last.evidenceProblem || 'The picture could not be prepared, so it will NOT be saved.'} You can add it later from the transaction.
            </p>
          )}
          <p className="text-xs text-slate-600">Always check the details below before saving. The scanner can make mistakes.</p>
          <details className="text-xs text-slate-600">
            <summary className="cursor-pointer font-semibold text-slate-700">Show what the scanner read</summary>
            <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap rounded-lg bg-slate-100 p-2 text-[11px] text-slate-800">{last.rows.join('\n') || '(nothing)'}</pre>
          </details>
        </div>
      )}
    </section>
  )
}
