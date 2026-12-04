import { useState } from 'react'
import { Ic, Modal } from './ui'

/** "Are you sure?" window before signing out. */
export function ConfirmSignOut({ onCancel, onConfirm }: { onCancel: () => void; onConfirm: () => Promise<void> | void }) {
  const [busy, setBusy] = useState(false)
  return (
    <Modal title="Confirm sign out" onClose={onCancel} size="sm">
      <div className="text-center">
        <div className="w-12 h-12 mx-auto rounded-full bg-amber-50 text-amber-600 flex items-center justify-center mb-3">{Ic.signOut}</div>
        <p className="text-sm font-semibold text-gray-900">Are you sure you want to sign out?</p>
        <p className="text-xs text-gray-500 mt-1">You'll need your email and password to sign back in.</p>
        <div className="grid grid-cols-2 gap-2 mt-6">
          <button autoFocus onClick={onCancel} className="py-2.5 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 text-sm font-semibold">Cancel</button>
          <button disabled={busy} onClick={async () => { setBusy(true); await onConfirm() }}
            className="py-2.5 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-sm font-semibold">{busy ? 'Signing out…' : 'Sign out'}</button>
        </div>
      </div>
    </Modal>
  )
}
