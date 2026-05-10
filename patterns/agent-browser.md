# Verifying UI changes with `agent-browser`

When you (the agent) change anything that renders in a browser — a page,
component, layout, route, server response that drives the UI, or anything
that affects styling or interactivity — you **must** verify the change in a
real browser using the `agent-browser` CLI before reporting the task done.

Type-check and tests prove _code_ correctness. They do not prove _feature_
correctness. `agent-browser` is the bridge.

## TL;DR

1. Start the dev server (`pnpm dev`) and wait until it's listening.
2. `agent-browser --help` first if you're unsure of a command — the surface
   is large and shifts; do not guess from memory.
3. `agent-browser open <url>` to navigate, then drive the feature with the
   commands listed in `--help`.
4. Use `snapshot` (accessibility tree) to read state, `screenshot` for
   visual confirmation, and `console` / `errors` to catch regressions.
5. If the golden path or an obvious edge case is broken, fix it before
   reporting success. If you cannot verify in a browser for some reason
   (e.g. the dev server won't start), say so explicitly — do not claim
   success.

## When this applies

Apply this pattern whenever the change is observable in a browser:

- editing anything under `app/` (pages, layouts, components, composables
  used by components, router options, global CSS),
- editing `nuxt.config.ts` in a way that affects rendering, routing, or
  modules,
- editing `server/` routes that the UI consumes,
- changing `@nuxt/ui` / Tailwind tokens, theme, or icons.

It does **not** apply to pure-logic changes verified by unit tests
(schemas, formatters, Effect services with no UI surface, server utilities
with their own coverage). For those, the test suite is the proof.

## Discovering commands — always `--help` first

The `agent-browser` surface is wider than any cheat-sheet. **Run
`agent-browser --help` (or `agent-browser <command> --help`) at the start
of any session where you haven't just run it.** This is non-negotiable —
it is fast, free, and prevents you from inventing flags that don't exist.

```bash
agent-browser --help
agent-browser find --help
agent-browser network --help
```

The headline groups (subject to change — verify with `--help`):

- **Navigation:** `open`, `back`, `forward`, `reload`, `close`.
- **Interaction:** `click`, `dblclick`, `type`, `fill`, `press`, `hover`,
  `focus`, `check`, `uncheck`, `select`, `drag`, `upload`, `scroll`.
- **Inspection:** `snapshot` (accessibility tree with refs — best for an
  agent), `get text|html|value|attr|title|url|count|box|styles`,
  `is visible|enabled|checked`, `find role|text|label|placeholder|testid`.
- **Visuals:** `screenshot [path]`, `pdf <path>`, `highlight <sel>`,
  `diff snapshot|screenshot|url`.
- **Debug:** `console`, `errors`, `trace start|stop`, `record start|stop`.
- **Environment:** `set viewport|device|geo|media|offline|headers`,
  `cookies`, `storage`, `network route|unroute|requests`, `tab`.

Prefer `snapshot` over `screenshot` for state checks — the accessibility
tree gives you `@ref` handles you can pass back into `click`, `type`, etc.,
and is much cheaper to read than an image.

## Recipe — golden-path verification

```bash
# 1. Make sure the dev server is up. Start it in the background if needed
#    and poll until the port responds. Do NOT race the server with `sleep`.
pnpm dev &  # or rely on a server you already started
# (use Monitor / poll http://localhost:3000 until 200)

# 2. Always check help if you haven't this session.
agent-browser --help

# 3. Drive the change.
agent-browser open http://localhost:3000/the-changed-route
agent-browser snapshot                  # read the a11y tree, get @refs
agent-browser click @ref-of-button
agent-browser fill '[name="email"]' user@example.com
agent-browser press Enter
agent-browser snapshot                  # confirm post-action state

# 4. Catch regressions you weren't testing for.
agent-browser console                   # any unexpected warnings?
agent-browser errors                    # any uncaught exceptions?
agent-browser screenshot /tmp/after.png # one visual for the record

# 5. Tear down.
agent-browser close
```

## Edge cases worth checking

For UI work, the golden path is the floor, not the ceiling. Spend a few
extra commands on:

- **Empty / loading / error states.** Trigger each one (e.g. block the
  network call with `agent-browser network route <url> --abort`).
- **Both color schemes** if you touched theme tokens — `agent-browser set
media dark` then `light`.
- **Hydration.** Reload the page and re-`snapshot`; the SSR markup and the
  hydrated state should agree. A mid-session `console` check after reload
  catches hydration mismatches.
- **Keyboard reachability** for new interactive elements — `press Tab`
  through and confirm `focus` lands where expected.
- **Other features in the same area.** Click around adjacent flows for a
  minute. Regressions love to live one route over.

## What "verified" means in your final message

When you report success, say _what you verified and how_, not just "looks
good":

> Verified at http://localhost:3000/todos: created a todo, toggled it,
> deleted it. `console` and `errors` clean. Dark mode + reload look right.

If you couldn't verify, say so plainly and stop:

> Could not verify in browser — `pnpm dev` failed with `<error>`. Code
> changes compile and `vp check` passes, but the feature is unverified.

Never paper over an unverifiable run by reporting it as done.

## Anti-patterns

- Skipping verification because "it's a small change." UI regressions hide
  in small changes.
- Guessing `agent-browser` flags instead of running `--help`.
- Using `screenshot` as the _only_ check — images are slow to interpret;
  prefer `snapshot` for state, `screenshot` for the audit trail.
- `setTimeout`-style waits. Use `agent-browser wait <selector>` (or poll a
  `get` / `is` until it flips) — never sleep for a fixed duration.
- Hardcoding `localhost:3000` when the dev server is on a different port.
  Read the port from the dev-server output and use it.
- Reporting "done" before closing the browser and the dev server you
  started for verification.
