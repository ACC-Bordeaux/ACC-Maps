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

2. **Lancer** :

   ```sh
   docker compose -f docker-compose.dev.yml up -d --build
   ```

3. **Ouvrir** http://localhost:3000/admin et se connecter avec le compte de développement fourni par `.env.example` :
   `dev@accmaps.test` / `dev-accmaps-2026`.

Arrêter : `docker compose -f docker-compose.dev.yml down`.

À savoir :

- Le compte de développement (`DEV_USER_EMAIL` / `DEV_USER_PASSWORD` du `.env`) est créé au démarrage **s'il n'existe pas**. Son mot de passe est public (il est dans le dépôt) : il ne sert qu'à votre machine, et l'API **refuse de démarrer** si ces variables sont définies alors que `BETTER_AUTH_URL` n'est pas `localhost`. Ne les copiez jamais sur chaussette ni en prod.
- Les données (base `data-dev/accmaps.db`, GPX dans `data-dev/gpx/`) sont **versionnées** : c'est la base de dev partagée, lire la section « Base de dev versionnée » de `AGENTS.md` avant de commiter. Consultation : `sqlite3 -readonly data-dev/accmaps.db`.
- **Le site ne répond pas ?** `docker compose -f docker-compose.dev.yml logs` : une erreur `Configuration invalide : …` indique la variable à corriger. Un ancien `.env` sans `DEV_USER_*` n'a simplement pas de compte : recopier les deux lignes depuis `.env.example`.

## Développement

Prérequis : Node 26 (LTS) (`nvm use`).

```sh
npm ci
cp .env.example .env   # inclut le compte de dev local (dev@accmaps.test)
npm run dev            # API :3000, front :5173 (proxy /api)
npm run lint && npm run typecheck && npm test && npm run build
```

Espace admin : http://localhost:5173/admin (ou `/admin` sur :3000), réservé aux comptes existants : en local, le compte de développement du `.env` (voir ci-dessus). Autres comptes : `npm run user:create -w @accmaps/api -- <email> <nom>` .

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

Flux : push sur `main` → GitHub Actions construit et pousse `ghcr.io/acc-bordeaux/acc-maps:dev` → Watchtower sur chaussette détecte la nouvelle image (≤ 5 min) et redémarre le conteneur.

Mise en place initiale :

1. GHCR : package privé. Sur chaussette, `docker login ghcr.io -u <user-github>` avec un PAT classic `read:packages` (à renouveler à son expiration). Watchtower relit ce fichier `~/.docker/config.json` (monté dans le compose). Alternative : rendre le package public, l'image ne contient aucun secret.
2. Sur chaussette : `mkdir -p /srv/accmaps`, y copier `deploy/docker-compose.yml`, créer `.env` depuis `deploy/.env.example` (`chmod 600`) en y définissant **`BETTER_AUTH_SECRET`** (`openssl rand -base64 32`) et `BETTER_AUTH_URL` (`https://accmaps.sassounet.ovh`) : l'API refuse de démarrer sans. Puis `docker compose up -d`.
3. Premier accès : définir `SUPERADMIN_EMAIL` et `SUPERADMIN_PASSWORD` (≥ 12 caractères) dans le `.env` de l'hôte avant `docker compose up -d` : l'API crée ce super admin au premier démarrage s'il n'existe pas (jamais modifié ensuite). Les autres comptes se créent avec `docker exec -it accmaps node apps/api/dist/cli/create-user.js <email> "<nom>"` (mot de passe généré et affiché une fois, ou fourni via `-e USER_PASSWORD=...`). Pas d'inscription publique.
4. DNS OVH : CNAME `accmaps.sassounet.ovh` → `sassounet.ovh.`
5. Nginx Proxy Manager : proxy host `accmaps.sassounet.ovh` → `http://chaussette.sassounet.ovh:3010` (le port 3000 est pris par Gitea), certificat Let's Encrypt, Force SSL.
6. Vérifier : `curl https://accmaps.sassounet.ovh/api/health`

Les données SQLite et les fichiers GPX des parcours vivent dans le volume Docker `accmaps-data` (`/data/accmaps.db`, `/data/gpx/`) : ils survivent aux redéploiements. Pensez à sauvegarder les deux ensemble.
