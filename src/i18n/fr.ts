// Dictionnaire FR. Les clés doivent rester identiques à en.ts (test de parité).
export const fr: Record<string, string> = {
  // --- App ---
  'app.title': 'Panel CV',
  'app.tagline':
    'Un panel de modèles de langage relit votre CV face à une offre. Ce sont des avis de modèles de langage, pas une garantie.',

  // --- Score ---
  'score.partial': 'Score partiel',
  'score.partialOf': 'Score partiel : {n} sur {total}',

  // --- Contrôles ATS locaux ---
  'ats.contact_missing':
    'Aucun e-mail ni numéro de téléphone lisible dans le texte extrait. Placez-les en texte simple en haut du document, pas dans un en-tête, une image ou un pictogramme.',
  'ats.dates_unclear':
    "Aucune date reconnue. Écrivez vos périodes sous la forme « 2021 - 2023 » ou « janvier 2021 - mars 2023 » pour que l'outil puisse reconstituer votre parcours.",
  'ats.section_name_unusual':
    'Intitulé de section inhabituel. Utilisez des titres standards comme « Expérience », « Formation » ou « Compétences » : un outil qui ne reconnaît pas le titre peut ignorer la section.',
  'ats.layout_columns_suspected':
    'Le texte extrait alterne des lignes très courtes et très longues, signe possible de colonnes ou de tableaux lus dans le désordre. Préférez une mise en page à une seule colonne.',
  'ats.length_long':
    "Le document dépasse 2 pages. Au-delà, l'essentiel risque d'être lu trop vite ou tronqué : resserrez-le à 1 ou 2 pages.",
  'ats.length_short':
    "Moins de 150 mots extraits : le contenu est peut-être trop mince, ou une partie du texte n'a pas été lue (image, zone de texte). Développez vos missions et résultats.",

  // --- Relecteurs IA (noms affichés dans « signalé par ») ---
  'persona.recruiter': 'Recruteur pressé (30 secondes)',
  'persona.screen': 'Lecture automatisée (10 premières secondes)',
  'persona.manager': 'Responsable du recrutement',
  'persona.ceo': 'PDG',
  'persona.colleague': 'Collègue',
  'persona.rival': 'Autre candidat',

  // --- Pipeline (lignes de progression réelles) ---
  'pipeline.missingKeyword': 'mot-clé manquant : {label}',
  'pipeline.atsQuoted': '{message} (« {line} »)',

  // --- Rédacteur ---
  'writer.placeholder': 'À COMPLÉTER : valeur à confirmer',
};
