// The one line the engine prints at startup. The session token is NOT in it: the page served by
// the engine receives the token through its <meta name="engine-token">, so the console (and any
// log or screen capture of it) never holds it.
export function startupLine(url: string): string {
  return `Moteur prêt : ${url}/  Ouvrez le site par cette adresse : la page reçoit d'elle-même le jeton de session (il n'est pas affiché). Ctrl+C pour arrêter.`;
}
