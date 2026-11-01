# Site « Plateau de recrutement » — Plan de construction

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Un site statique bilingue (FR/EN) où l'utilisateur dépose son CV et une offre, voit un film animé d'un plateau de recrutement, et reçoit un score /100, un rapport, un CV réécrit, plus la transformation de son CV selon un modèle.

**Architecture:** Application Vite + TypeScript sans serveur. Couches séparées : `core/` (logique pure, testable, sans DOM), `ai/` (appels API Claude depuis le navigateur avec la clé de l'utilisateur), `scene/` (animation SVG), `ui/` (écrans). Le pipeline émet des événements que la scène écoute ; la scène n'invente jamais de résultat.

**Tech Stack:** Vite, TypeScript, Vitest, GSAP, pdf.js (`pdfjs-dist`), `mammoth`, SDK `@anthropic-ai/sdk` (mode navigateur), HTML/CSS/SVG.

**Spec:** `docs/superpowers/specs/2026-11-01-cv-panel-site-design.md` (lire d'abord, notamment §3, §5, §9 bis).

## Global Constraints

- Site 100 % statique : aucun serveur du projet, aucun envoi de CV ou de clé ailleurs que l'appel direct vers l'API Anthropic avec la clé de l'utilisateur.
- Clé API gardée en mémoire seulement ; enregistrée dans le navigateur uniquement si l'utilisateur coche la case.
- Aucune invention : le CV généré ne contient que des faits du CV d'origine ou fournis par l'utilisateur ; fait manquant = `[À COMPLÉTER : …]` (EN : `[TO COMPLETE: …]`).
- Jamais de promesse « 100 % compatible » ni « top 3 » dans l'interface ; afficher que c'est un avis de modèles de langage, pas une garantie.
- Interface, rapports et CV générés en FR et EN ; langue du CV généré choisie par l'utilisateur (défaut : langue de l'offre).
- 2D uniquement, SVG/CSS + GSAP ; fluide sur téléphone ; respecter `prefers-reduced-motion`.
- Crédit à conserver visible : « basé sur /hiring-panel par Alex Chen (@nocodealex), MIT ».
- Coût réel estimé affiché à l'utilisateur avant tout envoi à l'API.
- Pondération du score (choix du plan) : contrôles ATS 30, mots-clés 30, relecteurs IA 40. Score partiel (sans clé) = (ATS + mots-clés) ramené sur 100, étiqueté « partiel ».

## Review Focus

1. CV dont l'extraction ne donne aucun texte (PDF scanné) : message clair, pas de plantage, proposition d'envoyer en image si clé présente.
2. Réponse IA qui n'est pas du JSON valide ou à moitié vide : la pièce passe en erreur lisible, les autres continuent, jamais d'écran figé.
3. Clé invalide, crédit épuisé ou limite de débit en plein parcours : message précis, le site retombe en mode sans clé avec les résultats déjà obtenus conservés.
4. CV en français et offre en anglais (ou l'inverse) : mots-clés et noms de sections ne donnent pas un faux « tout manque ».
5. CV très long (10+ pages) ou fichier énorme : refus ou troncature explicite avant l'envoi, avec le coût recalculé.

---

## Structure des fichiers

```
site-cv/
  package.json, tsconfig.json, vite.config.ts, index.html
  src/
    main.ts                      point d'entrée, routage des écrans
    types.ts                     types partagés (voir Task 1)
    i18n/{index.ts,fr.ts,en.ts}  textes et fonction t()
    core/
      extract.ts                 PDF/DOCX/texte -> ExtractedDoc
      atsChecks.ts               contrôles ATS locaux
      keywords.ts                extraction et comparaison de mots-clés FR/EN
      score.ts                   calcul du score partiel et complet
      invention.ts               contrôle « aucune invention »
    ai/
      client.ts                  appel API, erreurs typées, estimation de coût
      reviewers.ts               un appel par pièce, schémas JSON
      rewriter.ts                questions du rédacteur + réécriture
      modelCv.ts                 fonction 2 : analyse du modèle (vision) + génération
    pipeline/
      pipeline.ts                orchestration + événements
    scene/
      floorplan.ts, secretary.ts, camera.ts, rooms.ts
    ui/
      screens/{input,key,scene,results,editor,modelcv}.ts
      pdfExport.ts
  tests/                          miroir de src/, fixtures dans tests/fixtures/
  README.md
```

### Task 1: Squelette, types partagés et sonde de l'API (premier test du projet)

**Files:**
- Create: `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `src/main.ts`, `src/types.ts`, `src/ai/client.ts`, `tests/ai/client.test.ts`
- Test: `tests/ai/client.test.ts`

**Interfaces:**
- Produces (dans `src/types.ts`) :
  `type Lang = 'fr'|'en'`
  `interface ExtractedDoc { text: string; pages: number; hasText: boolean; images?: string[] }`
  `interface Offer { text: string; title?: string; lang: Lang }`
  `type RoomId = 'ats'|'recruiter'|'managerCeo'|'colleagueRival'|'reportScore'|'writer'`
  `interface Finding { quote: string; problem: string; flaggedBy: string[]; severity: 1|2|3|4|5 }`
  `interface RoomResult { room: RoomId; verdict: string; findings: Finding[]; raw?: unknown }`
  `type AiErrorKind = 'invalid_key'|'no_credit'|'rate_limit'|'network'|'bad_response'`
  `class AiError extends Error { kind: AiErrorKind }`
- Produces (`src/ai/client.ts`) :
  `createClient(apiKey: string): AiClient`
  `interface AiClient { complete(opts:{system:string; user:string|ContentPart[]; schemaName?:string; maxTokens:number}): Promise<string>; probe(): Promise<void>; estimateCostEur(inputChars:number, outputTokens:number): number }`

- [ ] **Step 1:** `git init` dans `site-cv/` ; ajouter `.gitignore` (`node_modules`, `dist`, `.superpowers/`) ; initialiser Vite + TypeScript + Vitest.
- [ ] **Step 2: Write the failing tests** dans `tests/ai/client.test.ts` : `probe()` rejette avec `AiError` de kind `invalid_key` sur une réponse 401 simulée ; `no_credit` sur 402/400 « credit » ; `rate_limit` sur 429 ; `network` sur échec de fetch ; `bad_response` si la réponse n'a pas de texte.
- [ ] **Step 3: Run** `npx vitest run tests/ai/client.test.ts` — Expected: FAIL (module absent).
- [ ] **Step 4: Implement** `createClient` avec `@anthropic-ai/sdk` en mode navigateur (option d'accès direct navigateur) ; mapper les erreurs HTTP vers `AiError`. Le modèle est une constante `MODEL` en tête de fichier (choisir le modèle le moins cher suffisant pour du JSON structuré ; documenter le choix en commentaire).
- [ ] **Step 5: Run** les tests — Expected: PASS.
- [ ] **Step 6: Sonde réelle (manuelle, une fois)** : page `index.html` minimale avec un champ clé et un bouton « tester », qui appelle `probe()`. Vérifier dans un vrai navigateur avec une vraie clé que l'appel direct fonctionne (pas de blocage CORS). **Si cela échoue : s'arrêter et remonter à Walid avant toute autre tâche** (la spec prévoit alors un proxy).
- [ ] **Step 7: Commit** `git add -A && git commit -m "feat: skeleton, shared types, API client and probe"`

### Task 2: Internationalisation FR/EN

**Files:** Create `src/i18n/index.ts`, `fr.ts`, `en.ts` ; Test `tests/i18n/i18n.test.ts`

**Interfaces:**
- Produces: `setLang(l: Lang): void`, `getLang(): Lang`, `t(key: string, vars?: Record<string,string|number>): string`. Les deux dictionnaires ont exactement les mêmes clés.

- [ ] **Step 1: Test** `fr and en have identical key sets` ; `t('missing.key')` renvoie la clé et ne lève pas ; `t('score.partial')` en fr contient « partiel », en en contient « partial » ; interpolation `{n}`.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** dictionnaires plats ; langue par défaut = `navigator.language`, mémorisée seulement en mémoire.
- [ ] **Step 4: Run** — PASS. **Step 5: Commit** `feat: i18n fr/en`.

### Task 3: Extraction de documents

**Files:** Create `src/core/extract.ts` ; Test `tests/core/extract.test.ts` ; Fixtures `tests/fixtures/{cv-text.pdf, cv-scanned.pdf, cv.docx}`

**Interfaces:**
- Consumes: `ExtractedDoc` (Task 1).
- Produces: `extractDocument(file: File): Promise<ExtractedDoc>` ; `extractFromText(text: string): ExtractedDoc` ; `MAX_PAGES = 10`.

- [ ] **Step 1: Tests** : PDF texte → `hasText === true`, texte contient une phrase connue de la fixture ; PDF scanné → `hasText === false` et `images` rempli (pages rendues en data-URL, limitées à `MAX_PAGES`) ; DOCX → texte extrait ; PDF de plus de `MAX_PAGES` pages → lève une erreur `too_long` avec le nombre de pages ; fichier d'un autre type → erreur `unsupported`.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement** avec `pdfjs-dist` (worker via Vite) et `mammoth` ; `hasText` faux si moins de 50 caractères utiles. **Step 4: Run** — PASS. **Step 5: Commit** `feat: document extraction`.

### Task 4: Contrôles ATS locaux

**Files:** Create `src/core/atsChecks.ts` ; Test `tests/core/atsChecks.test.ts`

**Interfaces:**
- Consumes: `ExtractedDoc`, `Lang`.
- Produces: `interface AtsIssue { id: string; line?: string; severity: 1|2|3|4|5; messageKey: string }` ; `runAtsChecks(doc: ExtractedDoc, lang: Lang): { issues: AtsIssue[]; scoreOutOf30: number }`.

- [ ] **Step 1: Tests** (une phrase d'assertion par cas) : texte sans e-mail ni téléphone → issue `contact_missing` ; aucune date reconnue → `dates_unclear` ; sections non standard (« Mon parcours de vie ») → `section_name_unusual` en citant la ligne ; texte en colonnes mélangées (lignes très courtes alternées) → `layout_columns_suspected` ; plus de 2 pages ou moins de 150 mots → `length` ; CV propre de référence → `issues` vide et `scoreOutOf30 === 30` ; noms de sections FR et EN reconnus (« Expérience » et « Experience »).
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement** : règles pures par heuristiques ; `scoreOutOf30 = 30 - somme(pénalités)`, plancher 0, pénalité = 2 × sévérité.
- [ ] **Step 4: Run** — PASS. **Step 5: Commit** `feat: local ATS checks`.

### Task 5: Mots-clés FR/EN

**Files:** Create `src/core/keywords.ts` ; Test `tests/core/keywords.test.ts`

**Interfaces:**
- Produces: `extractKeywords(text: string, lang: Lang): string[]` ; `compareKeywords(offer: Offer, cvText: string): { matched: string[]; missing: string[]; coverage: number /*0..1*/; scoreOutOf30: number; degraded: boolean }` ; `degraded` vrai si l'offre ne contient qu'un intitulé (moins de 40 mots).

- [ ] **Step 1: Tests** : accents et casse ignorés (« développeur » = « Developpeur ») ; pluriels simples (« compétences » ↔ « compétence ») ; mots vides FR et EN ignorés ; **offre EN + CV FR** : les termes techniques communs (« Python », « Docker ») comptent comme trouvés, les termes uniquement EN sont listés `missing` sans faire tomber la couverture à 0 pour les noms propres ; offre intitulé seul → `degraded === true` et `scoreOutOf30` borné à 15 ; couverture 100 % → `scoreOutOf30 === 30`.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement** : normalisation Unicode NFD, racinisation légère maison, fréquence pour classer les mots-clés de l'offre (garder les 30 premiers). **Step 4: Run** — PASS. **Step 5: Commit** `feat: keyword matching`.

### Task 6: Score

**Files:** Create `src/core/score.ts` ; Test `tests/core/score.test.ts`

**Interfaces:**
- Produces: `interface ScoreResult { total: number /*0..100*/; kind: 'partial'|'full'; parts: { ats: number; keywords: number; reviewers?: number } }` ; `computeScore(ats30: number, kw30: number, reviewers40?: number): ScoreResult`.

- [ ] **Step 1: Tests** : `computeScore(30,30,40).total === 100`, `kind:'full'` ; `computeScore(30,30).total === 100`, `kind:'partial'` ; `computeScore(15,15).total === 50` partiel ; entrées hors bornes ramenées dans [0, max] ; jamais NaN.
- [ ] **Step 2–4:** FAIL → implémenter (partiel = (ats+kw)/60×100, arrondi) → PASS. **Step 5: Commit** `feat: scoring`.

### Task 7: Relecteurs IA (une pièce = un appel)

**Files:** Create `src/ai/reviewers.ts` ; Test `tests/ai/reviewers.test.ts`

**Interfaces:**
- Consumes: `AiClient`, `Offer`, `ExtractedDoc`, `RoomResult`.
- Produces: `runRoom(client: AiClient, room: Exclude<RoomId,'writer'>, cv: ExtractedDoc, offer: Offer, lang: Lang): Promise<RoomResult>` ; `reviewersScoreOutOf40(results: RoomResult[]): number` ; `mergeFindings(results: RoomResult[]): Finding[]` (dédoublonnées, triées par gravité décroissante, `flaggedBy` cumulé).
- Les consignes de chaque pièce reprennent celles du skill `hiring-panel` (`hiring-panel-skill/skills/hiring-panel/SKILL.md`, §2–§5) ; la réponse demandée est un JSON validé contre un schéma.

- [ ] **Step 1: Tests** avec un `AiClient` factice : JSON valide → `RoomResult` correct ; JSON invalide ou tronqué → lève `AiError('bad_response')` ; chaque citation (`quote`) absente du CV est écartée (anti-hallucination) ; `mergeFindings` fusionne deux findings identiques et cumule `flaggedBy` ; `reviewersScoreOutOf40` ∈ [0,40].
- [ ] **Step 2–4:** FAIL → implémenter → PASS. **Step 5: Commit** `feat: AI reviewers`.

### Task 8: Rédacteur, questions et contrôle d'invention

**Files:** Create `src/ai/rewriter.ts`, `src/core/invention.ts` ; Test `tests/ai/rewriter.test.ts`, `tests/core/invention.test.ts`

**Interfaces:**
- Produces: `askWriterQuestions(client, findings: Finding[], cv, offer, lang): Promise<{ id: string; question: string }[]>` ; `rewriteCv(client, cv, offer, findings, answers: Record<string,string>, outLang: Lang): Promise<string>` (Markdown) ; `findInventions(original: string, rewritten: string, answers: Record<string,string>): string[]` (nombres, dates, noms d'employeurs présents dans le texte réécrit mais ni dans l'original ni dans les réponses).

- [ ] **Step 1: Tests** : `findInventions` signale « 40 % » ajouté qui n'est ni dans l'original ni dans les réponses ; ne signale rien quand les chiffres viennent des réponses ; un fait manquant reste sous forme `[À COMPLÉTER : …]` ; `rewriteCv` relance une fois avec la liste des inventions détectées, et si elles persistent les remplace par `[À COMPLÉTER : …]` ; langue de sortie respectée.
- [ ] **Step 2–4:** FAIL → implémenter → PASS. **Step 5: Commit** `feat: writer and no-invention guard`.

### Task 9: Pipeline et événements

**Files:** Create `src/pipeline/pipeline.ts` ; Test `tests/pipeline/pipeline.test.ts`

**Interfaces:**
- Consumes: Tasks 3–8.
- Produces: `type PipelineEvent = {type:'room_started';room:RoomId} | {type:'room_progress';room:RoomId;line:string} | {type:'room_done';room:RoomId;result:RoomResult} | {type:'room_error';room:RoomId;error:AiError} | {type:'needs_answers';questions:{id:string;question:string}[]} | {type:'finished';score:ScoreResult;before:ScoreResult;cv:string}` ; `runPipeline(input:{cv:ExtractedDoc; offer:Offer; client?:AiClient; outLang:Lang; minRoomMs:number}, emit:(e:PipelineEvent)=>void, askUser:(q:{id:string;question:string}[])=>Promise<Record<string,string>>): Promise<void>`.
- Les pièces IA sont lancées en parallèle dès le départ ; les événements sont émis dans l'ordre du plan (la secrétaire n'avance que quand la pièce est prête). Sans `client`, les pièces IA émettent `room_done` avec verdict `needs_key`. « Après » = mêmes contrôles locaux sur le CV réécrit (+ un appel relecteur si clé).

- [ ] **Step 1: Tests** (client factice) : ordre des événements conforme au plan ; chaque `room_done` n'arrive qu'après sa pièce précédente ; `minRoomMs` respecté en mode sans clé (horloge simulée) ; erreur `invalid_key` sur une pièce → `room_error`, les autres pièces et le score partiel continuent ; `before` et `finished.score` partiels sans clé ; `needs_answers` émis avant la réécriture, et `askUser` qui renvoie `{}` (passer) mène quand même à `finished`.
- [ ] **Step 2–4:** FAIL → implémenter → PASS. **Step 5: Commit** `feat: pipeline orchestration`.

### Task 10: Scène animée

**Files:** Create `src/scene/{floorplan,secretary,camera,rooms}.ts`, `src/ui/screens/scene.ts` ; Test `tests/scene/scene.test.ts` (logique, pas le rendu)

**Interfaces:**
- Consumes: `PipelineEvent`.
- Produces: `createScene(root: HTMLElement): Scene` ; `interface Scene { handle(e: PipelineEvent): void; destroy(): void }` ; `ROOM_ORDER: RoomId[]` (plan §4 : Accueil → ats → recruiter → managerCeo → colleagueRival → reportScore → writer → Accueil).

- [ ] **Step 1: Tests** : `handle` d'une séquence d'événements place la secrétaire dans la bonne pièce (état exposé par `scene.state`) ; `room_error` marque la pièce « erreur » sans bloquer le parcours ; `needs_key` affiche la pièce en gris « clé requise » ; `prefers-reduced-motion` → déplacements instantanés ; `destroy` retire les écouteurs.
- [ ] **Step 2–4:** FAIL → implémenter le plan en SVG selon la maquette `.superpowers/brainstorm/*/content/plan-appartement.html`, la secrétaire déplacée par GSAP, le texte de `room_progress` qui défile dans la pièce active. Sur écran étroit, `camera.ts` suit la secrétaire. → PASS.
- [ ] **Step 5: Vérification visuelle manuelle** à 375 px et 1280 px de large : pas de défilement horizontal de la page, secrétaire toujours visible.
- [ ] **Step 6: Commit** `feat: animated floor plan scene`.

### Task 11: Écrans, résultats, édition et export PDF

**Files:** Create `src/ui/screens/{input,key,results,editor}.ts`, `src/ui/pdfExport.ts`, modifier `src/main.ts` ; Test `tests/ui/flow.test.ts`

**Interfaces:**
- Consumes: `runPipeline`, `createScene`, `extractDocument`, `t`.
- Produces: écran d'entrée (dépôt de CV, texte de l'offre ou intitulé, choix de langue du CV, clé facultative avec case « mémoriser », coût estimé), écran résultats (score avant/après, mode partiel étiqueté, rapport, liste des pires défauts), éditeur du CV final, `exportPdf(html: string): void` (impression du navigateur).

- [ ] **Step 1: Tests** (jsdom) : sans clé, le bouton de lancement reste actif et affiche « mode partiel » ; clé non mémorisée → rien dans `localStorage` ; clé mémorisée → présente ; l'avertissement « avis de modèles de langage, pas une garantie » est dans le DOM de l'écran résultats ; offre vide et intitulé vide → erreur de formulaire ; changement de langue met à jour les textes.
- [ ] **Step 2–4:** FAIL → implémenter → PASS. **Step 5: Commit** `feat: screens, results, editor, PDF export`.

### Task 12: Fonction 2 — transformer le CV selon un modèle

**Files:** Create `src/ai/modelCv.ts`, `src/ui/screens/modelcv.ts` ; Test `tests/ai/modelCv.test.ts`

**Interfaces:**
- Produces: `interface ModelStyle { columns: 1|2; palette: string[]; fonts: string[]; sectionOrder: string[]; tone: string; maxWords: number }` ; `analyzeModel(client, model: ExtractedDoc /*images requises*/): Promise<ModelStyle>` ; `renderInModel(client, userCv: string, style: ModelStyle, outLang: Lang): Promise<string /*HTML+CSS*/>` ; `atsReadabilityWarning(style: ModelStyle): string | null` (avertit si 2+ colonnes, polices décoratives ou palette très chargée).
- Coût affiché avant l'envoi via `estimateCostEur` ; sans clé : proposer uniquement les modèles intégrés (au moins 3 `ModelStyle` fournis en dur dans `src/ai/builtinModels.ts`).

- [ ] **Step 1: Tests** (client factice) : `analyzeModel` valide le JSON selon `ModelStyle` et rejette un style sans `sectionOrder` ; `renderInModel` ne contient que des faits du CV utilisateur (réutiliser `findInventions`) ; `atsReadabilityWarning` non nul pour 2 colonnes, nul pour 1 colonne sobre ; sans clé, `analyzeModel` n'est jamais appelé et les modèles intégrés sont proposés.
- [ ] **Step 2–4:** FAIL → implémenter → PASS. L'écran affiche la prévisualisation, le coût, l'avertissement ATS, l'édition puis l'export PDF.
- [ ] **Step 5: Commit** `feat: model-based CV transformation`.

### Task 13: Finitions, accessibilité, déploiement

**Files:** Create `README.md` ; Modify `index.html`, CSS global ; Test `tests/a11y.test.ts`

- [ ] **Step 1: Tests** : toutes les images/SVG interactifs ont un nom accessible ; le focus clavier atteint le dépôt, le lancement et l'export ; le crédit « Alex Chen (@nocodealex), MIT » est présent dans le pied de page ; aucune chaîne « 100 % compatible » ni « top 3 » dans les deux dictionnaires.
- [ ] **Step 2–4:** FAIL → corriger → PASS.
- [ ] **Step 5:** `npm run build` doit réussir ; README : installation, lancement, déploiement GitHub Pages/Netlify, limites connues (lien d'offre non lu, avis non garanti).
- [ ] **Step 6: Commit** `chore: polish, a11y, docs`.

---

## Auto-relecture

- **Couverture de la spec :** §2.1–2.6 → Tasks 3–11 ; fonction 2 → Task 12 ; §3 non-objectifs → Global Constraints + Task 13 ; §5 local/clé → Tasks 4–6, 9 ; §6 contraintes → Tasks 1, 11 ; §9 bis 1–8 → Tasks 1, 3, 5, 8, 9, 10.
- **Cohérence des types :** `RoomId`, `Finding`, `RoomResult`, `ExtractedDoc` définis en Task 1 et réutilisés tels quels ; `computeScore` (Task 6) consomme les sorties `/30` et `/40` des Tasks 4, 5, 7.
- **Dépendances :** Task 1 bloque tout ; Tasks 2–6 sont indépendantes entre elles ; 7–8 dépendent de 1 ; 9 dépend de 3–8 ; 10 et 11 de 9 ; 12 de 7–8 ; 13 en dernier.
- **Risque principal :** l'appel navigateur → API (Task 1, étape 6). Le plan s'arrête là s'il échoue.
