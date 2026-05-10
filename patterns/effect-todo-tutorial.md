# Tutorial: a todo app with Effect, OpenTelemetry, SQLite, and auth

Step-by-step guide for building a small but production-shaped feature in **this** repo. By the end you'll have:

- A login + logout flow backed by `nuxt-auth-utils` cookie sessions.
- CRUD for per-user todos persisted in SQLite via `@effect/sql`.
- Every workflow and SQL query traced with OpenTelemetry, exported to the terminal.
- All domain logic in `shared/` so it unit-tests with no Nuxt context (per [`effect-testing.md`](./effect-testing.md)).
- A polished UI built from `@nuxt/ui` v4 primitives (`UAuthForm`, `UForm`, `UCard`, `UEmpty`, `useToast`) instead of hand-rolled markup.

Time budget: ~45 minutes if you copy-paste, ~2 hours if you read the [`repos/effect/`](../repos/effect/) source as you go (recommended).

## Prerequisites

- You've read [`effect-testing.md`](./effect-testing.md). The patterns there (Layer-based mocking, `Schema.TaggedError`, `Effect.exit`) reappear here.
- Node 22+, pnpm 10, `vp` available globally.
- You're comfortable with the project layout in [`CLAUDE.md`](../CLAUDE.md).

## Architecture at a glance

```
Browser                                   Server (Nitro)
─────────                                 ───────────────────────────────
<page>                                    server/api/todos/*.ts
  ↓ uses                                    ↓ provides per-request UserSession
useTodos() / useAddTodo()                   ↓ calls
  ↓ $fetch                                appRuntime.runPromise(workflow)
                                            ↓
                                          shared/todo/workflows.ts
                                            ↓ depends on
                                          TodoRepo (Effect.Service)
                                            ↓ uses
                                          SqlClient (SqliteClient.layer)
                                            ↓
                                          ./data/app.db

OTel (WebSdk)         ← traceparent →     OTel (NodeSdk → ConsoleSpanExporter)
```

Three rules to keep straight:

1. **Domain code lives in `shared/`** — no Nuxt imports, no Nitro imports. Everything in `shared/` must be unit-testable with `Effect.runPromise` alone.
2. **`server/effect/` is the wiring layer.** It's where `ManagedRuntime` lives, where SQLite is opened, where OTel is started.
3. **The session is per-request, the runtime is per-process.** Don't rebuild the runtime per request (you'd reopen SQLite every time). Don't store the session globally (you'd leak across users).

---

## Step 1 — install dependencies

The tooling rule for this project is `vp` (see [`CLAUDE.md`](../CLAUDE.md)) — `vp` wraps pnpm and refuses to be bypassed.

```sh
vp add @effect/sql @effect/sql-sqlite-node @effect/platform @effect/platform-node @effect/experimental @effect/opentelemetry nuxt-auth-utils
vp add @opentelemetry/api @opentelemetry/sdk-trace-base @opentelemetry/sdk-trace-node @opentelemetry/sdk-trace-web @opentelemetry/exporter-trace-otlp-http
```

What each does:

