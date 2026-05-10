import { Either, Schema } from 'effect'

export const User = Schema.Struct({
  id: Schema.Number.pipe(Schema.int(), Schema.positive()),
  name: Schema.String.pipe(Schema.minLength(1)),
  email: Schema.String.pipe(Schema.pattern(/^[^@\s]+@[^\s@][^\s.@]*\.[^\s@]+$/)),
})

export type User = Schema.Schema.Type<typeof User>

export const parseUser = (input: unknown) =>
  Schema.decodeUnknownEither(User)(input).pipe(Either.mapLeft(error => error.message))
