# Back-End tests (Vitest)

Route, socket and utility tests run against a real Postgres (PostGIS) and Redis, with Supertest
driving the Express app in-process.

```bash
npm run test:db:start   # Postgres :5433, Redis :6380, Mailpit :1025/:8025 (tmpfs, throw-away)
npm test                # vitest run, exits on its own
npm run test:watch      # re-run on change
npm run test:coverage   # coverage/ (lcov + html)
npm run test:db:stop
```

Ports taken? Start the services on other ones and point the tests at them:

```bash
TEST_DB_PORT=5436 TEST_REDIS_PORT=6383 TEST_SMTP_PORT=1026 TEST_MAILPIT_PORT=8026 npm run test:db:start
DATABASE_URL=postgres://matcha:matcha@localhost:5436/matcha_test REDIS_URL=redis://localhost:6383 npm test
```

An optional git-ignored `.env.test` is loaded first. Never point `DATABASE_URL` at a database you
care about: `clearDatabase()` truncates every table.

## Layout

```
setup.ts           env defaults, silent console, closes every pool/client after each file
helpers/           app (Supertest), auth (users + tokens), database (truncate, raw queries),
                   social (users with gender/orientation/location/tags, notification polling)
routes/            one file per API area, including the /calls Socket.IO namespace
integration/       AsyncAPI contract checks
simple/, utils/    pure functions and the seeder
```

## Notes

- Files run one after another (`fileParallelism: false`): they share one database and call
  `clearDatabase()` in `beforeEach`.
- Long-lived resources register a closer with `src/utils/shutdown.ts`; `setup.ts` calls
  `shutdown()` after each file, so there is no `--forceExit`.
- Type-check the tests with `npm run typecheck`.
- Browser end-to-end tests live in [`../../e2e`](../../e2e).
