# Project

This is a Nuxt 4 app using `@nuxt/ui` (v4) and Tailwind CSS v4. Package manager is **pnpm**. Tooling is driven by **Vite+** (`vp`).

## Commands

Nuxt runtime commands use `pnpm`. Tooling commands use `vp`.

- `pnpm install` — install dependencies (also runs `nuxt prepare` and `vp config` via postinstall).
- `pnpm dev` — start the Nuxt dev server.
- `pnpm build` — build for production.
- `pnpm generate` — generate a static site.
- `pnpm preview` — preview the production build.
- `vp check` — format, lint, and TypeScript type checks.
- `pnpm lint:fix` — apply lint and formatter fixes (Oxlint + Oxfmt).
- `vp test` — run the full test suite.
- `vp test --project unit` — run unit tests.
- `vp test --project nuxt` — run Nuxt runtime + browser component tests.
- `pnpm test:browser` — run Playwright end-to-end tests.
- `pnpm test:types` — run `vue-tsc -b --noEmit`.
- `pnpm test:a11y` — run the Lighthouse accessibility audit (light + dark).
- `vp run knip` — check for unused files, exports, and dependencies.

After code changes, run `vp check`. Run the narrowest relevant test command for the area you changed.

## Testing

### Running tests

- **Single unit file**: `vp test --project unit test/unit/foo.test.ts`
- **Single Nuxt file**: `vp test --project nuxt test/nuxt/foo.nuxt.test.ts`
- **Filter by name**: `vp test --project unit -t "should handle"`
- **All E2E**: `pnpm test:browser`
- **Single E2E**: `pnpm test:browser test/e2e/home.e2e.spec.ts`
- **A11y audit**: `pnpm test:a11y`

### Where new tests go

**Default: add to the existing test file for the code you're changing.** Don't create a new file unless you're testing a new module. Keeping tests next to related coverage is what makes them discoverable and prevents duplicated setup.

| Layer | Directory    | Environment      | When to use                                                                                        |
| ----- | ------------ | ---------------- | -------------------------------------------------------------------------------------------------- |
| unit  | `test/unit/` | `node`           | Pure functions, schemas, composables that don't touch Nuxt context                                 |
| nuxt  | `test/nuxt/` | `nuxt` (browser) | Components, composables using `useRuntimeConfig`/`useState`/`useFetch`, server routes via `$fetch` |
| e2e   | `test/e2e/`  | Playwright       | Full user flows in a real browser                                                                  |

The **directory** selects the Vitest project (see `vite.config.ts` `test.projects`). Filename suffix is just convention — what matters is `test/unit/**/*.{test,spec}.ts` vs `test/nuxt/**/*.{test,spec}.ts`. Nuxt-environment files additionally need the `// @vitest-environment nuxt` directive at the top.

### Choosing the right layer

Pick the **lowest layer that proves the behavior**. Unit tests run in milliseconds and never flake; nuxt tests boot a Nuxt instance and a real browser; e2e tests boot the full server. Don't write an e2e for what a unit test would catch — every e2e is a CI-time and flakiness tax.

**Decision tree:**

1. Does the code touch the DOM, render a Vue template, or import from `#imports` / Nuxt auto-imports? **No** → unit.
2. Is it a single component, composable, or server route exercised in isolation? → nuxt.
3. Is it a multi-step user flow, or do you need to verify SSR + hydration + navigation together? → e2e.

#### Unit — `test/unit/`, node env

**Fits:** pure functions, schema validators (zod/valibot), formatters, parsers, server utilities that take input and return output without using `H3Event` / Nitro context, framework-agnostic helpers.

**Doesn't fit:** anything that imports from `#imports`, calls `useRuntimeConfig` / `useState` / `useFetch` / `useNuxtApp`, renders a Vue component, or relies on Nuxt auto-imports.

**Tell:** if you're stubbing `#imports` or mocking `useRuntimeConfig` to make a unit test pass, **stop** — you're at the wrong layer. Move it to `test/nuxt/`.

#### Nuxt — `test/nuxt/`, nuxt env (browser)

**Fits:** Vue components (always — even "pure" ones, because auto-imports and `<script setup>` async make `mount` from `@vue/test-utils` unreliable); composables that touch Nuxt context (`useState`, `useRuntimeConfig`, `useRoute`, `useFetch`, `useAsyncData`, `useNuxtApp`); server route handlers tested via `$fetch('/api/foo')`.

**Doesn't fit:** full multi-page user flows, anything where hydration timing matters, anything testing the production server bundle.

Slower than unit (boots a Nuxt instance and Chromium); faster than e2e. One test file per module is fine; one giant nuxt test file per feature is not.

#### E2E — `test/e2e/`, Playwright

**Fits:** critical user journeys (login, checkout, "the home page renders and is interactive"), SSR-vs-CSR divergence checks, navigation between pages, form submissions round-tripped against the real Nitro server.

**Doesn't fit:** assertions you could make against a single component or a single function. If your e2e could be rewritten as a `mountSuspended` test, rewrite it.

Use sparingly. A handful of well-chosen flows beats dozens of redundant ones.

#### Common gotchas

- A **server API route** can be tested two ways: (a) extract the pure logic into a helper and unit-test it, or (b) hit the route via `$fetch` in `test/nuxt/`. Prefer (a) for the logic and (b) only for the wire-up — don't duplicate.
- A composable that _looks_ pure (`ref` / `computed` only) is unit-testable. The moment it calls anything starting with `use…` from Nuxt, or imports from `#imports`, it becomes a nuxt test.
- A component that renders only static markup is **still** a nuxt test here — there's no jsdom/happy-dom setup configured for the unit project.
- A "shared" module that needs Nuxt to test isn't really shared — split the framework-agnostic bit out and unit-test that.

