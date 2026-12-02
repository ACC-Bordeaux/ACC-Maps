# AGENTS.md

Guide pour les agents (et humains) qui travaillent sur ACC Maps : l'appli de parcours vélo de l'ACC Bordeaux. Les décisions ci-dessous ont été prises avec le mainteneur : ne pas les remettre en cause sans le demander. Le README couvre l'installation et le déploiement ; ce fichier garde ce qui n'est pas évident.

## Commandes

```sh
npm ci
npm run dev        # API :3000 + front :5173 (proxy /api)
npm run lint && npm run typecheck && npm test && npm run build   # à passer avant toute PR
npm run format     # Prettier
docker compose -f docker-compose.dev.yml up --build   # app complète sur :3000, données dans ./data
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

## Parcours et fichiers GPX

- Le GPX est stocké **tel quel sur disque** dans `GPX_DIR` (`/data/gpx` en Docker, même volume que la base), sous un nom généré `<uuid>.gpx`. Le nom d'origine n'entre jamais dans un chemin (il reste en base, pour l'affichage).
- La base ne contient pas le fichier : métadonnées saisies, valeurs calculées, tracé simplifié (≤ 400 points), miniature (≤ 60 points), profil altimétrique (200 points). La liste et l'aperçu ne relisent donc jamais le GPX.
- Doublons : refus par SHA-256 du fichier (409). La détection des quasi-doublons n'est pas faite.
- Base et fichiers se sauvegardent ensemble : tout `/data`.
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

Authentification (connexion Slack envisagée), édition et suppression d'un parcours, téléchargement du GPX, planification des sorties, côté adhérent, détection des quasi-doublons, PROD.
