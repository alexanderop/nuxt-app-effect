import { Effect, Exit, Layer, Schema } from 'effect'
import { completeForUser } from '~~/shared/todo/workflows'
import { TodoId } from '~~/shared/todo/model'
import { UserSession } from '~~/shared/auth/session'
import { appRuntime } from '~~/server/effect/runtime'

export default defineEventHandler(async event => {
  const session = await requireUserSession(event)
  const id = Schema.decodeUnknownSync(TodoId)(Number(getRouterParam(event, 'id')))
  const SessionLive = Layer.succeed(UserSession, { userId: session.user.id })

  const exit = await appRuntime.runPromiseExit(
    completeForUser(id).pipe(Effect.provide(SessionLive)),
  )
  return Exit.match(exit, {
    onSuccess: todo => todo,
    onFailure: cause => {
      const fail = cause.toJSON() as { _tag?: string; _id?: string }
      if (fail._tag === 'TodoNotFound') throw createError({ statusCode: 404 })
      if (fail._tag === 'TodoForbidden') throw createError({ statusCode: 403 })
      throw createError({ statusCode: 500, data: fail })
    },
  })
})
