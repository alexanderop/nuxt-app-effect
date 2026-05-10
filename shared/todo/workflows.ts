import { DateTime, Effect, Option } from 'effect'
import { TodoRepo } from './repo'
import { UserSession } from '~~/shared/auth/session'
import { Todo, TodoForbidden, type TodoId } from './model'

export const listForUser = Effect.gen(function* () {
  const { userId } = yield* UserSession
  const repo = yield* TodoRepo
  return yield* repo.listByUser(userId)
}).pipe(Effect.withSpan('todo.listForUser', { kind: 'server' }))

export const createForUser = (input: { readonly title: string }) =>
  Effect.gen(function* () {
    const { userId } = yield* UserSession
    const repo = yield* TodoRepo
    return yield* repo.insert(
      Todo.insert.make({
        userId,
        title: input.title,
        completedAt: Option.none(),
      }),
    )
  }).pipe(
    Effect.withSpan('todo.createForUser', {
      kind: 'server',
      attributes: { 'app.todo.title': input.title },
    }),
  )

const assertOwner = (todo: { readonly userId: string }, id: TodoId) =>
  Effect.gen(function* () {
    const { userId } = yield* UserSession
    if (todo.userId !== userId) yield* Effect.fail(new TodoForbidden({ id }))
  })

export const completeForUser = (id: TodoId) =>
  Effect.gen(function* () {
    const repo = yield* TodoRepo
    const todo = yield* repo.findByIdOrFail(id)
    yield* assertOwner(todo, id)
    const now = yield* DateTime.now
    return yield* repo.update(
      Todo.update.make({
        id: todo.id,
        userId: todo.userId,
        title: todo.title,
        completedAt: Option.some(now),
      }),
    )
  }).pipe(
    Effect.withSpan('todo.completeForUser', {
      kind: 'server',
      attributes: { 'app.todo.id': id },
      captureStackTrace: false,
    }),
  )

export const deleteForUser = (id: TodoId) =>
  Effect.gen(function* () {
    const repo = yield* TodoRepo
    const todo = yield* repo.findByIdOrFail(id)
    yield* assertOwner(todo, id)
    yield* repo.delete(id)
  }).pipe(
    Effect.withSpan('todo.deleteForUser', {
      kind: 'server',
      attributes: { 'app.todo.id': id },
      captureStackTrace: false,
    }),
  )
