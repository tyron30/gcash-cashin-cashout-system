import { useRef, useState } from 'react'
import { ImagePlus, Trash2 } from 'lucide-react'
import Button from '../common/Button'
import Modal from '../common/Modal'
import { useStore } from '../../hooks/useStore'
import { useToast } from '../../hooks/useToast'
import { updateStoreLogo } from '../../services/storeService'
import { prepareLogo } from '../../utils/logo'

// Owner only: choose a picture, preview it, save it (or remove the current one).
export default function LogoCard() {
  const { logo, storeName, refresh } = useStore()
  const toast = useToast()
  const inputRef = useRef(null)

  const [preview, setPreview] = useState(null)
  const [error, setError] = useState('')
  const [working, setWorking] = useState(false)
  const [confirmRemove, setConfirmRemove] = useState(false)

  async function handleFile(event) {
    const file = event.target.files?.[0]
    event.target.value = '' // lets the same file be chosen again later
    if (!file) return
    setError('')
    setWorking(true)
    try {
      setPreview(await prepareLogo(file))
    } catch (caught) {
      setPreview(null)
      setError(caught.message || 'That picture could not be used.')
    } finally {
      setWorking(false)
    }
  }

  async function save(dataUrl, successMessage) {
    setWorking(true)
    setError('')
    try {
      await updateStoreLogo(dataUrl)
      await refresh()
      setPreview(null)
      setConfirmRemove(false)
      toast.success(successMessage)
    } catch (caught) {
      setError(caught.message || 'Could not save the logo.')
    } finally {
      setWorking(false)
    }
  }

  const shown = preview ?? logo

  return (
    <section aria-labelledby="logo-heading" className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <h2 id="logo-heading" className="text-base font-bold">
        Business logo
      </h2>
      <p className="mt-0.5 text-sm text-slate-600">
        Shown at the top of the app and on printed reports. A square picture works best. It is shrunk automatically.
      </p>

      <div className="mt-4 flex items-center gap-4">
        <div className="flex size-24 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-slate-200 bg-slate-50">
          {shown ? (
            <img src={shown} alt={preview ? 'New logo preview' : `${storeName} logo`} className="size-full object-contain" />
          ) : (
            <ImagePlus className="size-8 text-slate-400" aria-hidden="true" />
          )}
        </div>
        <div className="min-w-0 space-y-2">
          {preview ? (
            <>
              <p className="text-sm font-semibold text-slate-800">Preview. Not saved yet.</p>
              <div className="flex flex-wrap gap-2">
                <Button loading={working} onClick={() => save(preview, 'Logo saved.')}>
                  Save logo
                </Button>
                <Button variant="secondary" disabled={working} onClick={() => setPreview(null)}>
                  Cancel
                </Button>
              </div>
            </>
          ) : (
            <>
              <p className="text-sm text-slate-700">{logo ? 'Your logo is set.' : 'No logo yet.'}</p>
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" loading={working} onClick={() => inputRef.current?.click()}>
                  <ImagePlus className="size-4" aria-hidden="true" />
                  {logo ? 'Change logo' : 'Choose a picture'}
                </Button>
                {logo && (
                  <Button variant="ghost" disabled={working} onClick={() => setConfirmRemove(true)}>
                    <Trash2 className="size-4" aria-hidden="true" />
                    Remove
                  </Button>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      <input ref={inputRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={handleFile} />

      {error && (
        <p role="alert" className="mt-3 text-sm font-medium text-red-700">
          {error}
        </p>
      )}

      {confirmRemove && (
        <Modal
          title="Remove the logo?"
          onClose={() => setConfirmRemove(false)}
          dismissible={!working}
          footer={
            <div className="grid grid-cols-2 gap-3">
              <Button variant="secondary" onClick={() => setConfirmRemove(false)} disabled={working} className="min-h-12">
                Keep it
              </Button>
              <Button variant="danger" loading={working} onClick={() => save(null, 'Logo removed.')} className="min-h-12">
                Remove it
              </Button>
            </div>
          }
        >
          <p className="text-sm text-slate-700">The app goes back to the plain icon. You can add a logo again any time.</p>
        </Modal>
      )}
    </section>
  )
}
