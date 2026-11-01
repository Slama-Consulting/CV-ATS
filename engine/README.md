# Moteur local de recherche

Petit serveur Node qui tourne **sur votre machine**, à côté du site. Il sert le site construit (`dist/`) et lui permet de lancer la recherche d'annonces sur Free-Work avec un navigateur piloté (Playwright, Chromium).

## Périmètre : Free-Work uniquement

Décision de Walid (R7) : le moteur est construit pour **Free-Work seul**, pour un **usage personnel**. **APEC est exclu** et n'est pas implémenté. Voir `SOURCES.md` pour l'analyse des sources.

## Responsabilité

Vous lancez ce moteur, depuis votre ordinateur et votre connexion, pour votre propre recherche. Vous restez responsable du respect des conditions d'utilisation des sites interrogés. Gardez des volumes faibles, ne le partagez pas, ne l'exposez pas sur un réseau.

## Lancer

Prérequis : Node >= 22.

```bash
npm run build                      # à la racine : produit dist/
npm --prefix engine install        # une seule fois (outils, TypeScript, Playwright)
npx --prefix engine playwright install chromium   # une seule fois : télécharge le Chromium de Playwright
npm run engine                     # à la racine : démarre le moteur
```

Sans `dist/`, le moteur s'arrête avec un message qui demande de lancer `npm run build` d'abord.

Le moteur écoute sur `http://127.0.0.1:8787`. Si le port est pris, il s'arrête avec un message qui le dit.

## Ce que lit le moteur, et comment

Une seule source : Free-Work (`kind: 'engine'` dans le catalogue). Les autres sites restent des liens que vous ouvrez vous-même.

- Chromium propre à chaque lancement : **pas** votre profil, **pas** vos cookies, identité par défaut du navigateur (rien n'est masqué ni imité), pas de proxy.
- Au plus **50 annonces** par lecture (même si la recherche en demande plus) et **3 pages** de résultats ; **1 seconde au moins** entre deux pages ; **90 secondes** au plus pour la source.
- Une page d'annonce n'est ouverte que si le titre de la carte contient un mot-clé d'un intitulé demandé, et seulement jusqu'au plafond.
- Rien n'est téléchargé que le HTML : images, polices, médias et feuilles de style sont bloqués.
- Seul `free-work.com` (et ses sous-domaines) est contacté : toute requête vers un autre hôte (traqueurs, bibliothèques tierces) est annulée.
- Une page d'erreur HTTP (4xx/5xx) n'est jamais traitée comme une fin normale : signes de vérification anti-robot → `blocked`, sinon `changed`.
- **Page de résultats vides jamais observée en direct** : la phrase « aucune mission… » n'est cherchée que dans la zone principale de la page. À faire par Walid : lancer une recherche absurde (mot sans résultat), enregistrer la page comme fixture et vérifier que le moteur répond `source_done` à 0 et non `changed`.
- Ne visite jamais `/login`, `/logout` ni `/fw-deals`.
- À la moindre page de vérification anti-robot, mur de connexion ou réponse 401, 403 ou 429 : la lecture de Free-Work **s'arrête aussitôt** (`source_error`, raison `blocked`), sans nouvel essai ni contournement. Délai dépassé : `timeout`. Page méconnaissable (aucune annonce reconnue sur une page non vide) : `changed`.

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

Le moteur n'importe que des **types** depuis `../src/search/` (`import type`) ; Playwright n'entre jamais dans le build du site. Les tests n'ouvrent jamais de navigateur ni de site : ils utilisent un navigateur factice et des pages enregistrées (`tests/fixtures/`, vraies pages publiques de Free-Work du 2026-11-01, scripts retirés, plus deux pages écrites à la main : `blocked.html`, `login-wall.html`).
