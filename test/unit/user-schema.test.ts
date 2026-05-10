import { Either } from 'effect'
import { describe, expect, it } from 'vitest'
import { parseUser } from '#shared/schemas/user'

describe('parseUser', () => {
  it('decodes a valid user', () => {
    const result = parseUser({
      id: 1,
      name: 'Ada',
      email: 'ada@example.com',
    })

    expect(result).toStrictEqual(Either.right({ id: 1, name: 'Ada', email: 'ada@example.com' }))
  })

  it('rejects a malformed email', () => {
    const result = parseUser({
      id: 1,
      name: 'Ada',
      email: 'not-an-email',
    })

    expect(Either.isLeft(result)).toBe(true)
  })

  it('rejects a non-positive id', () => {
    const result = parseUser({
      id: 0,
      name: 'Ada',
      email: 'ada@example.com',
    })

    expect(Either.isLeft(result)).toBe(true)
  })
})
