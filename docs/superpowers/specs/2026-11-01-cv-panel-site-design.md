# Site « Plateau de recrutement » — document de conception

Date : 2026-11-01 · Auteur de la demande : Walid · Statut : relu par un constructeur indépendant, en attente d'approbation de Walid

## 1. Intention et pourquoi

Beaucoup de gens ne savent pas faire un CV moderne qui passe les filtres ATS (logiciels de tri des candidatures) et retient l'attention d'un recruteur. Ils postulent sans jamais savoir pourquoi on les refuse.

Le site fait passer leur CV par une série de relecteurs IA qui cherchent à le rejeter, montre le résultat sous forme de film animé, puis livre un CV réécrit, optimisé pour l'offre visée. Le « wow » vient de la mise en scène : le candidat voit son CV voyager de bureau en bureau.

Base de contenu : le skill existant `hiring-panel` (`D:\Mes Projets\cv\hiring-panel-skill`, MIT, par Alex Chen), dont le site reprend la logique de relecture (filtre ATS, recruteur, manager, CEO, collègue, rival, rapport, réécriture). À créditer comme le demande sa licence/README.

## 2. Objectifs

1. L'utilisateur dépose un CV (PDF, Word, ou texte collé) et une offre (texte collé ou intitulé de poste), et obtient : un score sur 100, la liste des faiblesses classées, un CV réécrit.
2. Une mise en scène animée en 2D, vue de dessus, d'un plateau de recrutement (voir §4).
3. **Fonction 2 — transformation selon un modèle :** à partir d'un CV exemple, refaire le CV de l'utilisateur à sa ressemblance : apparence (disposition, couleurs, polices) **et** structure/style (ordre des sections, longueur, ton).
4. Site bilingue français / anglais (interface, rapports, CV générés).
5. Fonctionner **sans serveur** : site statique, l'utilisateur fournit sa propre clé API Claude.
6. Faire un maximum de travail **en local, sans clé** (voir §5).

## 3. Non-objectifs et anti-objectifs

- **Pas de promesse de « 100 % compatible » ni de « top 3 des CV lus ».** Aucun outil ne peut le garantir. Le site affiche un score de compatibilité avec l'offre et dit clairement que c'est un avis de modèles de langage, pas une garantie. (Décision/correction de l'assistant, à valider.)
- **Aucune invention.** Le CV réécrit ne contient que des faits issus du CV d'origine ou donnés par l'utilisateur. Un fait manquant devient `[À COMPLÉTER : …]`, jamais une expérience inventée. Un CV « parfait » rempli d'inventions serait un échec même s'il marche techniquement.
- Pas de compte, pas d'historique entre appareils, pas de paiement, pas de statistiques d'usage (pour l'instant).
- Pas de lecture automatique d'un lien d'offre (voir §6).
- Pas de vraie 3D. Pas de copie au pixel près d'un PDF modèle.
- Aucun CV ni aucune clé n'est jamais envoyé à un serveur du projet (il n'y en a pas).

## 4. La mise en scène (décidée avec Walid)

Plan d'un plateau d'un seul étage, vu de dessus, comme une maison de poupée sans toit. Maquette : `.superpowers/brainstorm/…/content/plan-appartement.html`.

- Le candidat (figurine) attend dans le bureau de la secrétaire, l'**Accueil**.
- Dès le dépôt, la **secrétaire** prend le dossier et se déplace de bureau en bureau par le couloir. À chaque bureau, un spécialiste travaille ; le dossier grossit de son résultat ; elle repart avec ce que le bureau précédent a produit.
- Ordre proposé (réglage de l'assistant, modifiable) : ① Accueil → ② Filtre ATS → ③ Recruteur (30 s) → ④ Manager + CEO → ⑤ Collègue + rival → ⑥ Rapport + score → ⑦ Rédacteur → retour à l'Accueil.
- Le bureau actif s'allume ; un texte défile en direct avec ce que le spécialiste trouve (ex. « mot-clé manquant : Python »). Ce texte vient de l'analyse réelle, pas d'un faux script.
- Fin : la secrétaire remet le dossier au candidat ; le CV amélioré s'affiche en grand avec score avant/après et export PDF.
- Les 5 relecteurs du skill sont regroupés en 3 pièces pour garder un parcours lisible. Une salle d'archives sert de décor.
- 2D, SVG/CSS, GSAP pour les déplacements. Doit rester fluide sur téléphone.

## 5. Ce qui tourne sans clé, et ce qui exige la clé (estimation, à vérifier à la construction)

**Local, sans clé :**
- Extraction du texte (PDF via pdf.js, Word via mammoth).
- Contrôles ATS : colonnes, tableaux, texte en image, noms de sections inhabituels, titres/employeurs/dates clairs, coordonnées présentes, longueur.
- Comparaison de mots-clés CV ↔ offre ; liste des manquants.
- Score partiel, étiqueté « sans IA ».
- Choix parmi des modèles de CV intégrés.

**Avec clé API Claude (appel direct depuis le navigateur) :**
- Les relecteurs IA (recruteur, manager, CEO, collègue, rival), le rapport forces/faiblesses, le score complet.
- La réécriture du CV.
- L'analyse d'un CV modèle fourni par l'utilisateur (fonction 2).

Le parcours animé fonctionne dans les deux modes ; en mode sans clé, les pièces nécessitant l'IA sont visibles mais marquées « clé requise ».

## 6. Contraintes

- **Site statique** (décision de Walid : « static pour le moment »). Hébergement gratuit possible.
- **Clé API de l'utilisateur** : saisie par l'utilisateur, gardée en mémoire seulement par défaut, enregistrée dans le navigateur seulement s'il le demande. Le site affiche que son CV part chez Anthropic avec sa propre clé.
- **Lien d'offre :** le navigateur ne peut pas lire une autre page web (CORS) et des sites comme LinkedIn bloquent. Le site demande le texte de l'offre collé, ou l'intitulé du poste. Un petit serveur pourra être ajouté plus tard sans refaire le site (garder le code séparé en couches).
- Le CV est une donnée personnelle : rien n'est stocké hors du navigateur.
- Avertir l'utilisateur quand un modèle de CV (fonction 2) très décoré nuit à la lisibilité ATS.
- Bilingue FR/EN : traduction de l'interface, et le CV généré suit la langue de l'offre ou du CV d'origine (à choisir par l'utilisateur).

## 7. Choix techniques (appels de l'assistant, non validés par Walid)

Vite + TypeScript ; animation SVG + CSS + GSAP ; `pdf.js` et `mammoth` pour la lecture ; API Anthropic Messages appelée depuis le navigateur ; export PDF par l'impression du navigateur ; hébergement statique (GitHub Pages ou Netlify) ; i18n légère maison. Modèle Claude à utiliser : à choisir à la construction selon coût/qualité (le coût par CV doit rester de l'ordre de quelques centimes).

