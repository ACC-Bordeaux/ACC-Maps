# AGENTS.md

Guide pour les agents (et humains) qui travaillent sur ACC Maps : l'appli de parcours vélo de l'ACC Bordeaux. Les décisions ci-dessous ont été prises avec le mainteneur : ne pas les remettre en cause sans le demander. Le README couvre l'installation et le déploiement ; ce fichier garde ce qui n'est pas évident.

## Commandes

```sh
npm ci
npm run dev        # API :3000 + front :5173 (proxy /api)
npm run lint && npm run typecheck && npm test && npm run build   # à passer avant toute PR
npm run format     # Prettier
docker compose -f docker-compose.dev.yml up --build   # app complète sur :3000, données dans ./data-dev
```

Node 26 (LTS, `.nvmrc`). Vérifier `node -v` : un autre Node par défaut dans le shell fait échouer `better-sqlite3`.

## Structure

```
apps/api         API Fastify + SQLite (better-sqlite3), migrations SQL, config validée par Zod
apps/web         SPA SvelteKit 3 (adapter-static), servie par l'API en production
packages/shared  Types et constantes partagés API/front (le contrat entre les deux)
deploy/          docker-compose de déploiement (DEV sur chaussette)
```

En production, un seul conteneur : l'API sert aussi le build du front (`WEB_DIST`) avec repli SPA.

## Architecture de l'API

Architecture en couches, volontairement simple. Un dossier par module métier, par exemple `apps/api/src/parcours/` :

```
domain/           logique métier pure (analyse GPX), erreurs métier
application/      cas d'usage (ParcoursService) et ports (interfaces : dépôt, stockage)
infrastructure/   implémentations des ports : SQLite, disque
http/             routes Fastify : lecture de la requête, validation Zod, traduction des erreurs en codes HTTP
```

- Les dépendances pointent vers l'intérieur : `http` et `infrastructure` → `application` → `domain`. Des règles ESLint (`no-restricted-imports`) l'imposent : `domain` et `application` n'importent ni Fastify, ni SQLite, ni `node:fs`, ni les couches extérieures.
- `app.ts` est la racine de composition : le seul endroit qui instancie les implémentations concrètes.
- Les erreurs métier (`GpxError`, `DuplicateParcoursError`, `ParcoursNotFoundError`) sont levées par le domaine et l'application ; seule la couche `http` les traduit (422, 409, 404).
- Pas de classe par cas d'usage ni d'entités : un service par module, et les types de `@accmaps/shared` servent de modèle. Ajouter de la structure seulement quand un besoin réel apparaît.
- Tester les cas d'usage avec des doublures en mémoire (`test/parcours-service.test.ts`) ; garder quelques tests d'intégration via `app.inject` (`test/parcours.test.ts`).
- Nouveau module = même découpage, nouvelle migration `apps/api/migrations/NNNN_*.sql`. Ne jamais modifier une migration déjà appliquée.

## Authentification (Better Auth)

