/**
 * Probe: confirms `@effect/vitest` works against the Vite+ vitest shim.
 * Mirrors patterns A–D from `patterns/effect-testing.md`, but uses `it.effect`
 * / `it.layer` so the runner provides the Effect runtime instead of the test
 * body calling `Effect.runPromise` at the edge.
 */
import { describe, expect, it } from '@effect/vitest'
import { Context, Effect, Layer, TestClock } from 'effect'

describe('@effect/vitest probe', () => {
  it.effect('runs a sync effect via it.effect', () =>
    Effect.gen(function* () {
      const value = yield* Effect.sync(() => 21 * 2)
      expect(value).toBe(42)
    }),
  )

  it.effect('awaits an async effect via it.effect', () =>
    Effect.gen(function* () {
      const value = yield* Effect.promise(() => Promise.resolve('hello, Ada'))
      expect(value).toBe('hello, Ada')
    }),
  )

  it.effect('drives TestClock without real waiting', () =>
    Effect.gen(function* () {
      const fiber = yield* Effect.fork(Effect.sleep('1 hour'))
      yield* TestClock.adjust('1 hour')
      yield* fiber.await
      expect(true).toBe(true)
    }),
  )

  describe('it.layer provides a service to every test in the block', () => {
    interface Greeter {
      readonly hello: (name: string) => Effect.Effect<string>
    }
    const Greeter = Context.GenericTag<Greeter>('app/Greeter')
    const GreeterLive = Layer.succeed(Greeter, {
      hello: name => Effect.succeed(`hi, ${name}`),
    })

    it.layer(GreeterLive)('uses the layered service', layered =>
      layered.effect('greets', () =>
        Effect.gen(function* () {
          const greeter = yield* Greeter
          const message = yield* greeter.hello('Ada')
          expect(message).toBe('hi, Ada')
        }),
      ),
    )
  })
})
