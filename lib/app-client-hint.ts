export const APP_CLIENT_KEY = "sepet:istemci"

/** `istemci=android` işaretini ilk boyamadan önce <html data-istemci>'ye yazar; [data-purchase] CSS ile gizlenir (bkz. SESSION_HINT_SCRIPT). */
export const APP_CLIENT_HINT_SCRIPT = `(function(){try{var k=${JSON.stringify(
  APP_CLIENT_KEY,
)};if(new URLSearchParams(location.search).get("istemci")==="android")sessionStorage.setItem(k,"android");if(sessionStorage.getItem(k)==="android")document.documentElement.dataset.istemci="android"}catch(e){}})()`