- `@effect/sql` — dialect-agnostic query builder, `Model.Class`, `SqlSchema.*`, `Migrator`.
- `@effect/sql-sqlite-node` — SQLite driver (bundles `better-sqlite3`) + a Sqlite-specific migrator.
- `@effect/platform` + `@effect/platform-node` — `FileSystem`, `Path`, `CommandExecutor` (the migrator's filesystem loader needs them).
- `@effect/experimental` — peer of `sql-sqlite-node`.
- `@effect/opentelemetry` — `NodeSdk.layer` and `WebSdk.layer`.
- `@opentelemetry/*` — the actual exporters and SDK `effect/opentelemetry` adapts.
- `nuxt-auth-utils` — encrypted-cookie sessions for Nuxt.

You already have `effect@3.21.2` and `@effect/vitest@0.29.0` in [`package.json`](../package.json); leave them.

## Step 2 — configure auth and env

Add `nuxt-auth-utils` to your Nuxt modules. Open [`nuxt.config.ts`](../nuxt.config.ts) and add it to `modules`:

```ts
// nuxt.config.ts (only the relevant slice)
export default {
  modules: ['@nuxt/ui', 'nuxt-auth-utils'],
  // …rest unchanged
} satisfies NuxtConfig
```

Wrap the app in `<UApp />`. This is **required** for `useToast`, programmatic overlays (`useOverlay`), and the global toaster host — there is no separate `<UToaster />` to mount yourself. Update [`app/app.vue`](../app/app.vue):

```vue
<template>
  <UApp>
    <NuxtRouteAnnouncer />
    <NuxtPage />
  </UApp>
</template>
```

Create `.env` (or `.env.local`) at the project root:

```ini
NUXT_SESSION_PASSWORD=at-least-32-random-characters-please-change-me
TODO_DEMO_USER=alex@example.com
TODO_DEMO_PASSWORD=hunter2
DATABASE_URL=./data/app.db
```

Why a hard-coded demo user? It keeps the tutorial focused on Effect. Adding a real `users` table is the obvious next step — see "Where to go next" at the bottom.

Make sure `data/` exists and is git-ignored:

```sh
mkdir -p data
echo "data/" >> .gitignore
```

## Step 3 — model the domain

Everything in this section goes in `shared/` and is framework-free.

**Create [`shared/todo/model.ts`](../shared/todo/model.ts):**

```ts
import { Model } from '@effect/sql'
import { Schema } from 'effect'

export const TodoId = Schema.Int.pipe(Schema.brand('TodoId'))
export type TodoId = typeof TodoId.Type

export class Todo extends Model.Class<Todo>('Todo')({
  id: Model.Generated(TodoId),
  userId: Schema.NonEmptyTrimmedString,
  title: Schema.NonEmptyTrimmedString.pipe(Schema.maxLength(280)),
  completedAt: Model.FieldOption(Model.DateTimeFromDate),
  createdAt: Model.DateTimeInsertFromDate,
  updatedAt: Model.DateTimeUpdateFromDate,
}) {}

export class TodoNotFound extends Schema.TaggedError<TodoNotFound>()('TodoNotFound', {
  id: TodoId,
}) {}

export class TodoForbidden extends Schema.TaggedError<TodoForbidden>()('TodoForbidden', {
  id: TodoId,
}) {}
```

What `Model.Class` gives you for free (see [`repos/effect/packages/sql/src/Model.ts`](../repos/effect/packages/sql/src/Model.ts)):

- `Todo` — the **select** schema (every field, decoded from the DB row).
- `Todo.insert` — the **insert** schema, with `Generated` and update-only fields stripped out.
- `Todo.update` — the **update** schema, used by `repo.update`.
- `Todo.fields` — the field definitions (used by `Model.makeRepository`).

That separation is the whole point: `repo.insert` accepts only the columns you can actually write at insert time. The compiler stops you from passing `id` or `createdAt`.

**Create [`shared/auth/session.ts`](../shared/auth/session.ts):**

```ts
import { Context } from 'effect'

export class UserSession extends Context.Tag('app/UserSession')<
  UserSession,
  { readonly userId: string }
>() {}
```

This is a `Context.Tag`, **not** an `Effect.Service`. The difference matters:

- `Effect.Service` is for things with one implementation that's built once (a repo, a logger).
- `Context.Tag` is for ambient request-scoped data (the current user) that the request handler injects per-call.

Real-world reference: search the Effect repo for both patterns — they coexist and that's correct.

## Step 4 — implement the repository

The repository is an `Effect.Service`. It depends on `SqlClient` (resolved from the layer at runtime), and exposes both auto-generated CRUD (from `Model.makeRepository`) and one custom query (`listByUser`).

**Create [`shared/todo/repo.ts`](../shared/todo/repo.ts):**

```ts
import { Effect, Option, Schema } from 'effect'
import { Model, SqlClient, SqlSchema } from '@effect/sql'
import { Todo, TodoId, TodoNotFound } from './model'

export class TodoRepo extends Effect.Service<TodoRepo>()('app/TodoRepo', {
  effect: Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient

    const repo = yield* Model.makeRepository(Todo, {
      tableName: 'todos',
      idColumn: 'id',
      spanPrefix: 'TodoRepo',
    })

    const listByUser = SqlSchema.findAll({
      Request: Schema.String,
      Result: Todo,
      execute: userId => sql`SELECT * FROM todos WHERE user_id = ${userId} ORDER BY id DESC`,
    })

    const findByIdOrFail = (id: TodoId) =>
      repo.findById(id).pipe(
        Effect.flatMap(
          Option.match({
            onNone: () => Effect.fail(new TodoNotFound({ id })),
            onSome: Effect.succeed,
          }),
        ),
      )

    return {
      ...repo, // insert, update, delete, findById, insertVoid, updateVoid
      listByUser,
      findByIdOrFail,
    } as const
  }),
}) {}
```

Things to notice:

- `Model.makeRepository` already wraps each method in an `Effect.withSpan(\`${spanPrefix}.${method}\`)` (see [`repos/effect/packages/sql/src/Model.ts`](../repos/effect/packages/sql/src/Model.ts) lines 738, 753, 782, 800, 816, 831). You get traces for free.
- `repo.findById` returns `Option<Todo>` — Effect's repo deliberately doesn't throw for missing rows. We lift to a tagged error in `findByIdOrFail` so workflows can `Effect.catchTag('TodoNotFound', ...)`.
- `listByUser` uses `SqlSchema.findAll`, which encodes the input with the `Request` schema and decodes each row with the `Result` schema — type-safe end-to-end.
- The column name `user_id` in the SQL doesn't have to match `userId` in the model because `Model.Class` lets the DB layer use whatever convention you like. We'll match conventions in the migration.

> **Don't reach for `Effect.Service` if there's nothing to build.** A "service" with only data on it should be a `Context.Tag`. The session in step 3 is the canonical example.

## Step 5 — write the workflows

Workflows are the use cases — what the API actually exposes. They depend on `TodoRepo` and `UserSession`, and they're the right place to put authorization, span attributes, and orchestration.

**Create [`shared/todo/workflows.ts`](../shared/todo/workflows.ts):**

```ts
import { DateTime, Effect, Option } from 'effect'
import { TodoRepo } from './repo'
import { UserSession } from '~~/shared/auth/session'
import { TodoForbidden, TodoId } from './model'

export const listForUser = Effect.gen(function* () {
  const { userId } = yield* UserSession
  const repo = yield* TodoRepo
  return yield* repo.listByUser(userId)
}).pipe(Effect.withSpan('todo.listForUser', { kind: 'server' }))

export const createForUser = (input: { readonly title: string }) =>
  Effect.gen(function* () {
    const { userId } = yield* UserSession
    const repo = yield* TodoRepo
    return yield* repo.insert({
      userId,
      title: input.title,
      completedAt: Option.none(),
    })
  }).pipe(
    Effect.withSpan('todo.createForUser', {
      kind: 'server',
      attributes: { 'app.todo.title': input.title },
    }),
  )

const assertOwner = (todo: { readonly userId: string }, id: TodoId) =>
  Effect.gen(function* () {
    const { userId } = yield* UserSession
    if (todo.userId !== userId) yield* Effect.fail(new TodoForbidden({ id }))
  })

export const completeForUser = (id: TodoId) =>
  Effect.gen(function* () {
    const repo = yield* TodoRepo
    const todo = yield* repo.findByIdOrFail(id)
    yield* assertOwner(todo, id)
    const now = yield* DateTime.now
    return yield* repo.update({ ...todo, completedAt: Option.some(now) })
  }).pipe(
    Effect.withSpan('todo.completeForUser', {
      kind: 'server',
      attributes: { 'app.todo.id': id },
      captureStackTrace: false,
    }),
  )

export const deleteForUser = (id: TodoId) =>
  Effect.gen(function* () {
    const repo = yield* TodoRepo
    const todo = yield* repo.findByIdOrFail(id)
    yield* assertOwner(todo, id)
    yield* repo.delete(id)
  }).pipe(
    Effect.withSpan('todo.deleteForUser', {
      kind: 'server',
      attributes: { 'app.todo.id': id },
      captureStackTrace: false,
    }),
  )
```

Things to notice:

- The workflow span (`todo.completeForUser`) wraps the repo span (`TodoRepo.findById`, `TodoRepo.update`). One trace, three spans.
- `DateTime.now` returns an `Effect` — we use it instead of `new Date()` because that makes time mockable with `TestClock` (see [`effect-testing.md`](./effect-testing.md) Pattern D).
- Authorization is one place (`assertOwner`), not sprinkled. If the rule changes ("admins can edit any todo"), there's exactly one site to update.
- We mark hot-path spans with `captureStackTrace: false`. Stack capture is OTel's biggest cost; reserve it for spans you actually need stacks for.

## Step 6 — write the migration

`@effect/sql` migrations are **TypeScript files**, not raw SQL. Each file exports an Effect that runs against the `SqlClient`. The migrator picks them up by filename pattern: `${id}_${name}.ts` (see [`repos/effect/packages/sql/src/Migrator/FileSystem.ts`](../repos/effect/packages/sql/src/Migrator/FileSystem.ts) line 20).

**Create [`server/database/migrations/0001_create_todos.ts`](../server/database/migrations/0001_create_todos.ts):**

```ts
import { SqlClient } from '@effect/sql'
import { Effect } from 'effect'

export default Effect.flatMap(
  SqlClient.SqlClient,
  sql => sql`
    CREATE TABLE todos (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id      TEXT    NOT NULL,
      title        TEXT    NOT NULL,
      completed_at TEXT,
      created_at   TEXT    NOT NULL,
      updated_at   TEXT    NOT NULL
    );
    CREATE INDEX idx_todos_user_id ON todos (user_id);
  `,
)
```

The migrator records applied migrations in a `effect_sql_migrations` table — re-running is safe.

## Step 7 — wire the runtime

This is the file that opens SQLite, starts OpenTelemetry, runs migrations on boot, and gives the rest of the server a single `runPromise` to call.

**Create [`server/effect/runtime.ts`](../server/effect/runtime.ts):**

```ts
import { fileURLToPath } from 'node:url'
import { Layer, ManagedRuntime } from 'effect'
import { NodeSdk } from '@effect/opentelemetry'
import { NodeContext } from '@effect/platform-node'
import { SqliteClient, SqliteMigrator } from '@effect/sql-sqlite-node'
import { BatchSpanProcessor, ConsoleSpanExporter } from '@opentelemetry/sdk-trace-base'
import { TodoRepo } from '~~/shared/todo/repo'

const SqlLive = SqliteClient.layer({
  filename: process.env.DATABASE_URL ?? './data/app.db',
})

const MigratorLive = SqliteMigrator.layer({
  loader: SqliteMigrator.fromFileSystem(
    fileURLToPath(new URL('../database/migrations', import.meta.url)),
  ),
}).pipe(Layer.provide([SqlLive, NodeContext.layer]))

const TracingLive = NodeSdk.layer(() => ({
  resource: { serviceName: 'nuxtBla', serviceVersion: '0.1.0' },
  spanProcessor: new BatchSpanProcessor(new ConsoleSpanExporter()),
}))

export const AppLayer = Layer.mergeAll(TodoRepo.Default, MigratorLive, TracingLive).pipe(
  Layer.provideMerge(SqlLive),
)

export const appRuntime = ManagedRuntime.make(AppLayer)
```

Wiring rules of thumb:

- `TodoRepo.Default` is auto-generated by `Effect.Service` — it's a `Layer<TodoRepo, never, SqlClient>`.
- `MigratorLive` needs `SqlClient | NodeContext` (the FS loader needs `FileSystem | Path | CommandExecutor` — `NodeContext.layer` provides all three; see [`repos/effect/packages/platform-node/src/NodeContext.ts`](../repos/effect/packages/platform-node/src/NodeContext.ts)).
- `Layer.provideMerge(SqlLive)` provides `SqlClient` to everything in the merge **and** keeps it visible for downstream consumers (per-request handlers will need it too if you ever do raw SQL there).

We use `ConsoleSpanExporter` so traces print to your terminal during dev — no extra infrastructure. Swap to `OTLPTraceExporter` when you have a collector running.

## Step 8 — the server-side OTel boot hook

Even with `TracingLive` in the layer, OTel only starts when an Effect that needs a `Tracer` runs. To capture traces from the very first request, kick the runtime once at boot.

**Create [`server/plugins/effect.ts`](../server/plugins/effect.ts):**

```ts
import { Effect } from 'effect'
import { appRuntime } from '~~/server/effect/runtime'

export default defineNitroPlugin(async nitro => {
  await appRuntime.runPromise(Effect.logInfo('effect runtime ready'))

  nitro.hooks.hook('close', async () => {
    await appRuntime.dispose()
  })
})
```

`appRuntime.dispose()` flushes pending spans and closes the SQLite pool. Without it, the last few traces of each run are lost.

## Step 9 — API routes

Each route is a thin Nitro handler that:

1. Loads the session.
2. Builds a per-request `UserSession` layer.
3. Calls `appRuntime.runPromise(workflow.pipe(Effect.provide(SessionLive)))`.

**Create [`server/api/auth/login.post.ts`](../server/api/auth/login.post.ts):**

```ts
import { z } from 'zod'

const Body = z.object({ email: z.string().email(), password: z.string().min(1) })

export default defineEventHandler(async event => {
  const { email, password } = Body.parse(await readBody(event))

  if (email !== process.env.TODO_DEMO_USER || password !== process.env.TODO_DEMO_PASSWORD) {
    throw createError({ statusCode: 401, statusMessage: 'invalid credentials' })
  }

  await setUserSession(event, { user: { id: email } })
  return { ok: true }
})
```

> **Don't introduce a new validator if you don't have one** — this repo already uses `effect/Schema`. If you'd prefer, replace the `zod` import with `Schema.decodeUnknownSync(Schema.Struct({...}))`. The tutorial uses `zod` only because it's a one-line example; in real code stick with `Schema`.

**Create [`server/api/auth/logout.post.ts`](../server/api/auth/logout.post.ts):**

```ts
export default defineEventHandler(async event => {
  await clearUserSession(event)
  return { ok: true }
})
```

**Create [`server/api/todos/index.get.ts`](../server/api/todos/index.get.ts):**

```ts
import { Effect, Layer } from 'effect'
import { listForUser } from '~~/shared/todo/workflows'
import { UserSession } from '~~/shared/auth/session'
import { appRuntime } from '~~/server/effect/runtime'

export default defineEventHandler(async event => {
  const session = await requireUserSession(event)
  const SessionLive = Layer.succeed(UserSession, { userId: session.user.id })

  return appRuntime.runPromise(
    listForUser.pipe(
      Effect.provide(SessionLive),
      Effect.withSpan('http.GET /api/todos', {
        kind: 'server',
        attributes: { 'app.user.id': session.user.id },
      }),
    ),
  )
})
```

**Create [`server/api/todos/index.post.ts`](../server/api/todos/index.post.ts):**

```ts
import { Effect, Layer, Schema } from 'effect'
import { createForUser } from '~~/shared/todo/workflows'
import { UserSession } from '~~/shared/auth/session'
import { appRuntime } from '~~/server/effect/runtime'

const Body = Schema.Struct({
  title: Schema.NonEmptyTrimmedString.pipe(Schema.maxLength(280)),
})

export default defineEventHandler(async event => {
  const session = await requireUserSession(event)
  const body = Schema.decodeUnknownSync(Body)(await readBody(event))
  const SessionLive = Layer.succeed(UserSession, { userId: session.user.id })

  return appRuntime.runPromise(createForUser(body).pipe(Effect.provide(SessionLive)))
})
```

**Create [`server/api/todos/[id].patch.ts`](../server/api/todos/[id].patch.ts):**

```ts
import { Effect, Exit, Layer, Schema } from 'effect'
import { completeForUser } from '~~/shared/todo/workflows'
import { TodoId } from '~~/shared/todo/model'
import { UserSession } from '~~/shared/auth/session'
import { appRuntime } from '~~/server/effect/runtime'

export default defineEventHandler(async event => {
  const session = await requireUserSession(event)
  const id = Schema.decodeUnknownSync(TodoId)(Number(getRouterParam(event, 'id')))
  const SessionLive = Layer.succeed(UserSession, { userId: session.user.id })

  const exit = await appRuntime.runPromiseExit(
    completeForUser(id).pipe(Effect.provide(SessionLive)),
  )
  return Exit.match(exit, {
    onSuccess: todo => todo,
    onFailure: cause => {
      const fail = cause.toJSON() as { _tag?: string; _id?: string }
      if (fail._tag === 'TodoNotFound') throw createError({ statusCode: 404 })
      if (fail._tag === 'TodoForbidden') throw createError({ statusCode: 403 })
      throw createError({ statusCode: 500, data: fail })
    },
  })
})
```

This is the canonical "tagged-error → HTTP status" mapping. Every workflow's failure channel is a discriminated union, so the route handler matches on the tag. If you add a new tagged error, the compiler tells you which routes need to handle it.

**Create [`server/api/todos/[id].delete.ts`](../server/api/todos/[id].delete.ts)** — same shape as PATCH but calling `deleteForUser`. Left as an exercise; the diff is two identifier swaps.

## Step 10 — browser-side OpenTelemetry

**Create [`app/plugins/otel.client.ts`](../app/plugins/otel.client.ts):**

```ts
import { Effect, Layer } from 'effect'
import { WebSdk } from '@effect/opentelemetry'
import { BatchSpanProcessor, ConsoleSpanExporter } from '@opentelemetry/sdk-trace-base'

export default defineNuxtPlugin(() => {
  const live = WebSdk.layer(() => ({
    resource: { serviceName: 'nuxtBla-web' },
    spanProcessor: new BatchSpanProcessor(new ConsoleSpanExporter()),
  }))
  Effect.runFork(Layer.launch(live))
})
```

`Layer.launch` keeps the layer alive for the lifetime of the page — that's what you want for browser tracing. The console exporter prints spans to the browser dev tools.

> **Distributed traces (browser → server) need `traceparent` propagation.** With `$fetch` it's manual; with `@effect/platform/HttpClient` it's automatic. Skip this for the tutorial — you'll see two separate traces for now, which is enough to verify telemetry is wired.

## Step 11 — Vue layer with Nuxt UI

We lean on `@nuxt/ui` v4 here for two reasons: it gives us accessibility, dark mode, and validation wiring for free; and it keeps `<script setup>` focused on data flow instead of markup. The components used in this step:

| Concern                       | Component / composable                                                                                                                                                                                                                            |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Login page shell + submit btn | [`UAuthForm`](../repos/ui/src/runtime/components/AuthForm.vue) inside [`UPageCard`](../repos/ui/src/runtime/components/PageCard.vue)                                                                                                              |
| Add-todo input + submit       | [`UForm`](../repos/ui/src/runtime/components/Form.vue) + [`UFormField`](../repos/ui/src/runtime/components/FormField.vue) + [`UInput`](../repos/ui/src/runtime/components/Input.vue) + [`UButton`](../repos/ui/src/runtime/components/Button.vue) |
| Empty state                   | [`UEmpty`](../repos/ui/src/runtime/components/Empty.vue)                                                                                                                                                                                          |
| Container + header            | [`UCard`](../repos/ui/src/runtime/components/Card.vue)                                                                                                                                                                                            |
| Toggle done                   | [`UCheckbox`](../repos/ui/src/runtime/components/Checkbox.vue)                                                                                                                                                                                    |
| Success / error feedback      | [`useToast`](../repos/ui/src/runtime/composables/useToast.ts) (needs `<UApp />` from Step 2)                                                                                                                                                      |
| Loading button states         | `UButton` with `loading-auto` (auto-tracks the submit promise)                                                                                                                                                                                    |

### Bridging effect/Schema to `UForm.validate`

`UForm`'s `schema` prop only accepts libraries with [Standard Schema](https://github.com/standard-schema/standard-schema) integration (Valibot, Zod, Yup, Joi, Superstruct). Effect's `Schema` is not on that list. For this repo, use the `validate` prop, which takes a function returning `FormError[]` (`{ name?: string; message: string }[]`). `ParseResult.ArrayFormatter` already returns issues in that shape — one `.map` away.

**Create [`shared/effect/form.ts`](../shared/effect/form.ts):**

```ts
import type { FormError } from '@nuxt/ui'
import { Either, ParseResult, Schema } from 'effect'

export const validateWithSchema =
  <A, I>(schema: Schema.Schema<A, I>) =>
  (state: unknown): FormError[] => {
    const result = Schema.decodeUnknownEither(schema, { errors: 'all' })(state)
    return Either.match(result, {
      onLeft: error =>
        ParseResult.ArrayFormatter.formatErrorSync(error).map(issue => ({
          name: issue.path.join('.'),
          message: issue.message,
        })),
      onRight: () => [],
    })
  }
```

This stays in `shared/` — it's pure, framework-free, and unit-testable per [`effect-testing.md`](./effect-testing.md).

### Files

**Create [`app/middleware/auth.ts`](../app/middleware/auth.ts):**

```ts
export default defineNuxtRouteMiddleware(() => {
  const { loggedIn } = useUserSession()
  if (!loggedIn.value) return navigateTo('/login')
})
```

**Create [`app/pages/login.vue`](../app/pages/login.vue):**

```vue
<script setup lang="ts">
import { Schema } from 'effect'
import type { FormSubmitEvent } from '@nuxt/ui'
import { validateWithSchema } from '~~/shared/effect/form'

const Login = Schema.Struct({
  email: Schema.NonEmptyTrimmedString.pipe(Schema.pattern(/.+@.+\..+/)),
  password: Schema.NonEmptyTrimmedString,
})
type LoginInput = typeof Login.Type

const { fetch: refreshSession } = useUserSession()
const toast = useToast()

const fields = [
  {
    name: 'email',
    type: 'email' as const,
    label: 'Email',
    placeholder: 'you@example.com',
    required: true,
  },
  { name: 'password', type: 'password' as const, label: 'Password', required: true },
]

const onSubmit = async (event: FormSubmitEvent<LoginInput>) => {
  try {
    await $fetch('/api/auth/login', { method: 'POST', body: event.data })
    await refreshSession()
    await navigateTo('/')
  } catch (e) {
    toast.add({
      title: 'Sign-in failed',
      description: e instanceof Error ? e.message : 'unknown error',
      color: 'error',
      icon: 'i-lucide-x',
    })
  }
}
</script>

<template>
  <UPageCard
    title="Sign in"
    description="Use the demo credentials from your .env"
    icon="i-lucide-log-in"
    class="max-w-md mx-auto mt-16"
  >
    <UAuthForm
      :fields="fields"
      :validate="validateWithSchema(Login)"
      :submit="{ label: 'Sign in', loadingAuto: true, block: true }"
      @submit="onSubmit"
    />
  </UPageCard>
</template>
```

**Create [`app/pages/index.vue`](../app/pages/index.vue):**

```vue
<script setup lang="ts">
import { Schema } from 'effect'
import type { FormSubmitEvent } from '@nuxt/ui'
import { validateWithSchema } from '~~/shared/effect/form'

definePageMeta({ middleware: ['auth'] })

interface TodoDto {
  id: number
  title: string
  completedAt: string | null
}

const NewTodo = Schema.Struct({
  title: Schema.NonEmptyTrimmedString.pipe(Schema.maxLength(280)),
})
type NewTodo = typeof NewTodo.Type

const toast = useToast()
const { data: todos, refresh } = await useFetch<TodoDto[]>('/api/todos', { default: () => [] })
const state = reactive<Partial<NewTodo>>({ title: '' })

const add = async (event: FormSubmitEvent<NewTodo>) => {
  await $fetch('/api/todos', { method: 'POST', body: event.data })
  state.title = ''
  await refresh()
  toast.add({ title: 'Todo added', icon: 'i-lucide-check', color: 'success' })
}

const complete = async (id: number) => {
  await $fetch(`/api/todos/${id}`, { method: 'PATCH' })
  await refresh()
}
</script>

<template>
  <UCard
    title="Your todos"
    description="One trace per request, traced end-to-end."
    class="max-w-xl mx-auto mt-12"
  >
    <UForm
      :state="state"
      :validate="validateWithSchema(NewTodo)"
      class="flex gap-2 mb-4"
      @submit="add"
    >
      <UFormField name="title" class="flex-1">
        <UInput v-model="state.title" placeholder="add a todo" class="w-full" />
      </UFormField>
      <UButton type="submit" icon="i-lucide-plus" label="Add" loading-auto />
    </UForm>

    <UEmpty
      v-if="(todos ?? []).length === 0"
      icon="i-lucide-list-todo"
      title="No todos yet"
      description="Add your first task above."
    />

    <ul v-else class="space-y-2">
      <li v-for="todo in todos" :key="todo.id" class="flex items-center gap-2">
        <UCheckbox
          :model-value="!!todo.completedAt"
          :disabled="!!todo.completedAt"
          @update:model-value="complete(todo.id)"
        />
        <span :class="{ 'line-through opacity-60': todo.completedAt }">{{ todo.title }}</span>
      </li>
    </ul>
  </UCard>
</template>
```

Things to notice:

- **No manual `pending` ref.** `loading-auto` on `UButton` (and `loadingAuto: true` on `UAuthForm`'s `submit` prop) toggles the spinner while the submit promise is in flight. One less piece of state to forget to reset on error.
- **`UFormField name="title"` is the wire** between the schema and the visible error. `validateWithSchema` returns `{ name: 'title', message: '...' }`; `UForm` routes that to the matching `UFormField`. Field names must match the schema keys exactly (use dot notation for nested).
- **Toasts replace the `<p class="text-red-500">` pattern.** They're SSR-safe, max 5 visible at a time, and don't require any layout plumbing because `<UApp />` provides the host. Use `color: 'success' | 'error'` plus a `lucide` icon for consistent feedback.
- **`UAuthForm` derives its state from `fields`** — no `ref('')` per input, no manual `<UInput v-model>` wiring. Field shape: `{ name, type, label, placeholder?, required?, ... }`. `type` accepts `'email' | 'password' | 'text' | 'checkbox' | 'select' | 'otp'` and any other `<input type>`.
- **The Vue layer stays vanilla Effect-free.** We use `effect/Schema` for input validation only (because we already know it from server code) — no `Effect.runPromise` in components. The `effect` runtime stays out of the client bundle's hot path; only `Schema` ships, which tree-shakes to a few kB.

> **Don't reach for `UForm`'s `schema` prop with effect/Schema.** It's typed against Standard Schema and effect/Schema doesn't implement that interface. Use `validate` (as above) and you get the same UX with no shim.

## Step 12 — tests

Follow [`effect-testing.md`](./effect-testing.md). The workflows are pure Effect with two requirements (`TodoRepo`, `UserSession`), so they're a `test/unit/` job — no Nuxt context, no SQLite, no migrations.

**Create [`test/unit/todo-workflows.test.ts`](../test/unit/todo-workflows.test.ts):**

```ts
import { Effect, Exit, Layer, Option } from 'effect'
import { describe, expect, it } from 'vitest'
import { TodoRepo } from '~~/shared/todo/repo'
import { UserSession } from '~~/shared/auth/session'
import { completeForUser, createForUser, listForUser } from '~~/shared/todo/workflows'
import { Todo, TodoForbidden, TodoId } from '~~/shared/todo/model'

const stubTodo = (overrides: Partial<Todo> = {}): Todo =>
  ({
    id: TodoId.make(1),
    userId: 'alex',
    title: 'write tutorial',
    completedAt: Option.none(),
    createdAt: new Date('2026-01-01') as never,
    updatedAt: new Date('2026-01-01') as never,
    ...overrides,
  }) as Todo

const fakeRepo = (overrides: Partial<TodoRepo['Type']> = {}) =>
  Layer.succeed(TodoRepo, {
    insert: input => Effect.succeed(stubTodo({ ...input, id: TodoId.make(2) })),
    update: input => Effect.succeed(stubTodo(input)),
    findByIdOrFail: id => Effect.succeed(stubTodo({ id })),
    listByUser: () => Effect.succeed([stubTodo()]),
    insertVoid: () => Effect.void,
    updateVoid: () => Effect.void,
    findById: () => Effect.succeed(Option.some(stubTodo())),
    delete: () => Effect.void,
    ...overrides,
  } as unknown as TodoRepo['Type'])

const session = (userId = 'alex') => Layer.succeed(UserSession, { userId })

describe('todo workflows', () => {
  it('listForUser returns the repo result', async () => {
    const result = await Effect.runPromise(
      listForUser.pipe(Effect.provide(Layer.merge(fakeRepo(), session()))),
    )
    expect(result).toHaveLength(1)
  })

  it('createForUser passes the session userId through', async () => {
    let captured: { userId: string } | null = null
    const repo = fakeRepo({
      insert: input => {
        captured = { userId: input.userId }
        return Effect.succeed(stubTodo({ ...input, id: TodoId.make(99) }))
      },
    })
    await Effect.runPromise(
      createForUser({ title: 'hi' }).pipe(Effect.provide(Layer.merge(repo, session('zoe')))),
    )
    expect(captured).toStrictEqual({ userId: 'zoe' })
  })

  it("completeForUser refuses to mutate another user's todo", async () => {
    const repo = fakeRepo({
      findByIdOrFail: id => Effect.succeed(stubTodo({ id, userId: 'someone-else' })),
    })
    const exit = await Effect.runPromise(
      Effect.exit(
        completeForUser(TodoId.make(1)).pipe(Effect.provide(Layer.merge(repo, session('alex')))),
      ),
    )
    expect(Exit.isFailure(exit)).toBe(true)
  })
})
```

The point: zero infrastructure. No SQLite, no Nuxt, no OTel. The workflow only knows `TodoRepo` + `UserSession`, and tests inject fakes for both — exactly Pattern C from [`effect-testing.md`](./effect-testing.md).

For the SQL layer itself, write **integration tests** that boot a real in-memory SQLite (`SqliteClient.layer({ filename: ':memory:' })`) — those go in `test/nuxt/` so they have access to the file system for migrations. Don't mock SQL.

## Step 13 — run it

```sh
vp check         # type-check, lint, format
vp test --project unit
pnpm dev
```

Open http://localhost:3000. You'll be redirected to `/login`, sign in with `TODO_DEMO_USER` / `TODO_DEMO_PASSWORD`, add a todo, complete it. The terminal running `pnpm dev` should be printing OpenTelemetry spans like:

```
{
  traceId: '...',
  parentId: '...',
  name: 'TodoRepo.insert',
  kind: 0,
  attributes: { insert: { userId: 'alex@example.com', title: 'write tutorial', ... } },
  ...
}
{
  traceId: '...',           // same trace id
  name: 'todo.createForUser',
  kind: 1,
  ...
}
{
  traceId: '...',           // same trace id
  name: 'http.POST /api/todos',
  kind: 1,
  attributes: { 'app.user.id': 'alex@example.com' },
  ...
}
```

Three nested spans, one trace. That's the payoff of `Effect.withSpan` + `Model.makeRepository`'s automatic instrumentation — you didn't write a single OTel API call, but every layer is observable.

## Common pitfalls

- **"Service not found: SqlClient"** at runtime → `TodoRepo.Default` was provided into a layer that didn't have `SqlClient` upstream. Trace your `Layer.provide` chain in `runtime.ts`. The rule: every `Effect.Service` resolves its dependencies from the layer it's provided **into**, so `SqlLive` must be visible at that level.
- **Migrations don't run** → check the file naming. The loader matches `^(\d+)_([^.]+)\.(js|ts)$` (see [`Migrator/FileSystem.ts:20`](../repos/effect/packages/sql/src/Migrator/FileSystem.ts)). `0001_create_todos.ts` works; `001-create-todos.ts` doesn't.
- **`No fiber clock` errors in tests** → you're using `DateTime.now` in the workflow but didn't provide `TestContext.TestContext` to the test. See [`effect-testing.md`](./effect-testing.md) Pattern D, or replace `DateTime.now` with `Effect.sync(() => new Date())` if you don't care about test-time determinism.
- **Spans show up as kind=`internal`** → you forgot `kind: 'server'` (workflow) or `kind: 'client'` (DB) on `Effect.withSpan`. Defaults to internal; always set it explicitly for top-level spans.
- **`requireUserSession` redirects with no body** → that's `nuxt-auth-utils` working as intended. Don't catch it — let the 401 propagate to the client where the auth middleware redirects to `/login`.
- **You're tempted to put Effect logic in a Vue component** → push it into `shared/` first. The component should call a composable or `$fetch`. The `effect` bundle is ~50–80 kB gzipped on the client; you don't want it imported by every page that touches a todo.

## Where to go next

In rough order of value:

1. **Replace the env-var demo user with a real `users` table.** Add a `User` model (same shape as `Todo`), a `password_hash` column, a `signup` workflow with `Effect.tryPromise` around `bcrypt.hash`, and a `login` workflow that fetches by email and verifies the hash.
2. **Wire `traceparent` propagation** so browser → server traces stitch into one. Cheapest path: switch `$fetch` calls to `@effect/platform/HttpClient`, which sets the header automatically.
3. **Swap `ConsoleSpanExporter` for OTLP** pointed at a local Jaeger or [Hyperdx](https://www.hyperdx.io/) collector. One line change in `runtime.ts` and `otel.client.ts`.
4. **Add real-time updates with SSE** using `@effect/platform/HttpServerResponse.stream` + `Effect.Stream` from a `PubSub`. The Effect repo's [`SqlEventLogServer`](../repos/effect/packages/sql/src/SqlEventLogServer.ts) is a worked reference.
5. **Cache `listByUser` per request** with `RequestResolver` + `Model.makeDataLoaders` — relevant once you have a list page that loads todos for many users at once.

Each of these is a small, independent change because the architecture put the seams in the right places: the domain doesn't know about HTTP, the HTTP layer doesn't know about SQL, and the runtime doesn't know about the domain. That's what Effect's `Layer` system is buying you.
