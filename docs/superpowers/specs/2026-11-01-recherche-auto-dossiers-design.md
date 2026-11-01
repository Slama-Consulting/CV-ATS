# Recherche automatique de missions et dossiers de candidature — document de conception (v2, produit public)

Date : 2026-11-01 · Demande de : Walid · Statut : brouillon révisé, en attente de la vérification d'un constructeur indépendant puis de l'approbation de Walid.

Ce document étend le site existant « Panel CV » (`D:\Mes Projets\cv\site-cv`, voir `2026-11-01-cv-panel-site-design.md`). Il ne le remplace pas. **[Walid]** = décision de Walid. **[Mon choix]** = appel de l'assistant, à vérifier. **[À vérifier]** = fait non confirmé par l'assistant, le constructeur doit le contrôler avant de s'appuyer dessus.

La v1 supposait un site pour Walid seul avec un moteur local. Walid a précisé que le site sera **mis en production pour tout le monde** [Walid]. L'architecture change en conséquence.

## 1. Intention et pourquoi

Un freelance ou un candidat dépose son CV, confirme les postes à chercher, laisse la recherche tourner (mise en scène animée), reçoit des offres notées, en choisit une ou plusieurs, et obtient pour chacune un CV adapté et une lettre de motivation. **Rien n'est jamais envoyé à un employeur ou à un cabinet.** [Walid]

Premier utilisateur : Walid (mission freelance Android, télétravail maximal, 400 €/jour minimum). Mais le produit est général : postes, tarif, télétravail et zone sont des réglages de l'utilisateur.

## 2. Objectifs

1. Parcours en 6 écrans (maquette : `.superpowers/brainstorm/232-1793560678/content/parcours-6-etapes.html`, validée par « ok » de Walid) : dépôt du CV → postes proposés à confirmer → recherche animée → offres notées → choix → un dossier (CV adapté + lettre) par offre. [Walid]
2. Recherche **automatique** sur plusieurs sites, **avec le maximum de sites de recrutement par défaut, surtout orientés freelance**, et la possibilité pour l'utilisateur d'en ajouter d'autres à la main. [Walid]
3. Site « complet » : reprend aussi les fonctions de `career-ops` et `hiring-panel` qui servent ce parcours (§6.2). [Walid]
4. Animation soignée (§8). [Walid]
5. Fonctionne sur ordinateur **et téléphone** pour tout ce qui passe par le site hébergé. FR et EN.
6. Mode avancé pour la recherche locale sur Free-Work et APEC (§5, option B). [Walid : « B et A »]

## 3. Non-objectifs et anti-objectifs

- **Aucun envoi.** Pas de candidature automatique, pas d'e-mail, pas de remplissage de formulaires de sites tiers.
- **Aucune invention** dans les CV et lettres : seulement des faits du CV d'origine ou donnés par l'utilisateur ; sinon `[À COMPLÉTER : …]`.
- **Pas de promesse de résultat.** Le score est un avis.
- **Pas de lecture de masse de sites par le serveur public.** Le serveur hébergé ne lit que des API et flux dont les conditions l'autorisent. Pas de contournement de CAPTCHA ni de protections anti-robot, nulle part.
- **Pas de stockage des CV sur un serveur du projet.** Le CV reste dans le navigateur (§7).
- Pas de comptes, pas de paiement, pas de statistiques personnelles.
- Pas de dépendance à Firecrawl ou autre service de lecture payant pour le fonctionnement normal.

## 4. Contraintes

- Site statique hébergé (GitHub Pages ou Netlify, https), plus **un petit relais de recherche sans état** (fonction serverless) pour les sources à API. [Mon choix]
- Appels à l'API Claude depuis le navigateur avec la clé de l'utilisateur, comme aujourd'hui. [Mon choix, hérité de la v1] Une version où le projet paie les appels n'est pas prévue : coût et abus.
- Le tri par règles (télétravail, tarif, mots-clés) passe avant l'IA pour limiter le coût.
- Licences : `career-ops` (MIT, Santiago Fernández de Valderrama) et `hiring-panel` (MIT, Alex Chen) : crédits visibles. Licence du projet à choisir par Walid, GSAP à vérifier (déjà dans le README).
- Node `^22.22.2 || ^24.15.0 || >=26`.

