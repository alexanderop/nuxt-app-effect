import { Effect, Option, Schema } from 'effect'
import { Model, SqlClient, SqlSchema } from '@effect/sql'
import type { TodoId } from './model'
import { Todo, TodoNotFound } from './model'

export class TodoRepo extends Effect.Service<TodoRepo>()('app/TodoRepo', {
  effect: Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient

    const repo = yield* Model.makeRepository(Todo, {
      tableName: 'todos',
      idColumn: 'id',
      spanPrefix: 'TodoRepo',
    })

    const listByUser = SqlSchema.findAll({
      Request: Schema.String,
      Result: Todo,
      execute: userId => sql`SELECT * FROM todos WHERE user_id = ${userId} ORDER BY id DESC`,
    })

    const findByIdOrFail = (id: TodoId) =>
      repo.findById(id).pipe(
        Effect.flatMap(
          Option.match({
            onNone: () => Effect.fail(new TodoNotFound({ id })),
            onSome: Effect.succeed,
          }),
        ),
      )

    return {
      ...repo, // insert, update, delete, findById, insertVoid, updateVoid
      listByUser,
      findByIdOrFail,
    } as const
  }),
}) {}
