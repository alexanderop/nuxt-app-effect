# Testing code that uses Effect

How to test Effect code in **this** project, using the toolchain we actually have.

The canonical, runnable companion to this doc is
[`test/unit/effect-patterns.test.ts`](../test/unit/effect-patterns.test.ts).
Every section below points at a `describe` block in that file. Keep them in sync.

## TL;DR

- Use **`@effect/vitest`** (`import { describe, it, expect } from '@effect/vitest'`)
  for the `it.effect` / `it.layer` / `it.scoped` runners — they handle
  `Effect.runPromise` and `TestContext` for you.
- Plain vitest still works when the test body has no Effect to run (e.g.
  `Schema.decodeUnknownEither` returning an `Either`).
- Inject services with `Effect.provide(Layer.succeed(Tag, mock))` or pass
  the layer to `it.layer(MyLayer)(name, (it) => …)`.
- For time-based code, prefer `it.effect` + `TestClock.adjust(...)` —
  `it.effect` provides `TestContext.TestContext` automatically.
- For failures, use `Effect.exit` and `Exit.isFailure` / `Exit.match`.
- For `Schema` decoding, use `Schema.decodeUnknownEither` and assert on the
  `Either` directly — no runner needed.

## `@effect/vitest` setup notes

`@effect/vitest` peer-depends on `vitest@^3.2.0`. This project uses the Vite+
vitest shim (`vitest: npm:@voidzero-dev/vite-plus-test@0.1.20`), which
satisfies the API surface that `@effect/vitest` actually imports
(`describe` / `it` / `expect` / `beforeAll` / `afterAll` / `SuiteCollector` /
`TestContext` / `TestOptions`).

Two things make this work:

1. The pnpm `overrides` in
   [`pnpm-workspace.yaml`](../pnpm-workspace.yaml) pin transitive `vitest`
   resolutions to the same shim version as the direct devDep — otherwise
   `@effect/vitest` and the runner load **different module copies of vitest**
   and `describe()` throws `Cannot read properties of undefined (reading
'config')`. If you bump `vite-plus-test`, bump the override to match.
2. The peer-dep warning at install is expected and shared with several other
   packages (`@vitest/coverage-v8`, `@nuxt/test-utils`, etc.) — the override
   handles resolution.

Probe test:
[`test/unit/effect-vitest.test.ts`](../test/unit/effect-vitest.test.ts) —
keep at least one passing test there to catch regressions if the shim moves
out of sync with `@effect/vitest`.

## Where tests live

Same rules as [`docs/testing-guide.md`](../docs/testing-guide.md) and
[`AGENTS.md`](../AGENTS.md):

- Pure Effect logic (no DOM, no Nuxt context) → `test/unit/`, `node` env.
- Effect inside a Nuxt component / composable / server route → `test/nuxt/`,
  `nuxt` env.
- Multi-step user flow → `test/e2e/`.

If you find yourself mocking `useRuntimeConfig` to test an Effect, you're at
the wrong layer — push the Effect logic into `shared/` and unit-test it.

---

## Pattern A — synchronous Effect

`describe('Pattern A: synchronous Effect', …)` —
[`test/unit/effect-patterns.test.ts`](../test/unit/effect-patterns.test.ts).

For an Effect that has no async work and no required services,
`Effect.runSync` is the simplest runner:

```ts
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

const double = (n: number) => Effect.sync(() => n * 2)

it('runs a sync effect', () => {
  expect(Effect.runSync(double(21))).toBe(42)
})
```

Use `runSync` only when the Effect is genuinely synchronous and has no
unsatisfied requirements (`R = never`). Anything else throws at runtime.

## Pattern B — asynchronous Effect

`describe('Pattern B: asynchronous Effect', …)`.

```ts
const fetchGreeting = (name: string) => Effect.promise(() => Promise.resolve(`hello, ${name}`))

it('awaits an async effect', async () => {
  const result = await Effect.runPromise(fetchGreeting('Ada'))
  expect(result).toBe('hello, Ada')
})
```

`Effect.runPromise` returns a `Promise` that resolves with the success value or
rejects with a `FiberFailure`. If you need to assert on a typed failure
without throwing, use `Effect.exit` (Pattern E).

## Pattern C — service mocking via Layer

`describe('Pattern C: service mocking via Layer', …)`.

When code under test depends on a `Context.Tag`, the test provides a fake
implementation as a `Layer.succeed`:

```ts
import { Context, Effect, Layer } from 'effect'

interface Clock {
  readonly now: Effect.Effect<number>
}
const Clock = Context.GenericTag<Clock>('app/Clock')

const program = Effect.gen(function* () {
  const clock = yield* Clock
  const now = yield* clock.now
  return `t=${now}`
})

it('provides a fake Clock layer', async () => {
  const FakeClock = Layer.succeed(Clock, { now: Effect.succeed(1000) })
  const result = await Effect.runPromise(program.pipe(Effect.provide(FakeClock)))
  expect(result).toBe('t=1000')
})
```

