# Lot 1 : résumé pour Walid

Branche `lot1-recherche` (issue de `master` au commit 3c99a27). Rien n'est fusionné ni poussé : la branche est laissée pour que tu la lises.
Spec : `specs/2026-11-01-recherche-auto-dossiers-design.md`. Plan : `plans/2026-11-01-recherche-auto-dossiers-lot1.md`.

## Ce que livre le lot 1

Un troisième onglet, « Trouver des missions », en six écrans : CV, postes et réglages, recherche animée (avec collage), offres notées, choix, dossiers (CV adapté + lettre, éditables, export PDF).

- Catalogue de 12 sites, ajout de tes propres sites (20 au plus), profil prérempli avec tes valeurs (freelance, 400 €/jour, télétravail partiel, France).
- Score des offres par règles locales (compatibilité, télétravail, tarif), rapport A à G des 10 meilleures offres avec une clé.
- Moteur local facultatif (`engine/`) : lit Free-Work, rien d'autre. Sans lui, liens et collage.
- Rien n'est envoyé à un employeur ni à un site d'offres. Coût affiché avant chaque appel payant.
- Crédits `career-ops` et `/hiring-panel` dans le pied de page et dans `THIRD_PARTY_NOTICES.md`.

Résultat des vérifications automatiques : site 52 fichiers / 1206 tests, moteur 6 fichiers / 182 tests (après la vague finale de corrections), `npm run build` et `tsc` du moteur sans erreur.

## Ce que tu as décidé

1. Le site sera mis en production pour tout le monde ; premier utilisateur : toi.
2. Lot 1 sans API de sources d'offres (« juste le lot 1 pour le moment sans API »).
3. Parcours en 6 écrans, validé sur la maquette ; l'écran 5 (choix) vit dans la même vue que la liste notée.
4. Aucun envoi à un employeur, aucune invention dans les CV et lettres (`[À COMPLÉTER]`).
5. Free-Work lu par le moteur local, pour ton usage personnel, le risque de ses CGU est le tien (2026-11-01). APEC reste exclu (ses CGU interdisent les robots).
6. Ajout manuel de sites par l'utilisateur ; moteur local en option (« B et A »).
7. L'animation est jugée par toi sur captures dans la conversation ; la branche est laissée pour lecture, sans fusion ni push.

## Ce que l'assistant a décidé et que tu dois vérifier

Arbitrages du journal (`.superpowers/sdd/2026-11-01-recherche-auto-dossiers-lot1/progress.md`) :

- R1 : une tâche peut retirer `kind: 'engine'` d'un site dont les CGU interdisent ou laissent un doute (le lien reste).
- R2 : `engine/` a son propre `package.json` ; ni le `tsconfig` ni `vitest` de la racine ne le voient.
- R3 : `SceneState.rooms` élargi à `search`, `links`, `scoring` ; l'analyse n'a pas changé.
- R4 : un site sans adresse de recherche vérifiée est livré sans `urlTemplate`, avec `homeUrl` (7 sites sur 12).
- R5 : constat de la tâche 4 : aucun site n'était `engine` ; remplacé par ta décision R7 pour Free-Work.
- R6 : le moteur est injecté dans l'orchestrateur ; sans lui, mode lien et collage.
- R8 : la tâche 12 a été découpée en quatre livraisons relues séparément.
- R9 : formulation des erreurs de source : refusé, page méconnaissable, délai dépassé.
- R10 : l'événement `done` du moteur n'est pas transmis ; l'orchestrateur n'en émet qu'un, à la fin.
- R11 : tableaux Markdown ajoutés au rendu (rapports), plafonnés à 20 colonnes, 2 000 cellules par tableau, 5 000 par document.
- R12 (revue finale) : les recherches ne sont plus enregistrées dans le navigateur ; « Tout effacer » efface aussi les réglages de recherche ; le champ « Zone » est retiré.

Choix du plan et du spec à relire :

