export const FEEDBACK_NOTICE_KEY = "sepet:guest-beta-notice-dismissed"
export const MCP_NOTICE_KEY = "sepet:guest-mcp-notice-dismissed"

const HINTS = { [FEEDBACK_NOTICE_KEY]: "noticeFeedback", [MCP_NOTICE_KEY]: "noticeMcp" }

/** Kapatılmış kartları ilk boyamadan önce <html data-notice-*="off"> olarak yazar (bkz. SESSION_HINT_SCRIPT). */
export const GUEST_NOTICE_HINT_SCRIPT = `(function(){try{var d=document.documentElement,h=${JSON.stringify(
  HINTS,
)};for(var k in h)if(localStorage.getItem(k)==="1")d.dataset[h[k]]="off"}catch(e){}})()`
