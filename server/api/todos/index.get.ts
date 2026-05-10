import { Effect, Layer } from 'effect'
import { listForUser } from '~~/shared/todo/workflows'
import { UserSession } from '~~/shared/auth/session'
import { appRuntime } from '~~/server/effect/runtime'

export default defineEventHandler(async event => {
  const session = await requireUserSession(event)
  const SessionLive = Layer.succeed(UserSession, { userId: session.user.id })
  return appRuntime.runPromise(
    listForUser.pipe(
      Effect.provide(SessionLive),
      Effect.withSpan('http.GET /api/todos', {
        kind: 'server',
        attributes: { 'app.user.id': session.user.id },
      }),
    ),
  )
})
