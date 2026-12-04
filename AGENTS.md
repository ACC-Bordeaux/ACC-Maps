# AGENTS.md

Guide pour les agents (et humains) qui travaillent sur ACC Maps : l'appli de parcours vélo de l'ACC Bordeaux. Les décisions ci-dessous ont été prises avec le mainteneur : ne pas les remettre en cause sans le demander. Le README couvre l'installation et le déploiement ; ce fichier garde ce qui n'est pas évident.

## Langue du code et vocabulaire

**Tout le code est écrit en anglais** : identifiants (variables, fonctions, types, fichiers, dossiers), commentaires, messages de log et de CLI, noms et titres de tests, schéma de base de données (tables, colonnes, valeurs énumérées), routes et champs JSON de l'API, commentaires des fichiers de config (`.env.example`, compose, Dockerfile, workflows, migrations SQL). Pas d'identifiant ni de valeur de donnée en français.

**Ce qui reste en français** : les textes affichés à l'utilisateur (interface, libellés, et les messages `error` renvoyés par l'API que le front affiche tels quels), les formats `fr-FR`, les noms de fichiers GPX du club (convention `08112026_route_82km_813d.gpx`), ainsi que cette documentation (`README.md`, `AGENTS.md`), les messages de commit et les descriptions de PR. Les libellés français d'un identifiant vivent dans une table `*_LABELS` de `packages/shared` (ex. `SLOT_LABELS`), jamais dans la valeur stockée. L'internationalisation viendra plus tard : ne pas disperser de texte français dans la logique.

| Terme métier (français)                      | Identifiant (anglais)    | Valeurs                                                                                                                           |
| -------------------------------------------- | ------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| parcours (un fichier GPX de la bibliothèque) | `route` / table `routes` |                                                                                                                                   |
| pratique                                     | `discipline`             | `road`, `gravel`, `mtb` (affichés Route, Gravel, VTT)                                                                             |
| créneau                                      | `slot` / `slots`         | `wed_short`, `wed_long`, `sat_short`, `sat_long`, `sun_short`, `sun_long` (Mer./Sam./Dim. court ou long)                          |
| relief                                       | `relief`                 | `flat`, `hilly`, `mountainous`                                                                                                    |
| sens de l'aller                              | `outboundDirection`      | `N`, `NE`, `E`, `SE`, `S`, `SW`, `W`, `NW`                                                                                        |
| sortie (jour de roulage)                     | `group_ride`             | `wed` (mercredi), `sat` (samedi), `sun` (dimanche) ; un calendrier par pratique ; porte 0 à 2 parcours, un par créneau court/long |
| mappeur                                      | `mapper`                 | rôle `mapper` ; l'autre rôle est `superadmin`                                                                                     |

Attention au mot « route » : dans ce dépôt, une **`route`** est un parcours de la bibliothèque. Une route HTTP ou SvelteKit s'appelle un _endpoint_ (`routeEndpoints`, `http/endpoints.ts`) ou un _chemin_ (`src/routes/` de SvelteKit n'est qu'un dossier de pages). Les migrations déjà appliquées ne sont pas modifiées, hors commentaires.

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

Architecture en couches, volontairement simple. Un dossier par module métier, par exemple `apps/api/src/routes/` :

```
domain/           logique métier pure (analyse GPX), erreurs métier
application/      cas d'usage (RouteService) et ports (interfaces : dépôt, stockage)
infrastructure/   implémentations des ports : SQLite, disque
http/             routes Fastify : lecture de la requête, validation Zod, traduction des erreurs en codes HTTP
```

- Les dépendances pointent vers l'intérieur : `http` et `infrastructure` → `application` → `domain`. Des règles ESLint (`no-restricted-imports`) l'imposent : `domain` et `application` n'importent ni Fastify, ni SQLite, ni `node:fs`, ni les couches extérieures.
- `app.ts` est la racine de composition : le seul endroit qui instancie les implémentations concrètes.
- Les erreurs métier (`GpxError`, `DuplicateRouteError`, `RouteNotFoundError`) sont levées par le domaine et l'application ; seule la couche `http` les traduit (422, 409, 404).
- Pas de classe par cas d'usage ni d'entités : un service par module, et les types de `@accmaps/shared` servent de modèle. Ajouter de la structure seulement quand un besoin réel apparaît.
- Tester les cas d'usage avec des doublures en mémoire (`test/route-service.test.ts`) ; garder quelques tests d'intégration via `app.inject` (`test/routes.test.ts`).
- Nouveau module = même découpage, nouvelle migration dans `apps/api/migrations/app/NNNN_*.sql` (base de l'app) ou `migrations/auth/` (base d'authentification). Ne jamais modifier une migration déjà appliquée.

