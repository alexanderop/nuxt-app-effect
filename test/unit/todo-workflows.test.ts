import { Effect, Exit, Layer, Option } from 'effect'
import { describe, expect, it } from 'vitest'
import { TodoRepo } from '~~/shared/todo/repo'
import { UserSession } from '~~/shared/auth/session'
import { completeForUser, createForUser, listForUser } from '~~/shared/todo/workflows'
import { TodoId, type Todo } from '~~/shared/todo/model'

const stubTodo = (overrides: Partial<Todo> = {}): Todo =>
  ({
    id: TodoId.make(1),
    userId: 'alex',
    title: 'write tutorial',
    completedAt: Option.none(),
    createdAt: new Date('2026-01-01') as never,
    updatedAt: new Date('2026-01-01') as never,
    ...overrides,
  }) as Todo

const fakeRepo = (overrides: Partial<TodoRepo['Type']> = {}) =>
  Layer.succeed(TodoRepo, {
    insert: input => Effect.succeed(stubTodo({ ...input, id: TodoId.make(2) })),
    update: input => Effect.succeed(stubTodo(input)),
    findByIdOrFail: id => Effect.succeed(stubTodo({ id })),
    listByUser: () => Effect.succeed([stubTodo()]),
    insertVoid: () => Effect.void,
    updateVoid: () => Effect.void,
    findById: () => Effect.succeed(Option.some(stubTodo())),
    delete: () => Effect.void,
    ...overrides,
  } as unknown as TodoRepo['Type'])

const session = (userId = 'alex') => Layer.succeed(UserSession, { userId })

describe('todo workflows', () => {
  it('listForUser returns the repo result', async () => {
    const result = await Effect.runPromise(
      listForUser.pipe(Effect.provide(Layer.merge(fakeRepo(), session()))),
    )
    expect(result).toHaveLength(1)
  })

  it('createForUser passes the session userId through', async () => {
    let captured: { userId: string } | null = null
    const repo = fakeRepo({
      insert: input => {
        captured = { userId: input.userId }
        return Effect.succeed(stubTodo({ ...input, id: TodoId.make(99) }))
      },
    })
    await Effect.runPromise(
      createForUser({ title: 'hi' }).pipe(Effect.provide(Layer.merge(repo, session('zoe')))),
    )
    expect(captured).toStrictEqual({ userId: 'zoe' })
  })

  it("completeForUser refuses to mutate another user's todo", async () => {
    const repo = fakeRepo({
      findByIdOrFail: id => Effect.succeed(stubTodo({ id, userId: 'someone-else' })),
    })
    const exit = await Effect.runPromise(
      Effect.exit(
        completeForUser(TodoId.make(1)).pipe(Effect.provide(Layer.merge(repo, session('alex')))),
      ),
    )
    expect(Exit.isFailure(exit)).toBe(true)
  })
})
