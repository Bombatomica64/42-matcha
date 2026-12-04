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

On first start the API seeds 500 profiles into the empty database: users spread around the fallback city (42 Firenze unless `FALLBACK_LOCATION_LAT/LNG` say otherwise) with tags, a generated avatar, likes, matches with chat rooms, and profile views. Every seeded account uses the password `Password123!`.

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
npm --prefix Front-End ci --legacy-peer-deps && npm --prefix Front-End start   # development config, API at http://localhost:3000
```

## Tests and checks

```bash
cd Back-End
npm run test:db:start   # throw-away Postgres on :5433 and Redis on :6380
npm test
npm run test:db:stop
npm run lint            # Biome
npx tsc --noEmit

cd ../Front-End
npx ng build            # must build without errors or warnings
```

## Secrets

All credentials live in git-ignored `.env` files. Only the `*.env.example` templates are committed.
