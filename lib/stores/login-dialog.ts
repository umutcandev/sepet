"use client"

import * as React from "react"

// pendingToken: Google'ın TOTP'li hesaba ilk bağlanışında modal doğrudan 2FA
// aşamasında açılır (bkz. LoginDialogHost). Modal kapanınca temizlenir ki bir
// sonraki açılış normal giriş ekranıyla başlasın.
// returnTo: giriş sonrası mevcut adres yerine dönülecek yol (ör. henüz URL'e yazılmamış arama).
type Snapshot = { open: boolean; pendingToken: string | null; returnTo: string | null }
type Listener = (snapshot: Snapshot) => void

const CLOSED: Snapshot = { open: false, pendingToken: null, returnTo: null }
let state: Snapshot = CLOSED
const listeners = new Set<Listener>()

function update(next: Snapshot) {
  if (
    next.open === state.open &&
    next.pendingToken === state.pendingToken &&
    next.returnTo === state.returnTo
  ) {
    return
  }
  state = next
  for (const l of listeners) l(state)
}

export const loginDialog = {
  open(returnTo?: string) {
    update({ ...state, open: true, returnTo: returnTo ?? null })
  },
  close() {
    update(CLOSED)
  },
  set(open: boolean) {
    update(open ? { ...state, open } : CLOSED)
  },
  /** Modalı 2FA aşamasında, bu pending token'la aç. */
  openTwoFactor(pendingToken: string, returnTo?: string | null) {
    update({ open: true, pendingToken, returnTo: returnTo ?? null })
  },
  subscribe(l: Listener) {
    listeners.add(l)
    return () => {
      listeners.delete(l)
    }
  },
  get isOpen() {
    return state.open
  },
}

export function useLoginDialog() {
  const [snapshot, setSnapshot] = React.useState<Snapshot>(() => state)
  React.useEffect(() => loginDialog.subscribe(setSnapshot), [])
  return {
    open: snapshot.open,
    pendingToken: snapshot.pendingToken,
    returnTo: snapshot.returnTo,
    openDialog: () => loginDialog.open(),
    closeDialog: loginDialog.close,
    setOpen: loginDialog.set,
    openTwoFactor: loginDialog.openTwoFactor,
  }
}
