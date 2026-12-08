import { useRef, useState } from 'react'
import { Paperclip, Upload } from 'lucide-react'
import { useAsyncData } from '../../hooks/useAsyncData'
import { useToast } from '../../hooks/useToast'
import { prepareEvidenceFromFile } from '../../services/receiptScanner'
import { attachReceipt, getTransactionReceipt } from '../../services/transactionService'
import { formatDateTime } from '../../utils/date'
import { formatBytes } from '../../utils/receiptImage'
import Button from '../common/Button'
import Modal from '../common/Modal'
import Skeleton from '../common/Skeleton'

// The receipt picture saved with a transaction (proof). It can be viewed, but never changed or deleted.
export default function ReceiptPanel({ transactionId, canAttach }) {
  const toast = useToast()
  const inputRef = useRef(null)
  const { data, loading, error, reload } = useAsyncData(() => getTransactionReceipt(transactionId), [transactionId])
  const [enlarged, setEnlarged] = useState(false)
  const [working, setWorking] = useState(false)
  const [problem, setProblem] = useState('')

  async function handleFile(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setWorking(true)
    setProblem('')
    try {
      const picture = await prepareEvidenceFromFile(file)
      await attachReceipt(transactionId, picture)
      toast.success('Receipt picture saved.')
      reload()
    } catch (caught) {
      setProblem(caught.message || 'Could not save the receipt picture.')
    } finally {
      setWorking(false)
    }
  }

  return (
    <section aria-labelledby="receipt-heading" className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 id="receipt-heading" className="mb-3 flex items-center gap-2 text-base font-bold">
        <Paperclip className="size-4" aria-hidden="true" />
        Receipt picture
      </h2>

      {error ? (
        <p role="alert" className="text-sm font-medium text-red-700">
          {error}{' '}
          <button type="button" onClick={reload} className="font-semibold underline">
            Try again
          </button>
        </p>
      ) : !data && loading ? (
        <Skeleton className="h-40" />
      ) : data ? (
        <div className="space-y-3">
          <button
            type="button"
            onClick={() => setEnlarged(true)}
            className="block overflow-hidden rounded-xl border border-slate-200 bg-slate-50"
            aria-label="Open the receipt picture bigger"
          >
            <img src={data.image} alt="The saved receipt" className="max-h-64 w-auto max-w-full object-contain" />
          </button>
          <p className="text-xs text-slate-600">
            Tap the picture to enlarge it. Saved by {data.savedBy} on {formatDateTime(data.savedAt)} ({formatBytes(data.sizeBytes)}).
            <br />
            It cannot be changed or deleted. Fingerprint: <span className="font-mono" title={data.sha256}>{data.sha256.slice(0, 16)}…</span>
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-slate-700">No receipt picture was saved for this transaction.</p>
          {canAttach && (
            <>
              <Button variant="secondary" loading={working} onClick={() => inputRef.current?.click()}>
                <Upload className="size-4" aria-hidden="true" />
                Add a receipt picture
              </Button>
              <input ref={inputRef} type="file" accept="image/*" className="hidden" onChange={handleFile} />
              <p className="text-xs text-slate-600">A picture can be added once. After that it cannot be replaced.</p>
            </>
          )}
        </div>
      )}

      {problem && (
        <p role="alert" className="mt-3 text-sm font-medium text-red-700">
          {problem}
        </p>
      )}

      {enlarged && data && (
        <Modal title="Receipt picture" onClose={() => setEnlarged(false)}>
          <img src={data.image} alt="The saved receipt" className="mx-auto max-h-[70dvh] w-auto max-w-full object-contain" />
        </Modal>
      )}
    </section>
  )
}
