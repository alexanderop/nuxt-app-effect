# Project

This is a Nuxt 4 app using `@nuxt/ui` (v4) and Tailwind CSS v4. Package manager is **pnpm**.

## Commands

- `pnpm install` — install dependencies (also runs `nuxt prepare` via postinstall)
- `pnpm dev` — start the Nuxt dev server
- `pnpm build` — build for production
- `pnpm generate` — generate a static site
- `pnpm preview` — preview the production build

## Structure

- `app/` — application shell, pages, layouts, components
- `public/` — static assets served as-is
- `nuxt.config.ts` — Nuxt configuration
- `repos/` — vendored reference source (read-only, see below)

## Reference repositories

Source-of-truth code for libraries we depend on. Treat as **read-only reference material** — do not edit files under `repos/`. When asked about a library listed below, explore its source here first instead of guessing or relying on training data.

- `repos/npmx.dev/` — https://github.com/npmx-dev/npmx.dev.git @ main (squashed)
- `repos/ui/` — https://github.com/nuxt/ui.git @ v4 (squashed)
