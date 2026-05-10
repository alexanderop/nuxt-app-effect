import { SqlClient } from '@effect/sql'
import { Effect } from 'effect'

export default Effect.flatMap(
  SqlClient.SqlClient,
  sql => sql`
    CREATE TABLE todos (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id      TEXT    NOT NULL,
      title        TEXT    NOT NULL,
      completed_at TEXT,
      created_at   TEXT    NOT NULL,
      updated_at   TEXT    NOT NULL
    );
    CREATE INDEX idx_todos_user_id ON todos (user_id);
  `,
)