### Skeletons

Match these exactly — they're what the existing files do.

```ts
// test/unit/foo.test.ts
import { describe, expect, it } from 'vitest'

describe('formatPrice', () => {
  it('formats with currency', () => {
    expect(formatPrice(1000, 'EUR')).toBe('€10.00')
  })
})
```

```ts
// test/nuxt/foo.nuxt.test.ts
// @vitest-environment nuxt
import { describe, expect, it } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import MyComponent from '~/components/MyComponent.vue'

describe('MyComponent', () => {
  it('renders', async () => {
    const wrapper = await mountSuspended(MyComponent)
    expect(wrapper.text()).toContain('expected')
  })
})
```

```ts
// test/e2e/foo.e2e.spec.ts
import { expect, test } from '@nuxt/test-utils/playwright'

test('home page renders', async ({ page, goto }) => {
  await goto('/', { waitUntil: 'hydration' })
  await expect(page).toHaveTitle(/.+/)
})
```

E2E uses `@nuxt/test-utils/playwright` (not `@playwright/test`) so it gets the `goto` helper and a managed Nuxt server. Use `waitUntil: 'hydration'` instead of `'networkidle'`.

### CRITICAL

- **Never use `setTimeout` to wait** for a condition. `await` the condition (`page.waitForSelector`, `vi.waitFor`, `expect.poll`, etc). You're testing the _condition_, not time passing. Time-based waits are flaky in CI.
- **Never hardcode ports.** `@nuxt/test-utils` allocates them; use the test fixtures.
- **Never assert on the absence of "panic" / "uncaught exception" in output** — those tests can't fail meaningfully.
- **`useFetch` / `useAsyncData` need a Nuxt context** — test them in `test/nuxt/`, not `test/unit/`. If you find yourself mocking `useRuntimeConfig` or `#imports` in a unit test, you're in the wrong layer.
- **Mount with `mountSuspended`**, not `mount` from `@vue/test-utils` — components using auto-imports or `<script setup>` async will silently render empty otherwise.
- **Run the narrowest project**, not `vp test`. CI runs the full suite; while iterating, scope to the project (`--project unit` or `--project nuxt`) for fast feedback.

## Notes

- `nuxt.config.ts` uses `satisfies NuxtConfig` instead of `defineNuxtConfig(...)` — Nuxt 4.4+ has a typing regression where `interface DefineNuxtConfig` extends a function-type alias and loses its call signature, so `defineNuxtConfig(...)` fails type-check while `satisfies NuxtConfig` is sound.
- `repos/` is vendored read-only reference material. It is excluded from lint (`vite.config.ts` `lint.ignorePatterns`), fmt (`.prettierignore`, which oxfmt reads), and knip (`knip.ts` `ignore`).
- Pre-commit hook lives in `.vite-hooks/pre-commit`; `vp config` (run via postinstall) installs the dispatcher to `.vite-hooks/_/` and points `core.hooksPath` there.

## Structure

- `app/` — application shell, pages, layouts, components.
- `public/` — static assets served as-is.
- `server/` — API routes, middleware, and server utilities (when added).
- `test/unit/` — unit tests (Node environment).
- `test/nuxt/` — Nuxt runtime + browser component tests.
- `test/e2e/` — Playwright end-to-end tests.
- `nuxt.config.ts` — Nuxt configuration.
- `vite.config.ts` — central Vite+ config (lint rules, fmt rules, staged hooks, vitest projects, `vp run` tasks).
- `knip.ts` — unused-code config.
- `.vite-hooks/pre-commit` — runs `vp staged` on changed files (lint-fix + fmt).
- `patterns/` — short, opinionated guides for non-obvious idioms in this repo (see below).
- `repos/` — vendored reference source (read-only, see below).

## Patterns

Read the relevant pattern doc **before** writing code in that area. Each doc is paired with a worked example test or module, and the code there is the source of truth — keep both in sync.

- [`patterns/effect-testing.md`](./patterns/effect-testing.md) — how to test code that uses Effect. Covers `Effect.runSync` / `Effect.runPromise`, service mocking via `Layer`, `TestClock` / `TestContext`, `Effect.exit` failure assertions, and `Schema` decoding. Read this before writing any test that imports from `effect`. Companion example: [`test/unit/effect-patterns.test.ts`](./test/unit/effect-patterns.test.ts).
- [`patterns/effect-todo-tutorial.md`](./patterns/effect-todo-tutorial.md) — end-to-end walkthrough that builds a todo feature with Effect, `@effect/sql` + SQLite, `@effect/opentelemetry`, and `nuxt-auth-utils`. Demonstrates `Model.Class` + `Model.makeRepository`, `Effect.Service` vs `Context.Tag`, `ManagedRuntime`, per-request `Layer.succeed`, and tagged-error → HTTP-status mapping. Read this before adding a new domain feature.
- [`patterns/agent-browser.md`](./patterns/agent-browser.md) — how to verify your own UI changes end-to-end with the `agent-browser` CLI. **Always run `agent-browser --help` first** to discover commands instead of guessing, then drive the dev server in a real browser before reporting any UI/page/route/component change as done. Read this before touching anything under `app/` or any server route the UI consumes.

## Reference repositories

Source-of-truth code for libraries we depend on. Treat as **read-only reference material** — do not edit files under `repos/`. When asked about a library listed below, explore its source here first instead of guessing or relying on training data.

- `repos/npmx.dev/` — https://github.com/npmx-dev/npmx.dev.git @ main (squashed)
- `repos/ui/` — https://github.com/nuxt/ui.git @ v4 (squashed)
- `repos/effect/` — https://github.com/Effect-TS/effect.git @ main (squashed)