## 5. Architecture **[Mon choix, à vérifier par le constructeur]**

Quatre parties, en couches :

1. **Le site** (interface, animation, extraction du CV, notation locale, appels IA). Statique, existant.
2. **Le relais de recherche** (nouveau, serverless, sans état, sans base de données). Reçoit seulement des paramètres de recherche : mots-clés, lieu, type de contrat, télétravail. **Il ne reçoit jamais le CV.** Il interroge les sources autorisées (§6.3, groupe A), normalise les annonces en un format commun, applique un cache court et une limite de débit par adresse. Les clés d'API des sources restent côté relais, jamais dans le navigateur. Il n'accepte que des sources d'une **liste blanche** ; il ne va jamais chercher une adresse arbitraire saisie par un utilisateur (risque SSRF).
3. **Les sources « lien » sans API** (groupe B) : le site construit une adresse de recherche préremplie avec les mots-clés de l'utilisateur et l'ouvre dans **son** navigateur ; l'utilisateur colle ensuite le texte de la page de résultats ou d'une annonce, et le site l'analyse. Rien n'est lu par un serveur.
4. **Le moteur local** (option B, facultatif, pour Walid et les utilisateurs avancés qui le lancent eux-mêmes sur leur ordinateur) : petit serveur Node sur `127.0.0.1` servant le site, qui lit Free-Work et APEC avec un Chromium propre piloté par Playwright. Même modèle de données que le relais. La responsabilité de ces lectures est celle de la personne qui lance le moteur chez elle. Il n'est **pas** hébergé.

Sans relais et sans moteur, le site retombe sur le mode « coller une offre » du site actuel. Jamais d'écran mort.

## 6. Fonctions

### 6.1 Parcours principal (lot 1)

