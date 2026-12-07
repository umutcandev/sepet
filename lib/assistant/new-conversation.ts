export const NEW_CONVERSATION_PATH = "/asistan"

export function needsHardNavigation(): boolean {
  return (
    typeof window !== "undefined" &&
    window.location.pathname.startsWith(`${NEW_CONVERSATION_PATH}/`)
  )
}

export function hardNavigateToNewConversation() {
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- fresh mount kasıtlı; router.push aynı segment'e düşüp remount etmez (bkz. app-shell NewConversationButton drift notu).
  window.location.assign(NEW_CONVERSATION_PATH)
}
