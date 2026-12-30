# Contexte projet — Logiciel boutique Brigade Mobile

Fichier lu automatiquement par Claude Code. Répondre au client en français, simplement.

## Le client
- **Brigade Mobile**, boutique de réparation et de vente de téléphones, entité légale **BGM FRANCE**,
  65 route de Blagnac, 31200 Toulouse, 07 56 91 65 93. Coordonnées légales : `src/lib/company.js`.
- En ligne : https://brigade-mobile-boutique.vercel.app (équipe Vercel `team-mcd`), dépôt Team-MW/BrigadeMobileBoutique.

## Base de données : base unique (déc. 2026, en TEST)
- Le logiciel utilise désormais la base Supabase de la caisse (projet `temrtrqgxtoyyqgiakaf`, dossier voisin
  `../caisse-brigade-mobile`). Elle sert de base de **test** tant que le client n'a pas validé : la version en ligne
  du logiciel reste branchée sur l'ancienne base, à ne pas toucher.
- Migrations SQL et scripts d'import : dans le dépôt de la caisse (`supabase/migrations/`, `migration-boutique/`,
  voir son README pour la mise en production). Contexte complet : `../caisse-brigade-mobile/CLAUDE.md`.
- Connexion du personnel par code à 4 chiffres (`api/pin-login.js`) : rôle `caisse` ou `admin` dans
  `app_metadata.role`, session gardée en `sessionStorage`. Ne jamais écrire les codes dans le dépôt.
- L'API Supabase renvoie au plus 1000 lignes : lire les grosses tables avec `fetchAll` (`src/lib/supabase.js`).

## Stack
- Vite 8, React 19, Tailwind 4, react-router, supabase-js, recharts, jspdf, lucide-react ; `"type": "module"`.
- Fonctions Vercel dans `api/` ; en local, `vite.config.js` les sert (middleware `vercelApiDev`, `res.write` possible).
- Thème sombre. Les couleurs du thème (`bg-primary`, `text-muted-foreground`…) sont des classes écrites à la main
  dans `src/index.css` : les variantes d'opacité (`bg-primary/20`) n'existent pas, utiliser
  `bg-[hsl(var(--primary)/0.2)]`. La page Prestations a son thème clair (`.prestations-theme`).
- Lint : `npx eslint <fichiers>` (règles `react-hooks/set-state-in-effect`, `react-hooks/purity` → `useState(todayIso)`,
  `react-refresh/only-export-components` → les fonctions utilitaires vont dans `src/lib/`).

## Fonctionnalités clés
- **Tableau de bord** (`src/pages/Dashboard.jsx`, calculs dans `src/lib/salesStats.js`) : périodes calendaires
  comparées à la période précédente de même longueur, CA par mois avec l'année précédente, activités, prestations,
  modèles, jours, équipe, paiements, origine des clients. Pas de pourcentage quand l'historique ne couvre pas
  la période de comparaison ; marge affichée seulement si le coût des pièces est saisi sur 80 % des ventes.
- **Prestations** (`src/pages/Prestations.jsx`, `src/components/prestations/`) : grille de prix partagée avec la caisse.
- **Factures, avoirs, devis** (`src/pages/Factures.jsx`, `src/pages/Devis.jsx`, `src/components/documents/`,
  `src/lib/documents.js`, PDF dans `src/lib/documentPdf.js`) : F-AAAA-NNNN à l'émission, avoir AV- (admin),
  devis D- valable 30 jours avec signature, puis « Facturer ». Lien direct `?open=<id>` sur les deux pages.
- **Attestations** (`src/pages/Attestations.jsx`, `src/lib/attestationPdf.js`) : non-réparabilité (ANR-) et
  réparabilité (AR-, avec tableau des réparations et coût total, pour les assurances).
