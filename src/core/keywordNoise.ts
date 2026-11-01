/**
 * Words that must never be shown as posting keywords: job-posting boilerplate,
 * recruiting verbs and generic nouns/adjectives (FR and EN). Matched on the
 * normalized token (lowercase, no accents) and on its stem, so plural forms
 * need not be listed. "équipe"/"team" are here on purpose: they only count
 * through the teamwork soft-skill phrases of the skills lexicon.
 */
export const NOISE_FR: readonly string[] = (
  // posting boilerplate
  'rejoindre rejoindrez rejoindra rejoignez rejoins recherchons recherche recherché recherchée ' +
  'recherchez cherchons cherchez cherche recrutons recrute recrutement poste postes mission missions ' +
  'profil profils candidat candidate candidats candidature candidatures postuler postulez entreprise ' +
  'entreprises société sociétés offre offres emploi emplois équipe équipes structure groupe filiale ' +
  'client clients cdi cdd cdic interim intérim stage alternance contrat rtt mutuelle salaire salaires ' +
  'rémunération avantage avantages prime primes ticket tickets restaurant télétravail hybride remote ' +
  'locaux bureau bureaux siège pourvoir pourvu dès possible asap immédiatement disponible disponibilité ' +
  'aventure passion passionné passionnée passionnant passionnante bienveillant bienveillante ' +
  'croissance leader référence acteur acteurs secteur domaine marché ' +
  // generic verbs and verb-like forms
  'maîtrisez maîtrisons travaillez travaillons charge chargé chargée travaillerez travaillerons travailler travaille travail travaux serez aurez ' +
  'sera seront aura auront intéresse intéressé intéressée envoyez envoyer contactez rejoindrez ' +
  'participer participez participerez contribuer contribuerez assurer assurerez prendre prendrez ' +
  'accompagner accompagnerez permettre permet souhaitez souhaitons souhaité souhaitée ' +
  'proposons propose offrons offre bénéficierez bénéficier évoluer évoluerez intégrer intégrerez ' +
  'retenu retenue basé basée situé située prêt prête capable capables motivé motivée motivés ' +
  // generic nouns / adjectives / adverbs
  'expérience expériences an ans année années mois semaine semaines jour jours minimum maximum ' +
  'niveau niveaux connaissance connaissances maîtrise maîtriser compétence compétences capacité ' +
  'capacités qualité qualités savoir être savoir-faire atout atouts plus idéalement idéal idéale ' +
  'apprécié appréciée appréciés indispensable impératif souhaitable requis requise exigé exigée ' +
  'bon bonne bons bonnes très excellent excellente fort forte solide solides première premier ' +
  'nouveau nouvelle nouveaux nouvelles grand grande grands grandes petit petite principal ' +
  'principale principales différents différentes divers diverses ensemble cadre sein environnement ' +
  'contexte cas fois tout tous toute toutes autre autres même chaque quelque plusieurs selon ' +
  'notamment également ainsi afin travers bout fin début partie personne personnes gens monde ' +
  'vie votre vos aujourd hui demain avenir projet projets sujet sujets activité activités ' +
  'pratique méthode méthodes outil outils solution solutions fonctionnalité fonctionnalités ' +
  'produit service services chose choses moyen moyens objectif objectifs besoin besoins ' +
  'curieux curieuse dynamique sérieux sérieuse fiable fiables principal intéressant intéressante ' +
  'chaîne chaînes oral orale écrit écrite international internationale général générale ' +
  // generic verbs, nouns and adjectives seen in posting tails (final review I-4)
  'suivre suivez suivi suivie performance performances compte comptes campagne campagnes acquisition ' +
  'site sites piloter pilotage gérer créer concevoir construire mettre place envoyer animer ' +
  'quotidien quotidienne hebdomadaire hebdomadaires mensuel mensuelle mensuels annuel annuelle ' +
  'trimestre trimestriel semestre direction directrice directeur responsabilité lien chiffre affaires ' +
  'un deux trois quatre cinq six sept huit neuf dix douze quinze vingt ' +
  'janvier février mars avril juin juillet août septembre octobre novembre décembre ' +
  // places
  'france paris lyon marseille bordeaux lille toulouse nantes nice rennes strasbourg montpellier ' +
  'belgique bruxelles suisse genève luxembourg canada montréal europe européen européenne monde ' +
  // job-title words
  'analyste chargé chargée poste stagiaire sommes êtes'
).split(/\s+/).filter(Boolean);

export const NOISE_EN: readonly string[] = (
  // posting boilerplate
  'join joining joined looking look seeking seek seeks hiring hire role roles position positions ' +
  'candidate candidates apply applying application applications applicant applicants opportunity ' +
  'opportunities responsibilities responsibility requirements requirement benefits benefit perks ' +
  'company companies team teams employer employment job jobs vacancy salary salaries compensation ' +
  'equity insurance health remote hybrid onsite office offices location relocation visa resume cv ' +
  'mission driven fast growing growth startup scaleup leading leader world class ' +
  // generic verbs
  'will would should must work working worked help helping shape shapes grow grows make making ' +
  'build building take taking get getting set setting love loves like want ensure support ' +
  'provide providing bring bringing contribute contributing reports report ' +
  'review reviews sound sounds include including based related required preferred ' +
  // generic nouns / adjectives / adverbs
  'experience experiences year years month months day days minimum least plus ideal ideally ' +
  'strong excellent good great solid proven deep hands knowledge understanding ability abilities ' +
  'skill skills competency competencies qualification qualifications degree field fields new ' +
  'senior junior mid level levels lead someone people person everyone today every within across ' +
  'about us our you your what who how why we they etc clean reliable fully long term self starter ' +
  'flexible hours competitive learning budget environment culture values range wide variety ' +
  'various multiple different other key core main overall high quality world global international ' +
  'eu europe us usa uk head part parts thing things way ways ' +
  // generic verbs, nouns and adjectives seen in posting tails (final review I-4)
  'prepare prepares prepared preparing maintain maintains maintained maintaining model models ' +
  'own owning lead leading develop developing improve improving present presenting understand ' +
  'monthly weekly daily annual annually quarterly yearly business businesses process processes ' +
  'operations operational analysis management account accounts close end cases case view ' +
  'one two three four five six seven eight nine ten twelve fifteen twenty ' +
  'january february march april may june july august september october november december ' +
  // places
  'london manchester birmingham leeds glasgow edinburgh bristol dublin ireland england scotland ' +
  'wales britain america york paris berlin amsterdam ' +
  // job-title words
  'financial analyst analysts manager managers ' +
  'organised organized accurate confident comfortable proactive motivated'
).split(/\s+/).filter(Boolean);
