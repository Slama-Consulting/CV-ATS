// Service worker: receives the bridge's messages and hands them to the handler.
import { createHandler } from './lib/handler.js';

const handler = createHandler({ chrome });

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  // Only the bridge sends `{ payload, userActivated }`; anything else is refused by the handler.
  const payload = message && typeof message === 'object' ? message.payload : undefined;
  const userActivated = message && typeof message === 'object' && message.userActivated === true;
  handler.handle(payload, sender, userActivated).then(sendResponse, () => sendResponse({ ok: false, error: 'internal' }));
  return true; // answered asynchronously
});
