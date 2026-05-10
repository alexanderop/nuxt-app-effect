/**
 * Worked examples for `patterns/effect-testing.md`. Each `describe` block
 * corresponds to a section of that doc. If you change a pattern there,
 * change it here, and vice versa — the doc references this file by line.
 */
import { Context, Effect, Either, Exit, Layer, Schema, TestClock, TestContext } from 'effect'
import { describe, expect, it } from 'vitest'

// ──────────────────────────────────────────────────────────────────────
// Pattern A: synchronous Effect — Effect.runSync
// ──────────────────────────────────────────────────────────────────────

describe('Pattern A: synchronous Effect', () => {
  const double = (n: number) => Effect.sync(() => n * 2)

  it('runs a sync effect and asserts the value', () => {
    expect(Effect.runSync(double(21))).toBe(42)
  })
})

// ──────────────────────────────────────────────────────────────────────
// Pattern B: asynchronous Effect — Effect.runPromise
// ──────────────────────────────────────────────────────────────────────

describe('Pattern B: asynchronous Effect', () => {
  const fetchGreeting = (name: string) => Effect.promise(() => Promise.resolve(`hello, ${name}`))

  it('awaits an async effect', async () => {
    const result = await Effect.runPromise(fetchGreeting('Ada'))
    expect(result).toBe('hello, Ada')
  })
})

// ──────────────────────────────────────────────────────────────────────
// Pattern C: Service / Layer mocking
// ──────────────────────────────────────────────────────────────────────

interface Clock {
  readonly now: Effect.Effect<number>
}
const Clock = Context.GenericTag<Clock>('app/Clock')

const greetWithTime = Effect.gen(function* () {
  const clock = yield* Clock
  const now = yield* clock.now
  return `t=${now}`
})

describe('Pattern C: service mocking via Layer', () => {
  it('provides a fake Clock layer', async () => {
    const FakeClock = Layer.succeed(Clock, { now: Effect.succeed(1000) })

    const result = await Effect.runPromise(greetWithTime.pipe(Effect.provide(FakeClock)))

    expect(result).toBe('t=1000')
  })
})

// ──────────────────────────────────────────────────────────────────────
// Pattern D: time-based code — TestClock + TestContext
// ──────────────────────────────────────────────────────────────────────

describe('Pattern D: TestClock', () => {
  it('fast-forwards Effect.sleep without waiting', async () => {
    const program = Effect.gen(function* () {
      const fiber = yield* Effect.fork(Effect.sleep('1 hour'))
      yield* TestClock.adjust('1 hour')
      yield* fiber.await
      return 'done'
    })

    const result = await Effect.runPromise(program.pipe(Effect.provide(TestContext.TestContext)))

    expect(result).toBe('done')
  })
})

// ──────────────────────────────────────────────────────────────────────
// Pattern E: failure-path assertions — Effect.exit + Exit.isFailure
// ──────────────────────────────────────────────────────────────────────

class NotFound extends Schema.TaggedError<NotFound>()('NotFound', {
  id: Schema.Number,
}) {}

const findUser = (id: number) =>
  id === 1 ? Effect.succeed({ id }) : Effect.fail(new NotFound({ id }))

describe('Pattern E: failure assertions', () => {
  it('asserts a typed failure via Exit', async () => {
    const exit = await Effect.runPromise(Effect.exit(findUser(99)))

    expect(Exit.isFailure(exit)).toBe(true)
    const failure = Exit.match(exit, {
      onFailure: cause => cause,
      onSuccess: () => null,
    })
    expect(failure).not.toBeNull()
  })

  it('asserts the success path', async () => {
    const exit = await Effect.runPromise(Effect.exit(findUser(1)))
    expect(exit).toStrictEqual(Exit.succeed({ id: 1 }))
  })
})

// ──────────────────────────────────────────────────────────────────────
// Pattern F: Schema decoding — Either, no runner needed
// ──────────────────────────────────────────────────────────────────────

const Email = Schema.String.pipe(Schema.pattern(/^[^\s@]+@[^\s@][^\s.@]*\.[^\s@]+$/))

describe('Pattern F: Schema decoding via Either', () => {
  it('decodes a valid value', () => {
    const result = Schema.decodeUnknownEither(Email)('ada@example.com')
    expect(result).toStrictEqual(Either.right('ada@example.com'))
  })

  it('rejects an invalid value', () => {
    const result = Schema.decodeUnknownEither(Email)('not-an-email')
    expect(Either.isLeft(result)).toBe(true)
  })
})