For more elaborate fakes (e.g. one that constructs from another service),
use `Layer.effect(Tag, …)`. The Effect repo has worked examples in
[`repos/effect/packages/vitest/test/index.test.ts`](../repos/effect/packages/vitest/test/index.test.ts)
(lines 89–123) — they use `it.effect`, but the layer construction itself is
identical with plain vitest.

## Pattern D — time-based code with TestClock

`describe('Pattern D: TestClock', …)`.

For Effects that use `Effect.sleep`, `Schedule`, or `DateTime.now`, never
actually wait — provide `TestContext.TestContext` and advance time with
`TestClock.adjust`:

```ts
import { Effect, TestClock, TestContext } from 'effect'

const program = Effect.gen(function* () {
  const fiber = yield* Effect.fork(Effect.sleep('1 hour'))
  yield* TestClock.adjust('1 hour')
  yield* fiber.await
  return 'done'
})

it('fast-forwards Effect.sleep without waiting', async () => {
  const result = await Effect.runPromise(program.pipe(Effect.provide(TestContext.TestContext)))
  expect(result).toBe('done')
})
```

`TestContext.TestContext` is a `Layer` that bundles `TestClock`,
`TestAnnotations`, `TestSized`, etc. — see
[`repos/effect/packages/effect/src/TestContext.ts`](../repos/effect/packages/effect/src/TestContext.ts).
You don't get this auto-injected the way `it.effect` would inject it; provide
it explicitly per-test.

## Pattern E — failure-path assertions

`describe('Pattern E: failure assertions', …)`.

Don't let `Effect.runPromise` throw and then catch — convert to an `Exit` and
assert structurally:

```ts
import { Effect, Exit, Schema } from 'effect'

class NotFound extends Schema.TaggedError<NotFound>()('NotFound', {
  id: Schema.Number,
}) {}

const findUser = (id: number) =>
  id === 1 ? Effect.succeed({ id }) : Effect.fail(new NotFound({ id }))

it('asserts a typed failure', async () => {
  const exit = await Effect.runPromise(Effect.exit(findUser(99)))
  expect(Exit.isFailure(exit)).toBe(true)
})

it('asserts the success path', async () => {
  const exit = await Effect.runPromise(Effect.exit(findUser(1)))
  expect(exit).toStrictEqual(Exit.succeed({ id: 1 }))
})
```

`Effect.exit` traps the failure and returns it as data. Use `Exit.match` or
`Exit.isFailure` / `Exit.isSuccess` for branching. The Effect repo's
`Deferred.test.ts` is the canonical reference for this shape:
[`repos/effect/packages/effect/test/Deferred.test.ts`](../repos/effect/packages/effect/test/Deferred.test.ts).

## Pattern F — Schema decoding

`describe('Pattern F: Schema decoding via Either', …)`.

`Schema.decodeUnknownEither` returns an `Either` synchronously — no runner,
no async. Assert on the `Either` directly:

```ts
import { Either, Schema } from 'effect'

const Email = Schema.String.pipe(Schema.pattern(/^[^\s@]+@[^\s@][^\s.@]*\.[^\s@]+$/))

it('decodes a valid value', () => {
  const result = Schema.decodeUnknownEither(Email)('ada@example.com')
  expect(result).toStrictEqual(Either.right('ada@example.com'))
})

it('rejects an invalid value', () => {
  const result = Schema.decodeUnknownEither(Email)('not-an-email')
  expect(Either.isLeft(result)).toBe(true)
})
```

For a real example in this repo see
[`shared/schemas/user.ts`](../shared/schemas/user.ts) +
[`test/unit/user-schema.test.ts`](../test/unit/user-schema.test.ts).

You only need `Schema.decodeUnknown` (the Effect-returning variant) when the
schema includes async transformations. Most validation code does not — stick
with `decodeUnknownEither`.

---

## What to skip

- **`Effect.runSync` on async effects** — throws. Use `runPromise`.
- **Conditional `expect` inside `if (Either.isRight(...))`** — fails our
  `no-conditional-expect` lint. Assert on the whole `Either` /
  `Exit` value with `toStrictEqual` instead.
- **`Effect.gen` for trivial one-liners** — `Effect.sync(() => …)` or
  `Effect.map` is shorter and reads better.
- **Building a `Layer` per test when one is shared** — hoist into
  `describe`-level `const` and reuse.

## Reference: Effect's own test suite

The vendored Effect source is the source of truth for "is this idiomatic?".
Useful entry points:

- [`repos/effect/packages/vitest/src/index.ts`](../repos/effect/packages/vitest/src/index.ts) — `it.effect` API surface (so you know what you're _not_ using)
- [`repos/effect/packages/effect/test/TestClock.test.ts`](../repos/effect/packages/effect/test/TestClock.test.ts) — TestClock examples
- [`repos/effect/packages/effect/test/Deferred.test.ts`](../repos/effect/packages/effect/test/Deferred.test.ts) — `Effect.exit` + `Exit.isFailure`
- [`repos/effect/packages/effect/test/Schema/`](../repos/effect/packages/effect/test/Schema/) — Schema decoding tests

When a pattern in this doc looks wrong, search the Effect test suite first
before guessing.
