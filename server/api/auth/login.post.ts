import { Schema } from 'effect'

const Body = Schema.Struct({
  email: Schema.NonEmptyTrimmedString.pipe(Schema.pattern(/^[^\s@]+@[^\s@][^\s.@]*\.[^\s@]+$/)),
  password: Schema.NonEmptyTrimmedString,
})

export default defineEventHandler(async event => {
  const { email, password } = Schema.decodeUnknownSync(Body)(await readBody(event))

  if (email !== process.env.TODO_DEMO_USER || password !== process.env.TODO_DEMO_PASSWORD) {
    throw createError({ statusCode: 401, statusMessage: 'invalid credentials' })
  }

  await setUserSession(event, { user: { id: email } })
  return { ok: true }
})
