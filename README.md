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

On first start the API seeds 500 profiles into the empty database. Every seeded account uses the password `Password123!`.

Verification and password-reset emails need working SMTP settings in `Back-End/.env`. For local testing, any SMTP catcher works, for example Mailpit on port 1025.

Production runs behind Traefik and a Cloudflare tunnel: `docker compose --profile prod up -d`. This also needs `CLOUDFLARE_TOKEN` in a root `.env`.

## Develop without Docker for the apps

```bash
# start only the dependencies
docker compose up -d db redis

# API on :3000. Point DATABASE_URL/REDIS_URL at localhost, or expose the ports.
npm --prefix Back-End ci && npm --prefix Back-End run dev

# Web client on :4200, talking to http://localhost:3000
npm --prefix Front-End ci --legacy-peer-deps && npm --prefix Front-End start -- --configuration=debug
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
