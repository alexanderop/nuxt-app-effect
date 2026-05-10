import { Effect, Layer, Schema } from 'effect'
import { createForUser } from '~~/shared/todo/workflows'
import { UserSession } from '~~/shared/auth/session'
import { appRuntime } from '~~/server/effect/runtime'

const Body = Schema.Struct({
  title: Schema.NonEmptyTrimmedString.pipe(Schema.maxLength(280)),
})

export default defineEventHandler(async event => {
  const session = await requireUserSession(event)
  const body = Schema.decodeUnknownSync(Body)(await readBody(event))
  const SessionLive = Layer.succeed(UserSession, { userId: session.user.id })

  return appRuntime.runPromise(createForUser(body).pipe(Effect.provide(SessionLive)))
})