- **Suivi des ventes = tickets** (`src/pages/Ventes.jsx`) : onglets Réparations / Ventes / Tout et En cours / Terminés / Tous
  (mémorisés dans le navigateur), recherche (nom, téléphone, n° de fiche `BM-…`, IMEI, modèle), colonnes Encaissement
  (« À encaisser » = prix − acompte − bonus QualiRépar) et Photo IMEI. `updateSale` (`src/context/ShopContext.jsx`)
  n'envoie que les colonnes de la liste `SALE_WRITABLE`.
- **Magic IMEI** (`src/components/MagicImei.jsx`, `src/lib/imei.js`) : contrôle Luhn (avec 14 chiffres, la clé est ajoutée),
  modèle retrouvé par le code TAC (8 premiers chiffres) dans la table `imei_tacs` (277 240 codes de la base libre importée,
  « (base TAC) » à l'écran, plus les codes appris par la boutique) ; sinon proposé d'après les fiches déjà
  saisies, sinon choisi une fois dans le catalogue puis mémorisé. Un IMEI déjà venu propose de reprendre le client.
  Aucun service payant n'est appelé.
- **QualiRépar** (`src/pages/QualiRepar.jsx`, `src/lib/qualirepar.js`) : case sur la fiche de réparation (catégorie, barème du
  02/04/2026 dans `settings.qualirepar`, contrôle d'éligibilité) ; le bonus est déduit de ce que paie le client ; suivi des
  dossiers (à déclarer, déclaré, remboursé, refusé), n° de dossier, export CSV. Photo de l'IMEI dans le bucket privé
  `imei-photos` (`<id de la vente>/<horodatage>.jpg`, lue par URL signée). Factures et devis : champ `qualirepar_bonus`,
  la TVA reste calculée sur le prix total, le PDF ajoute le bonus et la part du client. Pas de logo officiel (icône Recycle).
- **Étiquettes de vente** (`src/pages/Etiquettes.jsx`, PDF dans `src/lib/phoneLabel.js`) : téléphones en vitrine,
  avec logo, marque et modèle, capacité et couleur, grade (Neuf, A+, A, B, C), batterie, garantie, points forts et prix
  en gros caractères. Formats : étiquette 62 × 100 mm et ticket 80 mm en noir et blanc (logo
  `public/logo-etiquette.png`, refait depuis `logo.png` par `node scripts/logo-etiquette.mjs`), carte A6 en couleur.
  La mise en page se resserre pour tout faire tenir et l'écran signale un point fort qui n'a pas de place.
  Remplissage par l'IMEI (code TAC) ou depuis une fiche « Rachat » ; format choisi et 12 dernières étiquettes gardés
  dans le navigateur (`localStorage`), rien n'est écrit en base.
- **Assistant IA** (`api/assistant.js`, `src/components/assistant/`, `src/lib/assistant.js`) :
  - Claude `claude-opus-5-5` par l'API Messages, boucle d'outils écrite à la main, réponse en NDJSON ;
    `effort: medium`, cache des consignes, repli automatique côté serveur (`fallbacks: 'default'`) en cas de refus ;
  - outils en lecture seule exécutés avec le jeton Supabase du vendeur (RLS appliquées) : prix de la grille,
    statistiques de ventes, historique client, factures et devis en cours, stock ; `preparer_devis` ne fait
    qu'afficher une proposition, le devis n'est créé qu'au clic du vendeur ;
  - clé `ANTHROPIC_API_KEY` côté serveur seulement (Vercel, ou `.env.testdb.local` en local) ; sans clé, le panneau
    affiche « Clé à configurer » ;
  - ouvrir le panneau depuis une page : `openAssistant('question')` (`src/lib/assistant.js`).

## Développement local
- Base de test : `npm run dev -- --mode testdb` lit `.env.testdb.local` (jamais dans git). Configuration de preview
  `brigade-logiciel-test` (port 5190) dans `../.claude/launch.json`.
- Variables : voir `.env.example` (noms seulement). Fichiers `.env*` jamais dans git, jamais affichés dans la conversation.

## Déploiement
- Ne rien déployer ni pousser sans l'accord du client. À la mise en production : variables Vercel de la nouvelle base,
  plus `ANTHROPIC_API_KEY` (sensible), puis déploiement.
