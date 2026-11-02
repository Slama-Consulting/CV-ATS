// Toolbar popup: the only place where the user grants (or withdraws) site access.
// chrome.permissions.request needs a click inside an extension page, hence this popup.
import { ALLOWED_SITES, allPermissionPatterns } from './lib/hosts.js';

const stateEl = document.getElementById('state');
const sitesEl = document.getElementById('sites');
for (const s of ALLOWED_SITES) {
  const li = document.createElement('li');
  li.textContent = s;
  sitesEl.appendChild(li);
}

async function refresh() {
  let granted = false;
  try {
    granted = await chrome.permissions.contains({ origins: allPermissionPatterns() });
  } catch {
    granted = false;
  }
  stateEl.textContent = granted ? 'accordé pour tous ces sites' : 'non accordé (la lecture des onglets est impossible)';
}

document.getElementById('grant').addEventListener('click', async () => {
  try {
    await chrome.permissions.request({ origins: allPermissionPatterns() });
  } catch {
    // refused or closed: the state below says so
  }
  await refresh();
});

document.getElementById('revoke').addEventListener('click', async () => {
  try {
    await chrome.permissions.remove({ origins: allPermissionPatterns() });
  } catch {
    // nothing to withdraw
  }
  await refresh();
});

refresh();
