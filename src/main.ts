import { createClient } from './ai/client';
import { AiError } from './types';

const keyInput = document.querySelector<HTMLInputElement>('#key')!;
const button = document.querySelector<HTMLButtonElement>('#test')!;
const out = document.querySelector<HTMLParagraphElement>('#out')!;

button.addEventListener('click', async () => {
  out.textContent = '...';
  try {
    await createClient(keyInput.value.trim()).probe();
    out.textContent = 'OK : appel direct depuis le navigateur réussi.';
  } catch (e) {
    out.textContent = e instanceof AiError ? `Erreur : ${e.kind}` : `Erreur : ${String(e)}`;
  }
});