## 8. Fonction 2 en détail

- Entrée : un CV modèle (PDF ou image) + le CV de l'utilisateur.
- Extraction de l'apparence (couleurs dominantes, polices approchées, disposition en colonnes, hiérarchie des titres) et de la structure (ordre/noms des sections, longueur, ton).
- Sortie : une version HTML/CSS reconstruite, **approchée**, éditable, puis exportable en PDF.
- Les faits restent ceux de l'utilisateur ; la règle « aucune invention » s'applique.
- Sans clé : seulement des modèles intégrés, pas d'analyse d'un modèle arbitraire.

## 9. À la discrétion du constructeur

Direction artistique précise des figurines et des pièces, texte exact des écrans, nombre exact de pièces si le plan est trop dense sur mobile, découpage du code, choix du modèle Claude, détails d'accessibilité (animations réduites, lecteur d'écran), gestion des erreurs réseau et clés invalides.

## 9 bis. Décisions de l'assistant après relecture (à vérifier par Walid)

1. **Appel navigateur → API Claude :** accepté (en-tête d'accès direct navigateur, que le SDK Anthropic permet explicitement). C'est la première chose à tester, avant tout le reste. En cas d'échec (clé invalide, pas de crédit, limite de débit, blocage réseau) : message clair, et le site retombe en mode sans clé, jamais d'écran mort. Si l'appel direct devenait impossible, on ajoute le petit serveur proxy (code déjà séparé en couches).
2. **Animation = résultats réels :** un appel par pièce IA, lancés en parallèle au dépôt. La secrétaire n'avance que quand le résultat de la pièce est prêt (elle attend à la porte, jamais de faux progrès). En mode sans clé, les contrôles locaux sont instantanés : une durée minimale par pièce garde le rythme lisible.
3. **Score /100 :** mélange pondéré de (a) contrôles ATS locaux, (b) couverture des mots-clés de l'offre, (c) verdicts des relecteurs IA. Le score sans IA n'utilise que (a) et (b), est étiqueté « partiel » et n'est pas comparé au score complet. « Après » = re-notation du CV réécrit par les mêmes contrôles (un appel de plus).
4. **Offre réduite à un intitulé :** accepté, résultat dégradé. Un bandeau le dit ; les mots-clés manquants sont alors déduits par l'IA (mode clé) ou non évalués (mode sans clé).
5. **Faits manquants :** après le rapport, un écran « questions du rédacteur » où l'utilisateur remplit les `[À COMPLÉTER]` avant la réécriture ; il peut passer. Le CV final est modifiable dans la page dans les deux fonctions.
6. **PDF scanné / sans texte :** détecté ; message clair. Avec clé, proposition d'envoyer les pages en image à Claude. Pas d'OCR local.
7. **Langue :** choix explicite par l'utilisateur de la langue du CV généré (défaut : langue de l'offre). Le matching de mots-clés et les noms de sections sont gérés pour FR et EN (accents, pluriels simples).
8. **Mobile :** le plan se déplace par caméra/défilement automatique qui suit la secrétaire.

## 10. Critères de réussite

- Un CV PDF + un texte d'offre produisent, en mode avec clé, un score, un rapport et un CV réécrit sans fait inventé.
- Le même parcours fonctionne en mode sans clé avec un score partiel clairement étiqueté.
- L'animation se déroule du dépôt à la livraison et reflète les résultats réels.
- **La fonction 2 fait partie de la première version** (décision de Walid). Critère : à partir d'un CV modèle PDF ou image, le site produit une version HTML/CSS qui en reprend visiblement la disposition en colonnes, la palette, l'ordre et le nom des sections, avec les faits de l'utilisateur uniquement, modifiable puis exportable en PDF. Ressemblance approchée, pas exacte. Coût visé : quelques centimes par transformation ; le coût réel est affiché à l'utilisateur avant l'envoi. Livraison par étapes : le parcours principal d'abord, la fonction 2 ensuite, mais la première version publiée contient les deux.
- Utilisable sur téléphone, FR et EN.
- Aucune donnée ne quitte le navigateur, hormis l'appel vers l'API Claude avec la clé de l'utilisateur.

*Crédit à conserver : basé sur la logique du skill `/hiring-panel` d'Alex Chen (@nocodealex), licence MIT.*
