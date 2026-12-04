# AGENTS.md

These rules apply to anyone, human or agent, changing this repo. The project is graded against [matcha.md](matcha.md), so read the relevant section of it before you change a feature.

## Hard rules from the subject

- **No ORM, no validator library, no user-account manager.** Write SQL by hand and keep it parameterised (`$1`). Never interpolate request input into SQL. If you need a dynamic `ORDER BY`, map the input onto a whitelist of columns.
- Validate every input on the server, whatever the client already checked. Bad input gets a 400 with a message, never a 500.
- Uploads: check the size, then check the real type from the file's magic bytes. Store the file under a random name with an extension that comes from the detected type.
- Never return `email`, `password` or any token for a user other than the caller.
- The browser console and the server log must show no errors or warnings during normal use. Do not leave `console.log` in shipping code. On the backend, use `logger` from `server.ts`.
- Secrets live only in git-ignored `.env` files. When you add a variable, add it to the matching `.env.example`.

## Layout

```
Back-End/src/
  routes/*.routes.ts      wire URL -> controller method; mount in server.ts
  controllers/            HTTP only: parse/validate req, call a service, shape the response
  services/               business rules; may call several repositories
  repositories/           SQL; extend orm/base-repository.ts (hand-written query helper)
  mappers/                DB row -> API shape (strip private fields here)
  sockets/                Socket.IO namespaces (/chat, notifications)
  queues/, utils/notification-*.ts   BullMQ notification pipeline
  generated/              types generated from api-schema; do not edit by hand
Db/init.sql, Db/procedures.sql      the whole schema; runs once on an empty volume
Front-End/src/app/
  pages/                  routed screens (app.routes.ts, SSR modes in app.routes.server.ts)
  components/             reusable pieces
  services/               HTTP, socket, token and cache services
api-schema/               openapi.yaml + asyncapi.yaml; `npm run generate` refreshes the
                          types in all three places and the spec served at /api-docs
```

A request travels route → controller → service → repository. Keep each layer to its own job.

## Conventions

- TypeScript strict. Backend imports use the path aliases in `Back-End/tsconfig.json` (`@services/...`), not long relative paths.
- Formatting is Biome (`npm --prefix Back-End run check`): tabs, double quotes, width 100.
- The schema has no migration runner. Edit `Db/init.sql` and recreate the database volume. If a change must reach an existing deployment, say so in the PR.
- Notifications go through `utils/notification-emitter.ts`. Do not emit socket events for notifications directly.
- Angular components are standalone and use signals and the `inject()` function. User-visible content goes through Angular bindings, never `innerHTML`.

## Before you open a PR

```bash
cd Back-End && npx tsc --noEmit && npm run lint && npm run test:db:start && npm test
cd Front-End && npx ng build
```

Keep each PR small and on one theme. If you change behaviour, update or add the backend test that covers it.
