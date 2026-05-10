import { Model } from '@effect/sql'
import { Schema } from 'effect'

export const TodoId = Schema.Int.pipe(Schema.brand('TodoId'))
export type TodoId = typeof TodoId.Type

export class Todo extends Model.Class<Todo>('Todo')({
  id: Model.Generated(TodoId),
  userId: Schema.NonEmptyTrimmedString,
  title: Schema.NonEmptyTrimmedString.pipe(Schema.maxLength(280)),
  completedAt: Model.FieldOption(Model.DateTimeFromDate),
  createdAt: Model.DateTimeInsertFromDate,
  updatedAt: Model.DateTimeUpdateFromDate,
}) {}

export class TodoNotFound extends Schema.TaggedError<TodoNotFound>()('TodoNotFound', {
  id: TodoId,
}) {}

export class TodoForbidden extends Schema.TaggedError<TodoForbidden>()('TodoForbidden', {
  id: TodoId,
}) {}
