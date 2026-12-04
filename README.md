# Matcha

A dating site built for the 42 school "Matcha" project. The subject is in [matcha.md](matcha.md) ([matcha.pdf](matcha.pdf)).

| Part | Stack | Folder |
|---|---|---|
| API and realtime | Express 5, TypeScript, raw SQL via `pg`, Socket.IO, BullMQ on Redis | `Back-End/` |
| Web client | Angular 22 (SSR, Signal Forms), plain CSS | `Front-End/` |
| Database | PostgreSQL 17 with PostGIS; schema in `init.sql` and `procedures.sql` | `Db/` |
| API contract | OpenAPI and AsyncAPI specs, generated TypeScript types | `api-schema/` |

## Run it

```bash
cp Db/.env.example Db/.env               # pick a DB password
cp Back-End/.env.example Back-End/.env   # same password in DATABASE_URL, set JWT_SECRET, SESSION_SECRET and SMTP
docker compose up -d --build
```

- Frontend: http://localhost:4200
- API: http://localhost:3000. Swagger is at `/api-docs`.

On first start the API seeds 500 profiles into the empty database: users spread around the fallback city (42 Firenze unless `FALLBACK_LOCATION_LAT/LNG` say otherwise) with tags, a portrait, likes, matches with chat rooms, and profile views. Every seeded account uses the password `Password123!`.

The portraits are generated faces of people who do not exist, matched to each profile's gender and age. They are not in the repository: the API downloads them once, while seeding, from the [`seed-faces-v1` release](https://github.com/Bombatomica64/42-matcha/releases/tag/seed-faces-v1) (`SEED_FACES_URL`). Without network access, or with `SEED_FACES_URL` set empty, the profiles get drawn avatars instead. To work offline, unpack the archive into `Back-End/src/assets/seed-faces/` (git-ignored); the seeder uses that copy first.

## How matching works

- **Who is suggested** (`GET /users/discover`): users compatible in both directions (my orientation accepts their gender and theirs accepts mine; no orientation counts as bisexual), never blocked in either direction, not already liked, never myself. The rules are SQL functions in `Db/procedures.sql`.
- **Default order**: users within 50 km first, then by distance, then shared tags, then fame. `sort` (`score`, `age`, `distance`, `fame`, `tags`), `order` and the filters `ageMin`, `ageMax`, `maxDistance`, `minFame`, `maxFame`, `minCommonTags` and `tags` change it. `GET /users/search` takes the same parameters plus `lat`, `lng` and `radius`, and also shows users already liked.
- **Location**: the user's own position, or, until they set one, an approximate position from the login IP (a free geo-IP lookup with a short timeout; private and loopback addresses use the fallback city). It never blocks the login.
- **Connected** means two mutual likes and no block. A like needs a profile picture. Connected users get a chat room; an unlike or a block disconnects them and the chat stops working.
- **Fame rating** (0 to 5, one decimal) is computed by the database whenever likes received, views or matches change:

  `fame = 5 × (0.5 × min(1, likes_received / max(views, 1)) + 0.3 × min(matches, 20) / 20 + 0.2 × min(likes_received, 50) / 50)`

  Half of it is how often a visit turns into a like, the rest rewards matches and likes up to a cap. `views` counts distinct visitors. See `compute_fame()` in `Db/init.sql`.
- **Notifications** (`LIKE`, `PROFILE_VIEW`, `MATCH`, `UNLIKE`, `MESSAGE`) are stored and pushed over Socket.IO in real time. Nothing is created or listed for a pair where either user blocked the other.

Verification and password-reset emails need working SMTP settings in `Back-End/.env`. For local testing, any SMTP catcher works, for example Mailpit on port 1025.

Production runs behind Traefik and a Cloudflare tunnel: `docker compose --profile prod up -d`. This also needs `CLOUDFLARE_TOKEN` in a root `.env`.

## Develop without Docker for the apps

```bash
# start only the dependencies
docker compose up -d db redis

# API on :3000. Point DATABASE_URL/REDIS_URL at localhost, or expose the ports.
npm --prefix Back-End ci && npm --prefix Back-End run dev

# Web client on :4200, talking to http://localhost:3000
npm --prefix Front-End ci && npm --prefix Front-End start   # development config, API at http://localhost:3000
```

## Tests

Three suites, all meant to be re-run often on your own machine.

### API: Vitest

```bash
cd Back-End
npm run test:db:start   # throw-away Postgres :5433, Redis :6380, Mailpit :1025/:8025
npm test                # or test:watch; test:coverage fails under the thresholds in vitest.config.ts
npm run test:db:stop
npm run lint && npm run typecheck
```

