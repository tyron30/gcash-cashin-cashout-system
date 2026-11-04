import { Wallet } from 'lucide-react'
import { useStore } from '../../hooks/useStore'

// The business logo, or a simple default icon until the owner adds one.
export default function BrandMark({ size = 'md' }) {
  const { logo, storeName } = useStore()
  const box = size === 'sm' ? 'size-8 rounded-lg' : 'size-10 rounded-xl'

  if (logo) {
    return (
      <img
        src={logo}
        alt={`${storeName} logo`}
        className={`${box} shrink-0 border border-slate-200 bg-white object-contain`}
      />
    )
  }
  return (
    <span className={`flex ${box} shrink-0 items-center justify-center bg-emerald-700 text-white`}>
      <Wallet className={size === 'sm' ? 'size-4' : 'size-5'} aria-hidden="true" />
    </span>
  )
}
