# Moteur local de recherche

Petit serveur Node qui tourne **sur votre machine**, à côté du site. Il sert le site construit (`dist/`) et lui permet de lancer la recherche d'annonces avec un navigateur piloté (Playwright, ajouté à la tâche 9).

## Périmètre : Free-Work uniquement

Décision de Walid (R7) : le moteur est construit pour **Free-Work seul**, pour un **usage personnel**. **APEC est exclu** et n'est pas implémenté. Voir `SOURCES.md` pour l'analyse des sources.

## Responsabilité

Vous lancez ce moteur, depuis votre ordinateur et votre connexion, pour votre propre recherche. Vous restez responsable du respect des conditions d'utilisation des sites interrogés. Gardez des volumes faibles, ne le partagez pas, ne l'exposez pas sur un réseau.

## Lancer

Prérequis : Node >= 22.

```bash
npm run build                      # à la racine : produit dist/
cd engine
npm install                        # une seule fois (outils de test et TypeScript)
# Tâche 9 : npx playwright install chromium
# Tâche 9 : node --import tsx src/main.ts   (écrit main.ts et le script « engine » de la racine)
```

Le moteur écoute sur `http://127.0.0.1:8787`. Si le port est pris, il s'arrête avec un message qui le dit.

## Le jeton

À chaque démarrage, le moteur tire un jeton aléatoire (`crypto.randomBytes(24)`, 48 caractères hexadécimaux). Il est :

- affiché **une seule fois**, sur la ligne de démarrage de `main` ;
- injecté dans la page servie : `<meta name="engine-token" content="…">`. Le site le lit et l'envoie dans l'en-tête `X-Engine-Token`.

Ouvrez le site **par le moteur** (`http://127.0.0.1:8787/`), pas depuis un autre serveur. Le jeton change à chaque démarrage.

## Ce qu'il lit et ce qu'il fait

- Lit : le dossier `dist/` (fichiers statiques, rien en dehors).
- Répond : `GET /ping` (`{ engine, version, sources }`, jeton requis) et `POST /search` (flux `text/event-stream`, jeton requis).
- N'écrit rien sur le disque. Ne journalise pas le jeton.

## Garde-fous

- Écoute sur `127.0.0.1` seulement.
- `Host` doit être `127.0.0.1:<port>` ou `localhost:<port>` (anti DNS-rebinding) ; `Origin`, s'il est présent, doit être celui du moteur ; jeton comparé en temps constant. Sinon `403` sans détail.
- Aucun en-tête CORS.
- `/search` : JSON uniquement, 16 Ko maximum, une seule recherche à la fois (`409`), délai de 10 minutes, sources limitées à la liste connue. Fermer l'onglet annule la recherche.
- Statique : GET/HEAD seulement, pas de sortie de `dist/` (`..`, `%2e%2e`, antislash, octet nul, lien symbolique), pas de listing de dossier, `X-Content-Type-Options: nosniff`.

## Tests

```bash
cd engine
npx vitest run
npx tsc --noEmit -p .
```

Le moteur n'importe que des **types** depuis `../src/search/` (`import type`) ; Playwright n'entre jamais dans le build du site.
