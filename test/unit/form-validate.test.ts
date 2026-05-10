import { Schema } from 'effect'
import { describe, expect, it } from 'vitest'
import { validateWithSchema } from '~~/shared/effect/form'

const Login = Schema.Struct({
  email: Schema.NonEmptyTrimmedString.pipe(Schema.pattern(/^[^\s@]+@[^\s@][^\s.@]*\.[^\s@]+$/)),
  password: Schema.NonEmptyTrimmedString,
})

describe('validateWithSchema', () => {
  it('returns [] when input is valid', () => {
    const errors = validateWithSchema(Login)({
      email: 'ada@example.com',
      password: 'hunter2',
    })
    expect(errors).toStrictEqual([])
  })

  it('returns FormError[] keyed by field name when input is invalid', () => {
    const errors = validateWithSchema(Login)({ email: 'not-an-email', password: '' })

    expect(errors.length).toBeGreaterThan(0)
    for (const issue of errors) {
      expect(typeof issue.name).toBe('string')
      expect(typeof issue.message).toBe('string')
    }
    const names = errors.map(e => e.name)
    expect(names).toContain('email')
    expect(names).toContain('password')
  })
})