- Règle de score : `fit = 1 + 4 × couverture`, télétravail selon l'échelle (5,0 / 4,5 / 4,0 / 3,5 / 3,0 / 1,0), tarif 5 / 4 / 3 / 1, poids 0,4 / 0,4 / 0,2 ; plafond 2,4 pour tarif sous le plancher, pas de télétravail, ou contrat salarié ; seuils 4,0 / 3,5 / 3,0.
- 50 annonces par source, 10 rapports automatiques, lettre de 350 à 420 mots, deux champs facultatifs par offre.
- Les dossiers ne sont écrits qu'au clic sur « Préparer », avec le coût ; deux au plus en même temps ; « Réessayer » repaie les deux parties et garde celle déjà écrite.
- LinkedIn en lien et collage seulement (tu ne t'y es pas opposé, question Q1).
- Mémoire du navigateur : profil de recherche et sites ajoutés seulement (des réglages) ; ni le CV, ni les offres, ni les rapports, ni les dossiers (R12, vague finale). « Tout effacer » de l'Historique efface aussi ces réglages.

Deux points trouvés à la rédaction de la documentation, réglés par la vague finale de corrections :

- **La zone ne servait à rien.** Le champ « Zone » est retiré de l'écran 2. La valeur (« France » par défaut) reste dans le profil enregistré et est toujours transmise au moteur, qui ne s'en sert pas.
- **Les recherches enregistrées ne s'effaçaient pas.** Les recherches ne sont plus enregistrées du tout (R12) : seuls le profil et les sites ajoutés restent, et « Tout effacer » les efface. Le code `src/search/store.ts` est gardé, non branché, pour le lot 2.

## Extension navigateur (ajoutée à la fin du lot 1)

Dossier `extension/` (Chrome/Edge, Manifest V3), client `src/search/extensionClient.ts`, session `src/search/extensionSession.ts`, bloc `src/ui/screens/extensionPanel.ts`. Elle ouvre les recherches des sites non lus par le moteur (un onglet chacun) puis, après un clic et un compte à rebours de 10 s, lit le texte visible des onglets qu'elle a ouverts et le donne au collage existant. Frontière convenue : aucune requête propre, aucun clic, défilement, formulaire ni connexion, aucun cookie.

Deux corrections après revue de sécurité : (1) l'extension valide elle-même chaque adresse (hôte exact et préfixe de chemin, table `SITE_TABLE`) à l'ouverture et avant chaque lecture, et ne fait plus confiance à la liste de sites envoyée par le panel ; un onglet qui a quitté la page de résultats est signalé « navigated_away » et n'est pas lu ; (2) les origines du panel sont épinglées avec leur port (5173, 4173, 8787) et l'origine de l'expéditeur est comparée exactement. Pas de secret d'appairage : le surcroît de friction n'apporte pas grand-chose face à une origine épinglée, et il reste possible plus tard.

Jamais fait en vrai : chargement dans un vrai Chrome/Edge, lecture d'un vrai site connecté, le test Playwright `extension/smoke/smoke.mjs` (Chromium de Playwright impossible à lancer ici, Chrome 137+ ignore `--load-extension`). Chemins de `SITE_TABLE` non vérifiés en direct pour les sites sans adresse de recherche vérifiée.

## Ce qui n'a jamais été fait en vrai

Détail et cases à cocher : `README.md`, section « Manual checks before launch ».

- Lecture de Free-Work en direct (le moteur n'a vu que des pages enregistrées) et la page de résultats vides.
- Appel au modèle depuis un navigateur avec une vraie clé (CORS, le risque principal du projet).
- Impression PDF du CV adapté et de la lettre dans Chrome et Firefox ; animation sur téléphone réel et en mouvement réduit.
- Moteur sur une machine où la lettre de lecteur n'a pas la même casse.
- Licence du projet et licence GSAP : toujours ouvertes.

## Ce qui reste pour les lots 2 à 5

- **Lot 2 :** relais hébergé sans état (Cloudflare Workers + KV probable), sources du groupe A (Adzuna `fr`, offres à distance, EURES), ajout par flux RSS/Atom/JSON Feed ; doublons entre cabinets, ancienneté et statut d'une offre, légitimité, suivi des candidatures et relances.
- **Lot 3 :** panel de relecteurs avant/après dans les dossiers, reformatage selon un modèle de CV.
- **Lot 4 :** préparation d'entretien, négociation, analyse des lacunes récurrentes.
- **Lot 5 :** préparation à la production : politique de confidentialité et mentions RGPD, licence du projet, licence GSAP, test de la clé réelle, limites de débit du relais, attributions des sources.

## Commandes

Depuis `D:\Mes Projets\cv\site-cv` :

```bash
npm ci                                              # une fois
npm run dev                                         # site seul, liens et collage (pas de moteur)
npm test                                            # tests du site
npm run build                                       # type-check + dist/

# Avec le moteur local (Free-Work)
npm --prefix engine install                         # une fois
npx --prefix engine playwright install chromium     # une fois
npm run build
npm run engine                                      # ouvrir l'adresse affichée (le jeton n'est plus affiché : la page le reçoit)

# Tests du moteur
cd engine && npx vitest run && cd ..
npx tsc --noEmit -p engine
```
