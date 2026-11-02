'use strict';
// Content script injected only into the panel's pages (see manifest.json "content_scripts").
// It passes the panel's messages to the extension and the answers back. Classic script (a
// content script cannot be a module): the file is also run by tests/extension/bridge.test.ts
// with fake window, chrome and navigator objects.
//
// Page -> bridge: window.postMessage({ channel, dir: 'req', id, payload }, origin)
// Bridge -> page: window.postMessage({ channel, dir: 'res', id, response }, origin)

const CHANNEL = 'cvpanel-extension';
const MAX_ID_CHARS = 64;

window.addEventListener('message', (event) => {
  // Only this very window, from its own origin; nothing from a frame or another window.
  if (event.source !== window || event.origin !== window.location.origin) return;
  const data = event.data;
  if (!data || typeof data !== 'object' || data.channel !== CHANNEL || data.dir !== 'req') return;
  if (typeof data.id !== 'string' || data.id.length === 0 || data.id.length > MAX_ID_CHARS) return;
  const id = data.id;
  const reply = (response) => window.postMessage({ channel: CHANNEL, dir: 'res', id, response }, window.location.origin);

  // Evaluated now, while the click that caused this message is still fresh.
  const userActivated = navigator.userActivation ? navigator.userActivation.isActive === true : false;
  try {
    chrome.runtime.sendMessage({ payload: data.payload, userActivated }, (response) => {
      if (chrome.runtime.lastError || response === undefined) reply({ ok: false, error: 'unavailable' });
      else reply(response);
    });
  } catch {
    reply({ ok: false, error: 'unavailable' });
  }
});
