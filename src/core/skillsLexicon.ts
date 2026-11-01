/**
 * Curated bilingual skills lexicon used to rank posting keywords.
 *
 * Each entry lists spellings of ONE skill: the first is the display form, the
 * others are FR/EN variants. The normalized key of an entry is computed by
 * keywords.ts (lowercase, no accents, light plural stemming); every variant
 * collapses onto it. Ambiguous one- or two-letter names (R, C, Go) and common
 * words (Word, Teams, Express) are left out on purpose: they would match noise.
 */
export const SKILLS: ReadonlyArray<readonly string[]> = [
  // Programming languages
  ['Python'], ['Java'], ['JavaScript', 'JS'], ['TypeScript', 'TS'], ['C++'], ['C#'],
  ['PHP'], ['Ruby'], ['Kotlin'], ['Swift'], ['Golang'], ['Rust'], ['Scala'], ['Perl'],
  ['MATLAB'], ['SQL'], ['NoSQL'], ['PL/SQL'], ['T-SQL'], ['Bash'], ['PowerShell'],
  ['Dart'], ['Elixir'], ['Haskell'], ['COBOL'], ['VBA'], ['Objective-C'], ['Lua'],
  ['HTML'], ['CSS'], ['Sass'], ['GraphQL'], ['Solidity'], ['Assembleur', 'Assembly'],
  // Front-end / back-end frameworks
  ['React', 'React.js', 'ReactJS'], ['React Native'], ['Angular'], ['Vue.js', 'VueJS'],
  ['Svelte'], ['Next.js', 'NextJS'], ['Nuxt'], ['Node.js', 'NodeJS', 'Node'], ['Express.js'],
  ['NestJS'], ['Django'], ['Flask'], ['FastAPI'], ['Spring Boot'], ['Hibernate'],
  ['Ruby on Rails', 'Rails'], ['Laravel'], ['Symfony'], ['.NET', 'dotnet'], ['ASP.NET'],
  ['jQuery'], ['Redux'], ['Tailwind'], ['Bootstrap'], ['Flutter'], ['Electron'], ['Unity'],
  ['Unreal Engine'], ['WordPress'], ['Drupal'], ['Magento'], ['Shopify'], ['Webpack'], ['Vite'],
  ['Jest'], ['Cypress'], ['Selenium'], ['Playwright'], ['JUnit'], ['PyTest'],
  ['REST API', 'API REST', 'API RESTful', 'RESTful API'], ['Microservices', 'microservice'], ['gRPC'],
  // Cloud / DevOps / infra
  ['AWS', 'Amazon Web Services'], ['Azure', 'Microsoft Azure'], ['GCP', 'Google Cloud'],
  ['Docker'], ['Kubernetes', 'K8s'], ['Terraform'], ['Ansible'], ['Puppet'],
  ['Jenkins'], ['GitLab CI'], ['GitHub Actions'], ['CI/CD', 'CI CD', 'intégration continue', 'continuous integration'],
  ['Git'], ['GitHub'], ['GitLab'], ['Bitbucket'], ['Linux'], ['Unix'], ['Windows Server'],
  ['Nginx'], ['Apache'], ['Helm'], ['Prometheus'], ['Grafana'], ['Datadog'], ['ELK'],
  ['OpenShift'], ['VMware'], ['serverless'], ['DevOps'], ['SRE'], ['cloud computing', 'cloud'],
  ['cybersécurité', 'cybersecurity'], ['sécurité informatique', 'information security'],
  ['réseaux', 'networking', 'réseau informatique'], ['TCP/IP'], ['Active Directory'], ['ITIL'], ['infrastructure as code'],
  // Data / AI
  ['PostgreSQL', 'Postgres'], ['MySQL'], ['MariaDB'], ['Oracle'], ['SQL Server'], ['MongoDB'],
  ['Redis'], ['Elasticsearch'], ['Cassandra'], ['DynamoDB'], ['Snowflake'], ['BigQuery'],
  ['Redshift'], ['Databricks'], ['Apache Spark', 'Spark', 'PySpark'], ['Hadoop'], ['Kafka', 'Apache Kafka'],
  ['Airflow', 'Apache Airflow'], ['dbt'], ['ETL'], ['ELT'], ['data warehousing', 'data warehouse', 'entrepôt de données'],
  ['data engineering', 'ingénierie des données'], ['data modeling', 'data modelling', 'modélisation des données'],
  ['data science'], ['data analysis', 'analyse de données'], ['data visualization', 'data visualisation', 'datavisualisation', 'dataviz'],
  ['big data'], ['machine learning', 'apprentissage automatique'], ['deep learning'],
  ['artificial intelligence', 'intelligence artificielle', 'IA', 'AI'], ['NLP', 'traitement du langage naturel'],
  ['computer vision', 'vision par ordinateur'], ['LLM'], ['MLOps'], ['TensorFlow'], ['PyTorch'],
  ['scikit-learn'], ['pandas'], ['NumPy'], ['Jupyter'], ['statistics', 'statistiques'],
  ['dashboards', 'tableaux de bord', 'tableau de bord', 'dashboard'], ['Tableau'], ['Power BI', 'PowerBI', 'Power-BI'], ['Looker'], ['Qlik'], ['Excel', 'Microsoft Excel'], ['Google Sheets'],
  ['SAS'], ['SPSS'], ['business intelligence', 'BI'], ['A/B testing'],
  // Design / product
  ['Figma'], ['Sketch'], ['Adobe XD'], ['Photoshop'], ['Illustrator'], ['InDesign'],
  ['After Effects'], ['Premiere Pro'], ['Canva'], ['Blender'], ['AutoCAD'], ['SolidWorks'],
  ['CATIA'], ['Revit'], ['UX design', 'UX', 'expérience utilisateur', 'user experience'],
  ['UI design', 'UI', 'interface utilisateur'], ['design system'], ['prototypage', 'prototyping'],
  ['wireframes', 'wireframing'], ['recherche utilisateur', 'user research'], ['accessibilité', 'accessibility'],
  ['product management', 'gestion de produit'], ['product owner'], ['product manager', 'chef de produit'],
  ['roadmap'], ['designer'],
  // Project management / methods
  ['project management', 'gestion de projet', 'conduite de projet'], ['project manager', 'chef de projet'],
  ['Agile', 'agilité'], ['Scrum'], ['Kanban'], ['lean management', 'Lean Six Sigma'], ['Six Sigma'], ['PRINCE2'],
  ['PMP'], ['PMI'], ['Jira'], ['Confluence'], ['Trello'], ['Asana'], ['MS Project'],
  ['scrum master'], ['gestion des risques', 'risk management'], ['gestion du changement', 'change management'],
  ['planification', 'planning'], ['budgétisation', 'budgeting'], ['reporting'],
  ['amélioration continue', 'continuous improvement'], ['assurance qualité', 'quality assurance', 'QA'],
  ['testing', 'tests'], ['unit testing', 'tests unitaires'], ['end-to-end testing', 'tests end-to-end', 'tests e2e'],
  ['code review', 'revue de code'], ['TDD'], ['DDD'], ['clean code'], ['architecture logicielle', 'software architecture'],
  ['web development', 'développement web'], ['full stack', 'fullstack'], ['front-end', 'frontend'],
  ['back-end', 'backend'], ['mobile development', 'développement mobile'], ['embedded systems', 'systèmes embarqués', 'embedded'],
  ['ERP'], ['SAP'], ['Salesforce'], ['CRM'], ['ServiceNow'], ['Odoo'],
  // Marketing / sales / communication
  ['SEO', 'référencement naturel'], ['référencement payant', 'paid search'], ['SEM'], ['Google Analytics'],
  ['Google Ads'], ['marketing digital', 'digital marketing', 'webmarketing'], ['content marketing', 'marketing de contenu'],
  ['emailing', 'email marketing'], ['growth hacking'], ['social media', 'réseaux sociaux'],
  ['community management', 'community manager'], ['copywriting'], ['HubSpot'], ['Mailchimp'],
  ['marketing'], ['brand management', 'gestion de marque'], ['relations presse', 'public relations'],
  ['business development', 'développement commercial'], ['prospection', 'prospecting'],
  ['négociation', 'negotiation'], ['key account management', 'grands comptes'], ['B2B'], ['B2C'],
  ['e-commerce', 'ecommerce'], ['customer success'], ['relation client', 'customer relationship'],
  ['service client', 'customer service'], ['études de marché', 'market research'],
  // Finance / accounting / legal / HR
  ['comptabilité', 'accounting'], ['contrôle de gestion', 'management control', 'controlling'],
  ['audit'], ['fiscalité', 'taxation'], ['trésorerie', 'treasury'], ['consolidation'],
  ['IFRS'], ['US GAAP', 'GAAP'], ['FP&A', 'financial planning and analysis'], ['NetSuite'], ['CIMA'], ['analyse financière', 'financial analysis'], ['modélisation financière', 'financial modeling'],
  ['finance'], ['fintech'], ['paie', 'payroll'], ['recrutement', 'recruiting', 'recruitment'],
  ['ressources humaines', 'human resources', 'RH', 'HR'], ['droit du travail', 'labor law'],
  ['droit des affaires', 'business law'], ['conformité', 'compliance'], ['RGPD', 'GDPR'],
  ['KYC'], ['AML', 'LCB-FT'], ['gestion de portefeuille', 'portfolio management'], ['Bloomberg'],
  // Healthcare / industry / logistics
  ['soins infirmiers', 'nursing'], ['pharmacovigilance'], ['affaires réglementaires', 'regulatory affairs'],
  ['essais cliniques', 'clinical trials'], ['BPF', 'GMP'], ['HACCP'], ['ISO 9001'], ['ISO 27001'],
  ['contrôle qualité', 'quality control'], ['HSE', 'QHSE'], ['maintenance industrielle', 'industrial maintenance'],
  ['automatisme', 'automation'], ['PLC', 'automates programmables'], ['électronique', 'electronics'],
  ['électrotechnique', 'electrical engineering'], ['mécanique', 'mechanical engineering'],
  ['supply chain', 'chaîne logistique'], ['logistique', 'logistics'], ['achats', 'procurement', 'purchasing'],
  ['gestion des stocks', 'inventory management'], ['lean manufacturing'], ['BIM'],
  // Degrees / certifications
  ['Bac+5'], ['Bac+3'], ['Bac+2'], ['Master', 'MSc', "master's degree", 'M2'], ['Licence', "Bachelor's degree", 'Bachelor'],
  ['MBA'], ['doctorat', 'PhD'], ['BTS'], ['DUT'], ["diplôme d'ingénieur", 'engineering degree'],
  ['informatique', 'computer science'], ['AWS Certified'], ['CISSP'], ['CFA'], ['ACCA'], ['DSCG'], ['DCG'],
  ['TOEIC'], ['TOEFL'], ['permis B', "driver's license", 'driving license'],
  // Languages
  ['fluent English', 'anglais courant', 'English fluent', 'anglais professionnel', 'business English'],
  ['English', 'anglais'], ['French', 'français'], ['Spanish', 'espagnol'], ['German', 'allemand'],
  ['Italian', 'italien'], ['Portuguese', 'portugais'], ['Arabic', 'arabe'], ['Chinese', 'chinois', 'Mandarin'],
  ['Japanese', 'japonais'], ['Dutch', 'néerlandais'], ['bilingue', 'bilingual'],
  // Soft skills
  ['teamwork', "travail d'équipe", 'travail en équipe', "esprit d'équipe", 'team player', 'team spirit'],
  ['communication'], ['leadership'], ['autonomie', 'autonomy', 'autonomous', 'autonome'],
  ['rigueur', 'rigor', 'rigour', 'rigoureux', 'rigoureuse'], ['problem solving', 'résolution de problèmes'],
  ['esprit critique', 'critical thinking'], ['esprit d’analyse', "esprit d'analyse", 'analytical skills', 'capacité d’analyse', "capacité d'analyse"],
  ['créativité', 'creativity'], ['curiosité', 'curiosity'], ['adaptabilité', 'adaptability'],
  ["sens de l'organisation", 'sens de l’organisation', 'organizational skills'], ['gestion du temps', 'time management'],
  ['sens du service', 'customer focus'], ['sens des responsabilités', 'accountability'],
  ['prise de parole', 'public speaking'], ['pédagogie', 'mentoring', 'mentorat'], ['management d’équipe', "management d'équipe", 'team management', 'people management'],
  ['empathie', 'empathy'], ['écoute', 'active listening'], ['proactivité', 'proactive', 'proactif'],
  ['ownership'], ['gestion du stress', 'stress management'], ['esprit de synthèse', 'synthesis'],
  ['force de proposition'], ['relationnel', 'interpersonal skills'],
  // Skills spelled as gerunds (exempt from the -ing verb penalty by being here)
  ['monitoring', 'supervision'], ['programming', 'programmation'], ['debugging', 'débogage', 'debug'],
  ['forecasting', 'prévisions', 'prévision des ventes'], ['scripting'], ['benchmarking', 'benchmark'],
  ['profiling'], ['modélisation', 'modeling', 'modelling'], ['scheduling', 'ordonnancement'],
  ['streaming', 'data streaming'], ['onboarding'],
];

/**
 * Forms that are skills only when written in exactly this case: lowercase they are
 * common words or verb forms ("j'ai", "ai-je", "sas", "sap").
 */
export const EXACT_CASE_FORMS: ReadonlySet<string> = new Set([
  'AI', 'IA', 'UI', 'UX', 'BI', 'QA', 'HR', 'RH', 'JS', 'TS', 'SAS', 'SAP',
]);

/**
 * Forms that double as common words (FR or EN): skills only when capitalised
 * mid-sentence or in a list / after ':' ("Microsoft Excel", "- Tableau"), not in
 * "excel dans son travail", "un tableau", "spark joy", "master the art".
 */
export const CAPITALISED_FORMS: ReadonlySet<string> = new Set([
  'Excel', 'Tableau', 'Spark', 'Oracle', 'Swift', 'Rust', 'Ruby', 'Dart', 'Unity', 'Sketch', 'Electron',
  'Flask', 'Apache', 'Node', 'Rails', 'Puppet', 'Helm', 'Jest', 'Vite', 'Bash', 'Master', 'Licence',
  'Bachelor', 'Looker', 'Lua', 'Perl', 'Elixir',
]);