- **Tout `/admin` (front) et `/api/admin/*` (API) exige une session.** Seuls `/api/health`, `/api/auth/*`, `/login` et l'accueil sont publics.
- Better Auth, e-mail + mot de passe (≥ 12 caractères), session en cookie (7 jours). Tables `user`, `session`, `account`, `verification` créées par `migrations/0003_auth.sql` (schéma généré avec `getMigrations()`, gardé sous notre système de migrations).
- **Pas d'inscription publique** (`disableSignUp`). Les comptes sont créés à la main : `npm run user:create -w @accmaps/api -- <email> <nom>` (mot de passe via `USER_PASSWORD`, sinon généré et affiché une fois). Dans Docker : `docker exec -e USER_PASSWORD=... <conteneur> node apps/api/dist/cli/create-user.js <email> <nom>`.
- Côté API (`apps/api/src/auth/`) : `auth.ts` (configuration), `http.ts` (routes `/api/auth/*` et **garde de session**). Le garde est un hook `onRequest` du module `parcours` : 401 sans session, avant même de lire un upload ; 403 si une écriture vient d'une origine inconnue (en plus du `SameSite=Lax`). **Tout nouveau module d'admin doit enregistrer ce garde.** Il est injecté depuis `app.ts`, le domaine et l'application ne connaissent pas l'authentification.
- Côté front : `lib/auth-client.ts` (client Svelte), `routes/admin/+layout.ts` redirige vers `/login?redirect=…` sans session (le chemin de retour est limité à `/admin…`), `lib/api.ts` renvoie vers la connexion sur un 401 (session expirée).
- **Configuration** : `BETTER_AUTH_SECRET` (≥ 32 caractères) et `BETTER_AUTH_URL` sont **obligatoires en production** (l'API refuse de démarrer sans). Hors production, des valeurs de repli sont utilisées. `TRUSTED_ORIGINS` (défaut `http://localhost:5173`, le front Vite). Chaque environnement a son propre secret, jamais dans le dépôt.
- **Compte de développement local** : `DEV_USER_EMAIL` / `DEV_USER_PASSWORD` (valeurs par défaut **actives dans `.env.example`** : `dev@accmaps.test` / `dev-accmaps-2026`, mot de passe public volontairement). `auth/bootstrap.ts` (`ensureDevUser`, appelé par `server.ts`) crée ce compte `mappeur` au démarrage s'il n'existe pas. **Garde-fou dans `config.ts`** : si ces variables sont définies alors que `BETTER_AUTH_URL` n'est pas `localhost` / `127.0.0.1`, l'API refuse de démarrer. Ne jamais les mettre dans le `.env` de chaussette ni de la prod (`deploy/.env.example` le rappelle).
- **Super admin des environnements déployés** : `SUPERADMIN_EMAIL` et `SUPERADMIN_PASSWORD` (≥ 12 caractères, toujours ensemble), à mettre dans le `.env` de l'hôte (chaussette, prod) : `ensureSuperAdmin` crée un compte `superadmin` s'il n'existe pas. `SUPERADMIN_NAME` est optionnel. **Ne pas s'en servir en local avec le Docker de dev** : le compte irait dans la base partagée versionnée `data-dev/`. Pas de secrets GitHub pour ça (GitHub ne permet pas de relire un secret, le déploiement est pull-based). Chaque environnement a ses propres identifiants.
- **Idempotence** : un compte existant avec le même e-mail n'est jamais modifié (ni mot de passe, ni rôle) : changer le mot de passe dans le `.env` n'a aucun effet ; supprimer la ligne `user` (et son `account`) pour le recréer. Le rôle est la colonne `user.role` (`mappeur` par défaut, migration 0004) ; aucune route ne distingue encore les rôles.
- Tests : `test/helpers.ts` crée une app avec un compte et une session ; `test/auth.test.ts` couvre 401, cookie forgé, origine inconnue, inscription fermée, déconnexion ; `test/bootstrap.test.ts` couvre le super admin, le compte de dev et le garde-fou localhost.
- Prévu plus tard : connexion Slack (secrets `SLACK_CLIENT_ID` / `SLACK_CLIENT_SECRET` dans le `.env` de l'hôte).

## Parcours et fichiers GPX

- Le GPX est stocké **tel quel sur disque** dans `GPX_DIR` (`/data/gpx` en Docker, même volume que la base), sous un nom généré `<uuid>.gpx`. Le nom d'origine n'entre jamais dans un chemin (il reste en base, pour l'affichage).
- La base ne contient pas le fichier : métadonnées saisies, valeurs calculées, tracé simplifié (≤ 400 points), miniature (≤ 60 points), profil altimétrique (200 points). La liste et l'aperçu ne relisent donc jamais le GPX.
- Doublons : refus par SHA-256 du fichier (409). La détection des quasi-doublons n'est pas faite.
- Base et fichiers se sauvegardent ensemble : tout `/data`.
- En local, `npm run dev` écrit dans `apps/api/data/` (non versionné) ; le Docker de dev utilise `data-dev/` (versionné, voir ci-dessous).
- Changer l'algorithme de calcul (relief, simplification) ne met pas la base à jour : il faudra un script qui relit les GPX.
- Flux d'ajout : `POST /api/admin/parcours/analyse` (lit le GPX, ne stocke rien) → formulaire → `POST /api/admin/parcours` (multipart : champ `meta` JSON **avant** le champ `file`, puis le fichier).

### Règles de calcul (hypothèses déduites des maquettes, à valider avec le club)

- D+ : hystérésis de 3 m (le bruit GPS/baro en dessous est ignoré). Sans altitude (moins de 90 % de points), D+ et relief restent `null`.
- Relief : D+/km < 7 = plat, < 18 = vallonné, sinon montagneux.
- Créneaux suggérés : < 50 km mer. courte, < 70 mer. longue, < 90 WE courte, ≤ 130 WE longue, au-delà hors catégorie. Le mappeur peut cocher autre chose.
- Boucle : départ et arrivée à moins de 300 m. Sens de l'aller : cap vers le point à ~10 % du parcours (3 km max), rose des vents à 8 directions.
- Pratique : devinée depuis le nom de fichier (`..._route_...`, `gravel`, `vtt`), sinon **Route** par défaut.

## Front (SvelteKit 3, Svelte 5)

- Svelte 5 avec runes (`$state`, `$derived`, `$effect`, `$props`).
- SvelteKit 3 : pas de `svelte.config.js` (options dans le plugin `sveltekit({...})` de Vite) et **pas d'alias `$lib`** : imports relatifs. Les liens et `goto` passent par `resolve()` de `$app/paths` (règle ESLint `svelte/no-navigation-without-resolve`).
- Routes admin : `/admin/parcours` (liste) et `/admin/parcours/nouveau` (ajout). Pas d'authentification pour l'instant : à protéger avant toute exposition publique.
- Carte : Leaflet avec les tuiles OpenStreetMap (attribution affichée, conforme à la politique d'usage pour un faible volume). Prévoir un fournisseur de tuiles dédié si l'usage grossit.
- Survol du profil altimétrique : le point sur la carte est placé par proportion de la distance sur le tracé simplifié, sans coordonnées dans le profil.
- Accessibilité : vrais `<button>`, `<a>`, `<label>`, `aria-label` sur les graphiques, focus visible, cibles ≥ 44 px.

## Design

Charte ACC Bordeaux 2026 (maquettes : https://claude.ai/artifact/PE7K9GXHfRDtQ5MoYTqfQf, écrans « Backoffice mappeurs »).

- Couleurs : bleu profond `#04073C`, bleu clair `#70B1DB`, blanc, voile `#EBF4FA`. Variables CSS dans `apps/web/src/app.css`. **Pas de troisième couleur ni de rouge** : les états se distinguent par le plein, le contour et le pointillé (erreur ou incomplet = contour pointillé bleu profond).
- Police : Arimo uniquement (`@fontsource/arimo`, auto-hébergée). Titres en capitales gras, textes en bas de casse alignés à gauche.
- Composants arrondis (boutons et champs 20 px de rayon, cartes 16 px).
- Le logo officiel n'est pas intégré (texte « ACC BORDEAUX » en attendant).

## Base de dev versionnée (`data-dev/`)

`data-dev/` contient la base SQLite (`accmaps.db`) et les GPX (`gpx/`) de développement. Il est **versionné** pour que toute l'équipe (Arnaud et Maxime) travaille sur les mêmes parcours. Il est monté sur `/data` par `docker-compose.dev.yml` uniquement, jamais par `deploy/docker-compose.yml` (DEV chaussette et PROD ont leurs propres volumes).

- **Données de test seulement** : jamais de données réelles d'adhérents ni de secret.
- **Compte de dev** : `dev@accmaps.test` / `dev-accmaps-2026` (voir `.env.example`), seul compte attendu dans cette base. **Ne pas y créer de compte personnel ni de super admin** (ex. via `SUPERADMIN_*`) : l'e-mail et l'empreinte du mot de passe seraient commités dans un dépôt public. Les sessions sont signées avec le secret de repli du `docker-compose.dev.yml` : ne pas le changer sans prévenir (il suffit de se reconnecter). Une connexion écrit une ligne dans `session` : la supprimer avant de commiter.
- `accmaps.db-wal` et `accmaps.db-shm` sont ignorés par Git. Avant de commiter la base, arrêter l'appli (`docker compose -f docker-compose.dev.yml down`) pour que SQLite fusionne le WAL, ou lancer `sqlite3 data-dev/accmaps.db "PRAGMA wal_checkpoint(TRUNCATE);"`. Sinon des écritures récentes manquent dans le fichier commité.
- `accmaps.db` est binaire (`.gitattributes`) : **Git ne sait pas fusionner deux versions**. Ne commiter la base que si l'on a vraiment changé les données, et prévenir l'autre avant. En cas de conflit sur `accmaps.db` ou `gpx/`, garder une des deux versions (`git checkout --theirs|--ours data-dev/`) puis ré-ajouter à la main ce qui manque ; ne pas tenter de résoudre dans le fichier.
- Un GPX ajouté dans l'appli crée une ligne en base **et** un fichier dans `gpx/` : les commiter ensemble.
- Les migrations s'appliquent au démarrage de l'API : après un `git pull` qui apporte une migration, relancer l'appli met la base de dev à jour (et la modifie, donc à recommiter).
- Repartir de zéro : arrêter l'appli, `git checkout -- data-dev` (retour à la version commitée), ou supprimer le dossier pour une base vide.

## Tests, qualité

- Vitest dans `apps/api/test`. Tout nouveau comportement API est testé ; les cas d'erreur aussi (GPX invalide, doublon, fichier trop gros, nettoyage du fichier si la base refuse).
- TypeScript est épinglé à `~6.0` (`typescript-eslint` ne gère pas encore TS 7).
- Prettier fait foi pour le format ; l'UI et les messages sont en **français**.

## Workflow Git

- Dépôt `ACC-Bordeaux/ACC-Maps`. `main` est protégée : fusion par **rebase uniquement**, historique linéaire, checks requis `check` et `secrets-scan`. Pas de force-push.
- Une branche par sujet, une PR via `gh pr create`. Messages de commit et descriptions de PR en français. Ne pas fusionner soi-même : le mainteneur fusionne.
- La fusion sur `main` déclenche la publication de l'image `:dev` et le déploiement (Watchtower) sur l'environnement DEV.

## Secrets et environnements

- Aucun secret dans le dépôt (seul `.env.example` est versionné). Les secrets d'exécution vivent dans le `.env` de l'hôte. L'API valide l'environnement au démarrage et n'affiche jamais les valeurs.
- DEV = chaussette (déploiement pull-based). PROD = futur VPS, pas encore défini : ne pas considérer la configuration DEV comme le design de la PROD (TLS, sauvegardes hors site, secrets séparés, versions épinglées).

## Hors périmètre pour l'instant

Connexion Slack, gestion des comptes depuis l'interface, édition et suppression d'un parcours, téléchargement du GPX, planification des sorties, côté adhérent, détection des quasi-doublons, PROD.