## Authentification (Better Auth)

- **Tout `/admin` (front) et `/api/admin/*` (API) exige une session.** Seuls `/api/health`, `/api/auth/*`, `/login` et l'accueil sont publics.
- Better Auth, e-mail + mot de passe (≥ 12 caractères), session en cookie (7 jours). Tables `user` (avec `role`), `session`, `account`, `verification` créées par `migrations/auth/0001_auth.sql` (schéma généré avec `getMigrations()`, gardé sous notre système de migrations). Elles vivent dans la **base AUTH**, distincte de la base de l'app (voir « Deux bases de données »).
- **Pas d'inscription publique** (`disableSignUp`). Les comptes sont créés à la main : `npm run user:create -w @accmaps/api -- <email> <nom>` (mot de passe via `USER_PASSWORD`, sinon généré et affiché une fois). Dans Docker : `docker exec -e USER_PASSWORD=... <conteneur> node apps/api/dist/cli/create-user.js <email> <nom>`.
- Côté API (`apps/api/src/auth/`) : `auth.ts` (configuration), `http.ts` (routes `/api/auth/*` et **garde de session**). Le garde est un hook `onRequest` du module `routes` : 401 sans session, avant même de lire un upload ; 403 si une écriture vient d'une origine inconnue (en plus du `SameSite=Lax`). **Tout nouveau module d'admin doit enregistrer ce garde.** Il est injecté depuis `app.ts`, le domaine et l'application ne connaissent pas l'authentification.
- Côté front : `lib/auth-client.ts` (client Svelte), `routes/admin/+layout.ts` redirige vers `/login?redirect=…` sans session (le chemin de retour est limité à `/admin…`), `lib/api.ts` renvoie vers la connexion sur un 401 (session expirée).
- **Configuration** : `BETTER_AUTH_SECRET` (≥ 32 caractères) et `BETTER_AUTH_URL` sont **obligatoires en production** (l'API refuse de démarrer sans). Hors production, des valeurs de repli sont utilisées. `TRUSTED_ORIGINS` (défaut `http://localhost:5173`, le front Vite). Chaque environnement a son propre secret, jamais dans le dépôt.
- **Un seul mécanisme de compte initial : `SUPERADMIN_EMAIL` + `SUPERADMIN_PASSWORD`** (≥ 12 caractères, toujours ensemble ; `SUPERADMIN_NAME` optionnel). Au démarrage, `auth/bootstrap.ts` (`ensureSuperAdmin`, appelé par `server.ts`) crée ce compte de rôle `superadmin` dans la base AUTH **s'il n'existe pas**. Chaque développeur le renseigne dans **son** `.env` local (voir `.env.example`) et redémarre ; sur chaussette et en prod, on le saisit **à la main** dans le `.env` de l'hôte. Pas de secrets GitHub (GitHub ne permet pas de relire un secret, et le déploiement est pull-based). Chaque environnement a ses propres identifiants. Il n'existe **aucun compte par défaut ni mot de passe publié dans le dépôt**.
- **Idempotence** : un compte existant avec le même e-mail n'est jamais modifié (ni mot de passe, ni rôle) : changer le mot de passe dans le `.env` n'a aucun effet ; supprimer la ligne `user` de la base AUTH (et son `account`) pour le recréer. Le rôle est la colonne `user.role` (`mapper` par défaut) ; aucune route ne distingue encore les rôles.
- Tests : `test/helpers.ts` crée une app avec un compte et une session ; `test/auth.test.ts` couvre 401, cookie forgé, origine inconnue, inscription fermée, déconnexion ; `test/bootstrap.test.ts` couvre le super admin et la validation de sa configuration ; `test/databases.test.ts` verrouille la séparation des deux bases.
- Prévu plus tard : connexion des utilisateurs par Slack (secrets `SLACK_CLIENT_ID` / `SLACK_CLIENT_SECRET` dans le `.env` de l'hôte). L'annonce des sorties dans Slack est une autre chose, déjà en place : voir « Intégration Slack ».

## Parcours (routes) et fichiers GPX

- Le GPX est stocké **tel quel sur disque** dans `GPX_DIR` (`/data/gpx` en Docker, même volume que la base), sous un nom généré `<uuid>.gpx`. Le nom d'origine n'entre jamais dans un chemin (il reste en base, pour l'affichage).
- La base ne contient pas le fichier : métadonnées saisies, valeurs calculées, tracé simplifié (≤ 400 points), miniature (≤ 60 points), profil altimétrique (200 points). La liste et l'aperçu ne relisent donc jamais le GPX.
- Doublons : refus par SHA-256 du fichier (409). La détection des quasi-doublons n'est pas faite.
- Base et fichiers se sauvegardent ensemble : tout `/data`.
- **Fichier GPX disparu du disque** (ligne en base intacte) : la liste, la planification et le tracé n'en ont pas besoin et continuent de fonctionner ; seul le téléchargement échoue (404 `gpx_missing`). `GET /api/admin/routes/:id` renvoie `gpxMissing` ; la fiche affiche alors un avis et « Rétablir le fichier » (`PUT /api/admin/routes/:id/gpx`), qui n'accepte que le fichier d'origine (même SHA-256, sinon 422 `gpx_mismatch` ; 409 `gpx_present` s'il est encore là) et le réécrit sous la même clé. Réimporter le même fichier est refusé comme doublon, et un parcours programmé ne peut pas être supprimé : c'est pourquoi la restauration existe. **Exception à la règle « pas de rouge »** (demandée par le mainteneur) : si le fichier proposé n'est pas le bon (`gpx_mismatch`), le message s'affiche en rouge et la fiche ne peut plus être enregistrée ni rétablie (état de la page, perdu au rechargement) : il ne reste que la suppression.
- **Garde-fou : contrôle des fichiers des prochaines planifications** (`group-rides/application/gpx-integrity.ts`, planifié par `node-cron` dans `server.ts`, pas dans `buildApp` : les tests ne lancent pas de cron). Toutes les 10 minutes par défaut (`GPX_CHECK_CRON`, expression cron, fuseau `Europe/Paris`, `off` pour désactiver ; « tout est présent » n'est loggé qu'en `debug`) et une fois 5 s après le démarrage, chaque parcours programmé à partir d'aujourd'hui doit avoir son fichier sur le disque. S'il a disparu : log `warn` (parcours, clé du fichier, créneaux retirés) et retrait du parcours de **toutes** les sorties à venir (les sorties passées, le parcours et sa fiche restent ; on peut ensuite rétablir le fichier). Deux précautions, car supprimer de la planification est irréversible : un fichier n'est « disparu » que si le disque répond qu'il n'existe pas (toute autre erreur laisse le parcours tranquille) ; si le dossier GPX est absent ou vide alors que des parcours sont programmés (volume non monté), tout le contrôle est abandonné avec un log `error`, sans rien supprimer. Nécessite `node-cron` (dépendance de `apps/api`).
- En local, `npm run dev` écrit dans `apps/api/data/` (non versionné, base de l'app **et** `auth.db`) ; le Docker de dev utilise `data-dev/` pour la base de l'app (versionné) et `data-local/` pour la base AUTH (non versionné), voir ci-dessous.
- Changer l'algorithme de calcul (relief, simplification) ne met pas la base à jour : il faudra un script qui relit les GPX.
- Flux d'ajout : `POST /api/admin/routes/analyse` (lit le GPX, ne stocke rien) → formulaire → `POST /api/admin/routes` (multipart : champ `meta` JSON **avant** le champ `file`, puis le fichier).

### Règles de calcul (hypothèses déduites des maquettes, à valider avec le club)

- D+ : hystérésis de 3 m (le bruit GPS/baro en dessous est ignoré). Sans altitude (moins de 90 % de points), D+ et relief restent `null`.
- `relief` : D+/km < 7 = `flat`, < 18 = `hilly`, sinon `mountainous`.
- Créneaux (`slots`) suggérés : < 50 km `wed_short`, < 70 `wed_long`, < 90 `sat_short` + `sun_short`, ≤ 130 `sat_long` + `sun_long`, au-delà aucun (hors catégorie). Le mappeur peut cocher autre chose.
- Boucle : départ et arrivée à moins de 300 m. Sens de l'aller : cap vers le point à ~10 % du parcours (3 km max), rose des vents à 8 directions.
- `discipline` : devinée depuis le nom de fichier (`..._route_...` → `road`, `gravel`, `vtt` → `mtb`), sinon **`road`** par défaut.

## API publique (lecture seule)

- Module `apps/api/src/public-routes/` (couche `http` seule : elle s'appuie sur `RouteService`, dont `listPage`). **Ouverte à tous pour l'instant, puis réservée aux adhérents** : le contrôle d'accès est le hook `access` passé par `app.ts` (aujourd'hui un no-op) ; pour restreindre, remplacer ce hook par un garde adhérent, sans toucher aux endpoints. Les types sont `PublicRoute*` dans `packages/shared`.
- Endpoints : `GET /api/public/routes?page&pageSize&discipline` (défaut 20 par page, 100 max, plus récents d'abord ; renvoie `routes`, `page`, `pageSize`, `total`, `totalPages` ; 400 `invalid_query`), `GET /api/public/routes/:id` (métadonnées, tracé, profil et `gpxUrl`, absolu, bâti sur `BETTER_AUTH_URL` ; `null` si le fichier a disparu), `GET /api/public/routes/:id/gpx-link` (`{ url }`, 404 `gpx_missing`) et `GET /api/public/routes/:id/gpx` (le fichier).
- Le nom d'origine du fichier (`fileName`) n'est jamais exposé.
- **Documentation OpenAPI** : `apps/api/docs/openapi.yaml` (OpenAPI 3.1, en français, chaque champ documenté), servie par `GET /api/public/openapi.yaml` (lue au démarrage ; copiée dans l'image par le `Dockerfile`). **À mettre à jour avec tout changement d'un endpoint public ou de ses types `PublicRoute*`.** Valider avec `npx @redocly/cli lint apps/api/docs/openapi.yaml`. La collection Bruno (`apps/api/docs/bruno/`) est écrite à la main, séparément.
- **Limitation de débit** (`@fastify/rate-limit`, par IP, en mémoire donc propre à chaque instance, remise à zéro au redémarrage) : `PUBLIC_API_RATE_LIMIT` (défaut 60/min) pour la liste, le détail et le lien, `PUBLIC_API_GPX_RATE_LIMIT` (défaut 20/min) pour le téléchargement ; au-delà, 429 `rate_limited` avec `Retry-After`. L'IP vient de `X-Forwarded-For` (`trustProxy`) : vérifier que Nginx Proxy Manager écrase l'en-tête reçu.

## Planification (sorties)

- Module `apps/api/src/group-rides/` (même découpage en couches que `routes/`, mêmes règles ESLint). Tables `group_rides` (une ligne par jour de sortie : `discipline`, `date`, `day`, unique sur `(discipline, date)`) et `group_ride_routes` (`group_ride_id`, `slot`, `route_id`, clé primaire `(group_ride_id, slot)`), migration `0003_group_rides.sql`.
- **Un calendrier par pratique** (`road`, `gravel`, `mtb`) : on ne programme dans un calendrier que des parcours de la même pratique (422 `discipline_mismatch` sinon).
- **Samedi et dimanche sont deux jours distincts** (`sat`, `sun`), pas un « week-end ». Les créneaux imposent le jour : `wed_*` un mercredi, `sat_*` un samedi, `sun_*` un dimanche (validé par le domaine, 400 sinon). La migration `0004_split_weekend_slots.sql` a converti les anciens créneaux `weekend_*` des parcours en `sat_*` + `sun_*`.
- Une sortie est créée au premier parcours affecté et supprimée quand le dernier est retiré : une date sans ligne est simplement « à compléter ».
- **Historique conservé** : aucune purge des sorties passées ; elles servent de source pour copier. Un parcours programmé, même dans le passé, ne peut pas être supprimé de la bibliothèque (`ON DELETE RESTRICT`, 409 `route_in_use`) : le retirer d'abord de la planification.
- **Sorties passées en lecture seule** : une sortie dont la date est antérieure à aujourd'hui (heure de Paris, `Europe/Paris`) ne peut plus être modifiée ni vidée, et on ne peut pas copier vers une destination passée (409 `past_group_ride`). La date du jour reste modifiable. L'horloge est injectable (`buildApp(..., { today })`, `createTestApp(today)`) : les tests ne dépendent pas de la date réelle.
- **Horizon de planification : semaine en cours + 12 mois.** La dernière date planifiable est le dimanche de la semaine ISO qui contient « aujourd'hui + 1 an » (aujourd'hui en semaine 49 de 2026 → dimanche de la semaine 48 de 2027), calculée par `lastPlannableDate` (`packages/shared`). L'API refuse au-delà (409 `beyond_planning_horizon`) pour l'affectation d'un parcours, la duplication (dernière date copiée), le remplissage automatique et son aperçu ; la lecture et le vidage ne sont pas limités. Front : « Après → » est désactivé à la dernière page, les cases au-delà sont grisées et désactivées, et « Compléter / Vider jusqu'au » plafonnent leur date. Dans les tests, régler l'horloge (`createTestApp(today)`) pour que les dates restent dans l'horizon.
- **Créer un parcours depuis la planification** : « + Créer un nouveau parcours » ouvre `/admin/routes/new?discipline=&date=&slot=` ; le formulaire impose la pratique du calendrier (non modifiable) et coche le créneau visé, puis revient sur `/admin/planification?…&route=<id>` qui rouvre la sortie et affecte le nouveau parcours au créneau (le contexte passe par `lib/planning.ts`, `parsePlanningContext` / `planningQuery`).
- **Duplication** (`POST /api/admin/group-rides/duplicate`) : copie la plage `from..to` d'un calendrier de façon que `from` tombe sur `targetFrom` (saison → nouvelle saison, ou de date à date). Le décalage doit être un nombre entier de semaines (les jours de la semaine sont conservés). Un créneau déjà occupé à destination est laissé tel quel (`onConflict: 'skip'`, défaut) ou écrasé (`'replace'`) ; tout se fait dans une transaction ; la source n'est jamais modifiée. Il n'y a pas d'entité « saison » : une saison est une plage de dates.
- Endpoints : `GET /api/admin/group-rides?discipline&from&to`, `GET /api/admin/group-rides/route-usage` (dernière date programmée par parcours, pour proposer les moins récemment roulés), `POST /api/admin/group-rides/duplicate`, `POST /api/admin/group-rides/autofill`, `POST /api/admin/group-rides/clear`, `PUT|DELETE /api/admin/group-rides/:discipline/:date/slots/:slot`.
- Front : `/admin/planification` (onglets Route / Gravel / VTT, 4 semaines affichées (Avant/Après avancent de 4 semaines), colonnes Mercredi / Samedi / Dimanche, navigation avant/après) et `GroupRidePanel.svelte` (tiroir à droite sur ordinateur, feuille du bas sur mobile ; choix d'un parcours : « Adaptés » = parcours dont `slots` contient le créneau, ou toute la pratique).
- **Compléter automatiquement** (`POST /api/admin/group-rides/autofill`, bouton avec modale de confirmation sur la période affichée) : remplit uniquement les créneaux vides, de aujourd'hui à la fin de la période, sans jamais toucher aux choix existants (écriture en `skip`). Pour chaque créneau, dans l'ordre chronologique (court avant long), on prend parmi les parcours de la pratique dont `slots` contient le créneau : d'abord ceux jamais programmés, puis la dernière programmation la plus ancienne (égalité : plus petit id). Chaque choix compte comme une programmation à cette date, d'où le roulement ; un parcours n'est jamais mis deux fois le même jour. Un créneau sans parcours adapté reste vide (comptabilisé dans `unfilled`). Logique pure dans `group-rides/domain/autofill.ts`. La modale propose une case « Compléter jusqu'au » (date de fin, au plus ~13 mois après le début de la période affichée, car l'API limite une période à 400 jours) et affiche, par type de créneau, le nombre de parcours disponibles, les créneaux à remplir (contour pointillé quand il y en a plus que de parcours : certains reviendront) (`GET /api/admin/group-rides/autofill-preview`, même calcul que le remplissage, rien n'est écrit).
- **Vider la période** (`POST /api/admin/group-rides/clear`, bouton en pointillé avec modale d'avertissement) : supprime les sorties de la période affichée pour la pratique active, d'aujourd'hui à la fin de la période ; les sorties passées sont conservées (lecture seule). Irréversible. La modale propose une case « Vider jusqu'au » (même bornes que « Compléter jusqu'au ») et annonce le nombre de parcours qui seront retirés.
- Pas encore : bouton « Dupliquer la saison » dans l'interface (la duplication existe côté API).

## Intégration Slack (annonces des sorties)

- Module `apps/api/src/slack/` (mêmes couches et mêmes règles ESLint que `group-rides/`). SDK officiel `@slack/web-api`, isolé dans `infrastructure/slack-web-gateway.ts` : le reste du module ne connaît que le port `SlackGateway` (les tests utilisent une doublure, jamais le vrai Slack).
- **Jeton** : `SLACK_BOT_TOKEN` (`xoxb-…`, scopes `channels:read`, `chat:write` et `files:write`, plus `groups:read` pour les canaux privés) dans le `.env` de l'hôte, jamais en base ni dans le dépôt. Sans jeton, l'intégration est coupée : les endpoints Slack répondent 503 `slack_not_configured` (sauf la lecture des réglages) et rien n'est envoyé. L'appli doit être **invitée** dans chaque canal cible (pas de scope `channels:join` ni `chat:write.public`). Les canaux **publics** sont proposés, et les **privés** où l'appli a été invitée (scope `groups:read` ; sans lui, seuls les publics apparaissent, sans erreur).
- **Garde-fou : canaux privés uniquement hors production.** Tant que `SLACK_ALLOW_PUBLIC_CHANNELS=true` n'est pas posé (à ne faire qu'en PROD ; défaut : refusé, donc sur localhost **et** sur chaussette), les canaux publics ne sont ni listés, ni enregistrables (403 `public_channel_forbidden`), ni utilisables pour le test, et le cron n'y poste jamais, même si le réglage a été enregistré avant : l'envoi échoue avec un log `error` (retentative toutes les 10 min). `NODE_ENV` ne peut pas servir : l'image Docker tourne en `production` partout. `GET /api/admin/slack/status` renvoie `privateChannelsOnly` (le front affiche un encadré bleu). La vérification se fait à l'envoi (`conversations.info`), pas seulement à l'enregistrement.
- **Réglages par pratique et par jour** (`road|gravel|mtb` × `wed|sat|sun`, 9 combinaisons), table `slack_settings` (migration `0005_slack.sql`) : canal (identifiant Slack, le nom n'est gardé que pour l'affichage), jour d'envoi (`sendOffsetDays` de 0 = le jour même à 3 = J-3), heure (Europe/Paris) et modèle de message. Pas de ligne = rien n'est envoyé ; sans réglage enregistré, `GET` renvoie les valeurs par défaut (la veille à 18h, le dimanche à 12h, modèle de la maquette).
- **Modèle** : variables `{jour}`, `{date}`, `{parcours_court}`, `{parcours_long}`, `{lien}` (`SLACK_TEMPLATE_VARIABLES`, restent en français : c'est du texte saisi par l'admin). **Toutes sont obligatoires** pour enregistrer (422 `incomplete_template`, avec la liste `missing`). Une ligne dont le parcours manque est supprimée du message envoyé. Les valeurs insérées sont échappées pour le mrkdwn de Slack (`& < >`).
- **`{lien}`** : `BETTER_AUTH_URL` + `/sorties/<pratique>/<date>`. Cette page n'existe pas encore (côté adhérent hors périmètre) : adapter `rideLink` (`slack-service.ts`) quand elle existera.
- **Envoi automatique** : `node-cron` (`SLACK_SEND_CRON`, défaut chaque minute, `off` pour couper), planifié par `server.ts` et non par `buildApp`, comme le contrôle GPX. `createSlackDispatcher` annonce chaque sortie **une seule fois par configuration enregistrée** (table `slack_deliveries`, ligne écrite **avant** l'envoi : un plantage au mauvais moment perd un message plutôt que d'en doubler un). Ce registre est indispensable, sans lui le cron republierait la sortie à chaque passage (toutes les minutes) ; mais **enregistrer les réglages d'une pratique et d'un jour l'efface pour leurs sorties à venir** : un nouvel horaire s'applique à neuf et la sortie est annoncée de nouveau à la nouvelle heure. Une sortie est annoncée dès que son moment d'envoi (date − décalage, à l'heure choisie) est passé et qu'elle n'est pas passée ; un envoi raté est retenté toutes les 10 minutes. **Un réglage enregistré après le moment d'envoi d'une sortie ne déclenche pas d'envoi tardif** pour elle. Une annonce déjà publiée n'est jamais rééditée si les parcours de la sortie changent ensuite (seul un nouvel enregistrement des réglages la rejoue).
- **Fichiers GPX joints** : chaque annonce (et le message de test, quand il y a une vraie sortie programmée) joint les GPX des parcours de la sortie, court puis long, dans le même message (`files.uploadV2` : le texte devient le commentaire des fichiers ; scope `files:write`). Nom du fichier = `ACC_<JJMMAAAA>_<court|long>.gpx` (ex. `ACC_05122026_long.gpx`, `attachmentsOf` dans `slack-service.ts`) : court et lisible sur un compteur, ce n'est pas le nom d'origine du GPX. Le nom **interne** du GPX joint (`<name>` des éléments `metadata`, `trk` et `rte`, ce que Garmin affiche) est aligné sur ce nom sans `.gpx` (`renameGpx`, `routes/domain/gpx-name.ts`) ; seule la copie envoyée est réécrite, le fichier stocké reste tel quel. Un GPX illisible est joint tel quel. Un GPX disparu du disque est omis (log `warn`) : l'annonce part sans lui. Sans le scope `files:write`, l'annonce part en texte seul (log `warn`) ; le message de test, lui, signale le scope manquant (502 `missing_scope`).
- Endpoints (tous derrière le garde de session, comme le reste de `/api/admin`) : `GET /api/admin/slack/status` (espace Slack connecté), `GET /api/admin/slack/channels?q=` (recherche de canaux), `GET /api/admin/slack/settings`, `PUT|DELETE /api/admin/slack/settings/:discipline/:day`, `POST /api/admin/slack/preview` (message de la prochaine sortie programmée, ou d'un exemple), `POST /api/admin/slack/test` (envoie l'aperçu dans le canal saisi, préfixé `[Test]`, jamais dans le canal configuré).
- Front : `/admin/slack` (entrée « Paramétrage Slack » du menu, 4e onglet en mobile). Sélecteur de pratique, 3 cartes Mercredi / Samedi / Dimanche (canal et horaire enregistrés), formulaire (canal, jour J-3 à J, heure, message avec boutons « Insérer ») et aperçu en direct (`POST /preview`, 250 ms après la dernière frappe). Le test passe par une `ConfirmDialog` où l'on saisit le nom du canal. « Arrêter les envois » supprime le réglage. Sans `SLACK_BOT_TOKEN`, un encadré bleu l'explique et le choix du canal, l'enregistrement et le test sont désactivés. **Exception à la règle « pas de rouge »** (maquette « Paramétrage Slack ») : un message incomplet s'affiche en rouge (textarea, boutons « Insérer » manquants, encadré d'alerte) ; l'absence de canal reste en pointillé bleu profond.
- Pas encore : publication d'une sortie à la demande, mise à jour d'un message déjà publié.

## Front (SvelteKit 3, Svelte 5)

- Svelte 5 avec runes (`$state`, `$derived`, `$effect`, `$props`).
- SvelteKit 3 : pas de `svelte.config.js` (options dans le plugin `sveltekit({...})` de Vite) et **pas d'alias `$lib`** : imports relatifs. Les liens et `goto` passent par `resolve()` de `$app/paths` (règle ESLint `svelte/no-navigation-without-resolve`).
- Pages admin : `/admin/routes` (liste) et `/admin/routes/new` (ajout), protégées par la session (voir « Authentification »).
- Carte : Leaflet avec les tuiles OpenStreetMap (attribution affichée, conforme à la politique d'usage pour un faible volume). Prévoir un fournisseur de tuiles dédié si l'usage grossit.
- Survol du profil altimétrique : le point sur la carte est placé par proportion de la distance sur le tracé simplifié, sans coordonnées dans le profil.
- Accessibilité : vrais `<button>`, `<a>`, `<label>`, `aria-label` sur les graphiques, focus visible, cibles ≥ 44 px.

## Design

Charte ACC Bordeaux 2026 (maquettes : https://claude.ai/artifact/PE7K9GXHfRDtQ5MoYTqfQf, écrans « Backoffice mappeurs »).

- Couleurs : bleu profond `#04073C`, bleu clair `#70B1DB`, blanc, voile `#EBF4FA`. Variables CSS dans `apps/web/src/app.css`. **Pas de troisième couleur ni de rouge** : les états se distinguent par le plein, le contour et le pointillé (erreur ou incomplet = contour pointillé bleu profond).
- **Exception : les étiquettes de créneau** (`.slot-*` dans `app.css`, maquette « Proposition — couleurs des types de sortie ») : la couleur indique le jour (mercredi bleu `#1D6FB8`, samedi orange `#C04F0A`, dimanche framboise `#A02C78`), le remplissage indique la longueur (court = fond clair, long = fond plein). Le texte reste écrit en entier. Le pointillé n'encode plus le type : il reste pour les cases vides et les actions.
- **Messages** (`lib/Toast.svelte`, en haut de l'écran, fermeture au bout de 10 s ou par la croix) : vert avec coche = action réussie, orange avec panneau = avertissement ou erreur. Le bouton rouge « Vider la période » de la modale (case « Je suis sûr… » à cocher d'abord) est le seul rouge, à la demande du mainteneur (avec l'exception `gpx_mismatch`). Les encadrés d'information sont bleus (voile + bleu clair).
- Police : Arimo uniquement (`@fontsource/arimo`, auto-hébergée). Titres en capitales gras, textes en bas de casse alignés à gauche.
- Composants arrondis (boutons et champs 20 px de rayon, cartes 16 px).
- Logo ACC Bordeaux (blanc, fond transparent) : `apps/web/src/lib/assets/logo-acc.png`, affiché dans le bandeau/menu de l'admin (même fichier que la maquette). Il n'est pas sur la page de connexion (carte blanche).

## Deux bases de données (`data-dev/` versionnée, `data-local/` non)

L'API ouvre **deux bases SQLite distinctes**, chacune avec ses migrations et sa table `schema_migrations` :

| Base                   | Contenu                                 | Migrations         | Config                                                              | Versionnée en dev          |
| ---------------------- | --------------------------------------- | ------------------ | ------------------------------------------------------------------- | -------------------------- |
| **App** (`accmaps.db`) | routes (parcours), métadonnées, tracés  | `migrations/app/`  | `DATABASE_PATH`                                                     | **oui** : `data-dev/`      |
| **AUTH** (`auth.db`)   | comptes, mots de passe hachés, sessions | `migrations/auth/` | `AUTH_DATABASE_PATH` (défaut : `auth.db` à côté de `DATABASE_PATH`) | **jamais** : `data-local/` |

Pourquoi : la base de dev partagée ne doit contenir aucune donnée sensible (hash de mot de passe, sessions) et ne doit pas changer à chaque connexion. Il n'y a pas de clé étrangère entre les deux bases (impossible en SQLite) : si on référence un jour un utilisateur depuis les parcours (« créé par »), ce sera un identifiant simple, sans contrainte. `test/databases.test.ts` vérifie qu'aucune table de compte n'existe dans la base de l'app.

`data-dev/` contient la base de l'app (`accmaps.db`) et les GPX (`gpx/`) de développement, **versionnés** pour que toute l'équipe (Arnaud et Maxime) travaille sur les mêmes parcours. Monté sur `/data` par `docker-compose.dev.yml` uniquement, jamais par `deploy/docker-compose.yml` (DEV chaussette et PROD ont leurs propres volumes ; en déploiement `accmaps.db`, `auth.db` et `gpx/` sont tous dans `/data`, à sauvegarder ensemble).

- **Données de test seulement** : jamais de données réelles d'adhérents ni de secret.
- **Aucun compte dans `data-dev/`.** Les comptes vont dans `data-local/auth.db` (dossier ignoré par Git et par Docker, gardé par un `.gitkeep`), créés par `SUPERADMIN_*` de votre `.env`. Se connecter ne modifie donc plus la base versionnée.
- **Ne jamais ouvrir `data-dev/accmaps.db` depuis l'hôte (`sqlite3`, outil graphique) pendant que le conteneur tourne, même en lecture seule, et ne jamais supprimer `accmaps.db-wal` / `-shm`.** Le Mac et le conteneur (qui vit dans la VM de Docker) ne partagent ni les verrous ni la mémoire partagée du mode WAL : une lecture côté hôte peut, en se fermant, vider le journal sous les pieds de l'appli et faire perdre des écritures (suppression ou modification qui paraît réussie mais n'est pas dans le fichier) ou faire échouer la suivante. Pour consulter : `docker compose -f docker-compose.dev.yml stop`, lire, puis relancer ; ou passer par l'API / l'interface. Pour tester une fonctionnalité destructive, travailler sur une **copie** du dossier faite appli arrêtée.
- `accmaps.db-wal` et `accmaps.db-shm` sont ignorés par Git. Avant de commiter la base, arrêter l'appli (`docker compose -f docker-compose.dev.yml down`) pour que SQLite fusionne le WAL, ou lancer `sqlite3 data-dev/accmaps.db "PRAGMA wal_checkpoint(TRUNCATE);"`. Sinon des écritures récentes manquent dans le fichier commité.
- `accmaps.db` est binaire (`.gitattributes`) : **Git ne sait pas fusionner deux versions**. Ne commiter la base que si l'on a vraiment changé les données, et prévenir l'autre avant. En cas de conflit sur `accmaps.db` ou `gpx/`, garder une des deux versions (`git checkout --theirs|--ours data-dev/`) puis ré-ajouter à la main ce qui manque ; ne pas tenter de résoudre dans le fichier.
- Un GPX ajouté dans l'appli crée une ligne en base **et** un fichier dans `gpx/` : les commiter ensemble.
- Les migrations s'appliquent au démarrage de l'API : après un `git pull` qui apporte une migration, relancer l'appli met la base de dev à jour (et la modifie, donc à recommiter).
- Repartir de zéro : arrêter l'appli, `git checkout -- data-dev` (retour à la version commitée). Pour recréer son compte : supprimer `data-local/auth.db*` et redémarrer.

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

Connexion des utilisateurs par Slack, bouton « Dupliquer la saison » (l'API existe), point de rendez-vous des sorties, gestion des comptes depuis l'interface, côté adhérent, détection des quasi-doublons, PROD.