1. **Dépôt du CV** : PDF, Word ou texte collé ; extraction locale (existant).
2. **Postes proposés, à confirmer** : intitulés proposés à partir du CV par le lexique local (`skillsLexicon.ts`), affinés par l'IA si une clé est saisie ; l'utilisateur coche, retire, ajoute les siens, et règle type de contrat (freelance, CDI), tarif minimum, télétravail souhaité, zone, durée, sources à interroger. Valeurs de départ de Walid : freelance, 400 €/jour, télétravail partiel accepté, France. **Rien ne part avant « Confirmer et lancer ».**
3. **Recherche animée.** Sources du groupe A : le relais répond, la secrétaire rapporte les annonces. Sources du groupe B : le plateau montre un bureau « à visiter » avec le lien prérempli ; l'utilisateur ouvre, copie, colle ; l'animation reprend. Annuler arrête réellement les appels en cours.
4. **Offres notées** : titre, entreprise ou cabinet, tarif affiché, télétravail, ancienneté, source, score sur 5, décision (Postuler / À considérer / Se renseigner d'abord / Passer). Règles de télétravail et de tarif reprises de `modes/_profile.md` de `career-ops`, modifiables (paliers actuels : 5,0 / 4,5 / 4,0 / 3,5 / 3,0 / 1,0 selon les jours sur site). Chaque ligne ouvre le rapport complet (blocs A à G).
5. **Choix** : une ou plusieurs offres.
6. **Dossiers** : par offre, un CV adapté et une lettre, modifiables, exportables en PDF. Le panel de `hiring-panel` qui note le CV adapté (avant/après) est intégré au **lot 3** (voir §10) ; au lot 1, le CV adapté est écrit avec le rédacteur existant. Contrôle anti-invention du site, étendu aux lettres.

### 6.2 Fonctions suivantes (lots 2 à 4)

- Détection de doublons (même mission via deux cabinets), ancienneté et statut d'une offre, légitimité de l'annonce (bloc G, en observations, jamais en accusations).
- Suivi des candidatures (statuts de `career-ops`) et rappels de relance, stockés dans le navigateur (export/import en fichier).
- Préparation d'entretien (histoires STAR tirées du CV seul, questions à poser au cabinet), négociation du tarif, analyse des lacunes récurrentes dans les offres écartées.
- Reformatage selon un modèle de CV (existant) intégré aux dossiers.

### 6.3 Catalogue des sources (le groupe A est hors lot 1 ; seuls B, C et l'ajout manuel par adresse sont au lot 1) **[À vérifier : le constructeur contrôle les conditions d'utilisation de chaque source avant de l'activer]**

Les sources sont des modules séparés, tous préinstallés et activables par l'utilisateur. Classement par priorité freelance.

**Groupe A — automatiques via le relais (API ou flux publics)**
- Adzuna (pays `fr`) : clé gratuite « destinée à l'évaluation » ; un usage de production peut exiger un plan payant. [À vérifier]
- Flux JSON publics d'offres à distance : Remotive, Remote OK, Himalayas, Jobicy, Working Nomads (décrits comme gratuits et sans clé par un site tiers). Conditions et obligation d'attribution [À vérifier].
- EURES (API « Offres d'emploi » citée par France Travail) [À vérifier].
- France Travail « Offres d'emploi » : **actuellement retirée** du portail développeurs (usages automatisés massifs), accès sur demande avec contrat de licence. Module prévu mais désactivé tant que l'accès n'est pas obtenu.
- Autres agrégateurs à API déclarée (Jooble, CareerJet) : à évaluer.

**Groupe B — liens préremplis, lecture par l'utilisateur dans son navigateur**
Free-Work, APEC, Comet, Crème de la Crème, FreelanceRepublik, LeHibou, Codeur.com, Pylote, Upwork, Welcome to the Jungle, Indeed, **LinkedIn** (lien ou texte collé uniquement : ses conditions interdisent la collecte automatique ; Walid ne s'y est pas opposé, voir Q1). Malt est surtout un annuaire de profils où le client choisit : il est listé comme source de visibilité, pas comme source de missions.

**Groupe C — moteur local, option B**
Free-Work et APEC lus par le moteur lancé sur l'ordinateur de l'utilisateur.

**Ajout manuel par l'utilisateur** [Walid] : trois façons, de la plus simple à la plus avancée.
1. Un site « lien » : nom + modèle d'adresse de recherche avec `{mots}` ; ajouté au groupe B.
2. Une adresse de **flux RSS ou JSON** : lue par le navigateur de l'utilisateur si le site l'autorise (CORS), sinon refusée avec explication. Le relais public ne lit pas d'adresses arbitraires.
3. Un module pour le moteur local (utilisateurs avancés).
Les sources ajoutées sont enregistrées dans le navigateur.

## 7. Données, vie privée, exigences de production

- **Le CV, les offres, les rapports, les dossiers et le suivi restent dans le navigateur** (stockage local), avec export/import en fichier. Le relais ne voit que les mots-clés de recherche, pas le CV. Le CV part vers l'API Claude seulement quand l'utilisateur lance une étape IA, avec sa clé.
- La clé de l'utilisateur reste en mémoire, ou `localStorage` s'il coche « mémoriser » (comme aujourd'hui). Le relais ne la voit jamais.
- Les clés d'API des sources sont des secrets du relais, hors du dépôt.
- Les textes d'annonces sont des données non fiables, délimités dans les prompts (`src/ui`/`src/ai/untrusted.ts`), jamais interprétés comme des instructions.
- **Avant mise en production** (liste à valider par le constructeur et Walid) : page de politique de confidentialité et mentions légales en FR/EN conformes au RGPD (le CV est une donnée personnelle ; le projet n'en stocke aucun) ; conditions d'usage ; choix de la licence du projet ; vérification de la licence GSAP ; test réel de la clé depuis un navigateur (CORS, risque principal du README) ; contrôles manuels déjà listés au README ; limites de débit et protection du relais ; attributions exigées par les sources ; plan de coupure si une source retire son accès.

## 8. Animation : ce que « soignée » veut dire ici

Le plateau existant (secrétaire, bureaux, caméra) est conservé et étendu. Critères :

- **Elle reflète le réel.** Chaque déplacement correspond à un événement vrai (source interrogée, N annonces reçues, offre notée, lien à ouvrir). Pas de faux progrès. Le texte qui défile cite des annonces réelles.
- Un bureau par source ou groupe de sources ; si le plan devient trop dense sur téléphone, la caméra suit la secrétaire.
- Fluide sur un téléphone récent et un portable ordinaire ; seuil mesuré et noté par le constructeur.
- `prefers-reduced-motion` respecté ; utilisable au clavier ; l'état de la recherche est aussi annoncé en texte pour les lecteurs d'écran.
- Chaque écran a un état vide, d'erreur (une source qui échoue n'arrête pas les autres) et d'annulation.
- Durée minimale par étape pour garder un rythme lisible quand les résultats arrivent instantanément.

## 9. Critères de réussite

- **Lot 1.** Avec le moteur local lancé, un CV déposé et des postes confirmés produisent, **sans coller d'offre**, une liste d'offres notées lues sur Free-Work et APEC. Sans moteur, pour au moins deux sites du groupe B, une liste d'offres notées après collage de la page de résultats. Les lectures automatiques sont donc limitées à l'ordinateur de l'utilisateur ; le site public sur téléphone fonctionne par liens et collage. Le lot 1 n'est pas déclaré réussi si ces deux chemins ne sont pas démontrés.
- **Lot 2 (relais et sources du groupe A).** Au moins deux sources du groupe A renvoient des offres sans collage. Limite connue : le groupe A contient surtout des offres salariées et des offres à distance en anglais, peu de missions freelance françaises.
- Deux offres choisies produisent deux dossiers (CV adapté + lettre) sans fait inventé ; manques marqués `[À COMPLÉTER]`.
- Aucun CV ne quitte le navigateur sauf vers l'API Claude avec la clé de l'utilisateur.
- Le relais ne répond qu'aux sources de la liste blanche et limite le débit.
- Une source en échec ou retirée ne bloque pas le parcours.
- Sans relais ni moteur, retombée sur le mode actuel.
- L'animation suit des événements réels, respecte la réduction de mouvement.
- Les tests existants passent ; les nouvelles fonctions ont les leurs.

## 10. Livraison par lots **[Mon choix]**

1. **Lot 1, sans API de sources d'offres** [Walid : « juste le lot 1 pour le moment sans API »] : parcours des 6 écrans avec l'animation ; catalogue des sites par défaut du groupe B (liens préremplis) ; ajout manuel d'un site par modèle d'adresse ; collage des résultats découpés en offres par l'IA ; notation des offres ; moteur local (groupe C : Free-Work et APEC, lus sur l'ordinateur de l'utilisateur) ; dossiers CV adapté et lettre par offre choisie. **Hors lot 1 : le relais hébergé, Adzuna, les flux d'offres à distance, EURES, France Travail, l'ajout par flux RSS/JSON.** Le site reste 100 % statique, aucun compte ni clé de source à créer. (« Sans API » vise les API de sources d'offres : l'API Claude, avec la clé de l'utilisateur, reste utilisée pour l'IA.)
2. Relais hébergé + sources du groupe A + ajout par flux RSS/JSON ; doublons, ancienneté/statut, légitimité + suivi et relances.
3. Panel avant/après intégré, reformatage selon modèle dans les dossiers.
4. Préparation d'entretien, négociation, analyse des lacunes.
5. **Préparation à la production** (§7) avant toute ouverture au public, en parallèle des lots 3 et 4 si besoin.

Un lot est livré et vérifié avant le suivant.

## 11. Questions ouvertes pour Walid

- **Q1.** LinkedIn en « lien ou texte collé » seulement : ça te convient ? (L'assistant le suppose.)
- **Q2 (réglée).** Pas de source à API payante ni de relais au lot 1. [Walid : « sans API »]

## 11 bis. Décisions de l'assistant **[à vérifier par Walid]**

1. Site hébergé, utilisable sur téléphone ; le moteur local est une option, non hébergée.
2. Volume et coût : 50 annonces maximum par source ; la page détail n'est lue (quand une source le permet) que si la fiche passe le filtre par règles ; l'IA rédige automatiquement le rapport des 10 meilleures offres selon le score par règles, les autres à la demande ; estimation du coût avant lancement ; plafond par recherche modifiable.
3. Modèle de profil général dès le départ, prérempli avec les valeurs de Walid ; les règles de score sont des paramètres, pas du code figé.
4. Données stockées dans le navigateur ; export/import manuel ; pas de synchronisation entre appareils.
5. Lettre : coordonnées tirées de l'en-tête du CV ; 350 à 420 mots, une page ; même contrôle anti-invention ; deux champs courts facultatifs par offre (« pourquoi cette mission », « mon premier geste »), sinon `[À COMPLÉTER]` plutôt qu'invention.
6. Postes proposés : suggestion locale toujours disponible, affinée par l'IA si clé.
7. Chromium propre pour le moteur local, jamais le profil de l'utilisateur ; une source qui bloque est sautée avec une erreur visible.
8. **Collage des résultats du groupe B.** Découpage en offres par l'IA, donc avec la clé de l'utilisateur (un prompt, un chemin d'erreur, coût compté dans l'estimation). Sans clé : collage d'**une offre à la fois** analysée localement (comme le site actuel), pas de découpage d'une page de résultats.
9. **Périmètre du lot 1 et mise en ligne.** Le lot 1 est planifié en détail, les lots suivants en esquisse. La construction livre le code, les tests, et des instructions de déploiement ; le relais est testé en local contre des sources simulées. Walid crée lui-même les comptes nécessaires (hébergeur, domaine, clé Adzuna) ; l'assistant ne crée aucun compte.
10. **Ajout manuel par flux.** RSS, Atom et JSON Feed (format standard) avec correspondance fixe vers le format commun d'annonce. Un flux JSON de forme libre avec écran de correspondance des champs est repoussé à un lot ultérieur.
11. **Pages détail.** Le relais public n'utilise que les descriptions fournies par les API et flux ; seul le moteur local lit des pages détail. Quand le télétravail ou le tarif est absent du texte reçu, il est marqué « inconnu » et n'est pas pénalisé (le score le dit).
12. **Relais.** « Sans état » signifie : aucune donnée d'utilisateur conservée. Un stockage clé-valeur géré (par exemple Cloudflare KV) est autorisé pour le cache court et la limite de débit ; sinon la limite est au mieux par instance, ce qui affaiblit la protection. Choix probable : Cloudflare Workers avec KV, à confirmer par le constructeur.

## 12. Laissé au constructeur

Choix de l'hébergeur du relais (Cloudflare Workers, Netlify Functions, autre), format de normalisation des annonces, découpage du code, direction artistique des nouveaux bureaux, textes exacts, seuils de fluidité, stratégie de cache et de limite de débit, vérification des conditions de chaque source et de leurs obligations d'attribution, vérification du modèle Claude et de son coût, format d'export/import des données.

*Crédits : logique de relecture d'après `/hiring-panel` d'Alex Chen (@nocodealex), MIT ; flux d'évaluation d'après `career-ops` de Santiago Fernández de Valderrama, MIT.*
