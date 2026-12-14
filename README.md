# ACC Maps

Monorepo Node.js / TypeScript : API Fastify + SQLite, front SvelteKit (SPA statique).

```
apps/api         API Fastify (better-sqlite3, migrations SQL, config validée par Zod)
apps/web         SPA SvelteKit (adapter-static, fallback index.html)
packages/shared  Types partagés API/front
deploy/          docker-compose de prod (chaussette)
```

## Démarrer en local (Docker)

Prérequis : Docker. C'est le moyen le plus simple d'avoir l'appli complète (API + front) sur une base de dev.

1. **Créer son `.env`** (jamais commité) :

   ```sh
   cp .env.example .env
   ```

2. **Y renseigner votre compte super admin** (décommenter ces lignes et mettre vos valeurs) :

   ```sh
   SUPERADMIN_EMAIL=vous@example.org
   SUPERADMIN_PASSWORD=<at least 12 characters>
   ```

   Le mot de passe doit faire **12 caractères minimum**, sinon l'API refuse de démarrer et le conteneur s'arrête aussitôt. Le compte est créé au démarrage dans une base **locale non versionnée** : personne d'autre ne le voit.

3. **Lancer** :

   ```sh
   docker compose -f docker-compose.dev.yml up -d --build
   ```

4. **Ouvrir** http://localhost:3000/admin et se connecter avec cet e-mail et ce mot de passe.

Arrêter : `docker compose -f docker-compose.dev.yml down`.

À savoir :

- Le super admin est créé au démarrage **s'il n'existe pas** et n'est jamais modifié ensuite : changer le mot de passe dans le `.env` n'a pas d'effet sur un compte existant (voir `AGENTS.md`). Pour repartir de zéro : arrêter l'appli, supprimer `data-local/auth.db*`, relancer.
- **Deux bases** : les parcours et leurs GPX sont dans `data-dev/` (**versionné**, base de dev partagée, sans aucun compte) ; les comptes et sessions sont dans `data-local/` (**jamais versionné**). Lire la section « Deux bases de données » de `AGENTS.md` avant de commiter `data-dev/`. **Pour consulter la base avec `sqlite3`, arrêtez d'abord l'appli** (`docker compose -f docker-compose.dev.yml stop`) : lue depuis le Mac pendant que le conteneur tourne, elle peut perdre des écritures (voir `AGENTS.md`).
- **Le site ne répond pas ?** `docker compose -f docker-compose.dev.yml logs` : une erreur `Invalid configuration: …` indique la variable à corriger. Sans `SUPERADMIN_*` dans le `.env`, l'appli démarre mais aucun compte n'existe : impossible de se connecter.

## Développement

Prérequis : Node 26 (LTS) (`nvm use`).

```sh
npm ci
cp .env.example .env   # + SUPERADMIN_* pour pouvoir se connecter
npm run dev            # API :3000, front :5173 (proxy /api)
npm run lint && npm run typecheck && npm test && npm run build
```

Espace adhérents : http://localhost:5173/parcours (connexion avec Slack : voir `.env.example`, variables `SLACK_CLIENT_ID`, `SLACK_CLIENT_SECRET`, `SLACK_TEAM_ID` ; sans elles, un compte admin ouvre aussi cet espace).

Espace admin : http://localhost:5173/admin (ou `/admin` sur :3000), réservé à l'équipe : les membres du canal Slack privé `mappeurs` (variable `SLACK_MAPPERS_CHANNEL`, l'appli Slack doit y être invitée, scope `groups:read`) y accèdent dès leur connexion avec Slack ; sinon, comptes créés à la main. En local, le super admin défini par `SUPERADMIN_*` dans le `.env` (voir ci-dessus). Autres comptes : `npm run user:create -w @accmaps/api -- <email> <nom>` (avec `npm run dev`), ou `docker exec -it accmaps-local node apps/api/dist/cli/create-user.js <email> "<nom>"` (Docker de dev).

En production, l'API sert aussi le build du front (`WEB_DIST`) : un seul conteneur, pas de CORS.

## Secrets

- **Repo** : aucun secret. Seul `.env.example` est versionné. Activer sur GitHub : secret scanning + push protection, Dependabot.
- **CI/CD** : le push de l'image vers GHCR utilise le `GITHUB_TOKEN` automatique. Aucun secret de déploiement (déploiement pull-based).
- **Runtime** : `/srv/accmaps/.env` sur chaussette (`chmod 600`), jamais dans l'image ni dans GitHub. L'API valide l'environnement au démarrage et n'affiche jamais les valeurs.

## Environnements et images

| Environnement | Hôte            | Déclencheur      | Image GHCR                                        |
| ------------- | --------------- | ---------------- | ------------------------------------------------- |
| DEV           | chaussette      | push sur `main`  | `ghcr.io/acc-bordeaux/acc-maps:dev` (et `:<sha>`) |
| PROD          | VPS (à définir) | tag git `vX.Y.Z` | `:X.Y.Z`, `:X.Y` et `:latest`                     |

`:latest` désigne la dernière version publiée, pas le dernier commit. La PROD épingle toujours un numéro de version.

Publier une version : `git tag v0.1.0 && git push origin v0.1.0`.

## Déploiement DEV (chaussette)

Flux : push sur `main` → GitHub Actions construit et pousse `ghcr.io/acc-bordeaux/acc-maps:dev` → Watchtower sur chaussette détecte la nouvelle image (≤ 1 min) et redémarre le conteneur.

Mise en place initiale :

1. GHCR : package privé. Sur chaussette, `docker login ghcr.io -u <user-github>` avec un PAT classic `read:packages` (à renouveler à son expiration). Watchtower relit ce fichier `~/.docker/config.json` (monté dans le compose). Alternative : rendre le package public, l'image ne contient aucun secret.
2. Sur chaussette : `mkdir -p /srv/accmaps`, y copier `deploy/docker-compose.yml`, créer `.env` depuis `deploy/.env.example` (`chmod 600`) en y saisissant **à la main** : `BETTER_AUTH_SECRET` (`openssl rand -base64 32`), `BETTER_AUTH_URL` (`https://accmaps.sassounet.ovh`), `SUPERADMIN_EMAIL` et `SUPERADMIN_PASSWORD` (≥ 12 caractères). Puis `docker compose up -d`. L'API refuse de démarrer sans les deux premières ; le super admin est créé au premier démarrage s'il n'existe pas, dans la base d'authentification, et n'est jamais modifié ensuite.
3. Autres comptes, si besoin : `docker exec -it accmaps node apps/api/dist/cli/create-user.js <email> "<nom>"` (mot de passe généré et affiché une fois, ou fourni via `-e USER_PASSWORD=...`). Pas d'inscription publique.
4. DNS OVH : CNAME `accmaps.sassounet.ovh` → `sassounet.ovh.`
5. Nginx Proxy Manager : proxy host `accmaps.sassounet.ovh` → `http://chaussette.sassounet.ovh:3010` (le port 3000 est pris par Gitea), certificat Let's Encrypt, Force SSL.
6. Vérifier : `curl https://accmaps.sassounet.ovh/api/health`

Modifier plus tard le `.env` de l'hôte : l'éditer puis `docker compose up -d --force-recreate` (un simple `restart` ne relit pas le `.env`).

Les données vivent dans le volume Docker `accmaps-data` : la base de l'app (`/data/accmaps.db`), la base d'authentification (`/data/auth.db`, comptes et sessions) et les GPX (`/data/gpx/`). Elles survivent aux redéploiements ; sauvegardez tout `/data`.