The specs run one file at a time against that database and truncate it between tests, so it must
never be a database you care about. To move the services, set `TEST_DB_PORT`, `TEST_REDIS_PORT`,
`TEST_SMTP_PORT` and `TEST_MAILPIT_PORT` for `test:db:start`, then point `npm test` at them with
`DATABASE_URL` and `REDIS_URL` (or a git-ignored `Back-End/.env.test`).

### Web client: Vitest

```bash
cd Front-End
npm test                # watch mode; test:ci runs once, test:coverage checks the thresholds
npx ng build            # must build without errors or warnings
```

### End to end: Playwright

`e2e/` drives the real app in Chromium, Firefox and a 360 px touch phone (Chromium). One command
starts everything it needs: a docker stack (Postgres seeded with the 500 demo profiles, Redis,
Mailpit), the API with `npm run dev` and the web client with `ng serve --configuration=e2e`.

```bash
npm --prefix Back-End ci && npm --prefix Front-End ci && npm --prefix e2e ci
npx --prefix e2e playwright install --with-deps chromium firefox   # once per machine
npm --prefix e2e test                   # all three projects
npm --prefix e2e test -- --project=firefox tests/chat.spec.ts
npm --prefix e2e run test:ui            # pick and watch tests; test:headed shows the browsers
npm --prefix e2e run test:visual        # demo: one visible Chromium, slowed down, report opens at the end
npm --prefix e2e run report             # HTML report of the last run, with traces of failures
```

- Ports default to 5434, 6381, 1027/8027 (Mailpit), 3100 (API) and 4201 (web). Copy
  `e2e/.env.example` to `e2e/.env` to change them; `E2E_WORKERS` sets the parallelism.
- The stack is removed after the run. `E2E_KEEP=1` keeps it with its seeded database, so the next
  run starts faster. Outside CI an API or web client already listening on its port is reused.
- Every test fails on any browser console error or warning. The allowed exceptions are listed in
  `e2e/support/fixtures.ts`.
- E-mails (verification, password reset) go to Mailpit, and the tests follow the links from
  there. The per-IP rate limits are raised for the run through `RATE_LIMIT_MAX` and
  `AUTH_RATE_LIMIT_MAX`.
- Tests create their own users and only read the seeded ones, so they run in any order.

CI runs the API and web client suites on every push and pull request. The end-to-end job runs on
pull requests, and by hand from the Actions tab (workflow_dispatch).

## Secrets

All credentials live in git-ignored `.env` files. Only the `*.env.example` templates are committed.

## OAuth (bonus)

Sign-in with **42** and **Google** (plus an optional University SAML IdP) is off until its variables are set in `Back-End/.env`. `GET /auth/providers` lists the providers that are set, and the login and register pages only show buttons for those.

The flow: the provider redirects to the API callback. The API finds the user (by linked identity, then by e-mail) or creates an activated account with an unusable random password. It then redirects the browser to `${CORS_ORIGIN}/oauth/callback?code=…`. The code is random, single-use and valid for 60 s, and only its hash is kept in Redis. The Angular page trades it via `POST /auth/oauth/exchange {code}` for the same payload as `POST /auth/login`. On any failure the browser lands on `/login?error=oauth_failed`.

**42 intra.** Go to <https://profile.intra.42.fr/oauth/applications/new>. For the redirect URI, enter `http://localhost:3000/auth/fortytwo/callback` locally, or `https://<api host>/auth/fortytwo/callback` in production. The scope is `public`. Then set:

```
FORTYTWO_CLIENT_ID=<UID>
FORTYTWO_CLIENT_SECRET=<SECRET>
FORTYTWO_CALLBACK_URL=http://localhost:3000/auth/fortytwo/callback
```

**Google.** In Google Cloud Console, open *APIs & Services → Credentials*, choose *Create credentials → OAuth client ID* and pick *Web application*. Add the authorised redirect URI `http://localhost:3000/auth/google/callback` (or the production API host). The consent screen needs the `email` and `profile` scopes. Then set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `GOOGLE_CALLBACK_URL`.

`CORS_ORIGIN` must be the frontend origin, because the callbacks redirect there. An existing database needs the `fortytwo` row from the end of `Db/init.sql`:

```sql
INSERT INTO auth_providers(key, name, type) VALUES ('fortytwo', '42', 'oauth2') ON CONFLICT (key) DO NOTHING;
```
