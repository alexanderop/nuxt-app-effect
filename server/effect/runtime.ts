import { fileURLToPath } from 'node:url'
import { Layer, ManagedRuntime } from 'effect'
import { NodeSdk } from '@effect/opentelemetry'
import { NodeContext } from '@effect/platform-node'
import { SqliteClient, SqliteMigrator } from '@effect/sql-sqlite-node'
import { BatchSpanProcessor, ConsoleSpanExporter } from '@opentelemetry/sdk-trace-base'
import { TodoRepo } from '~~/shared/todo/repo'

const SqlLive = SqliteClient.layer({
  filename: process.env.DATABASE_URL ?? './data/app.db',
})

const MigratorLive = SqliteMigrator.layer({
  loader: SqliteMigrator.fromFileSystem(
    fileURLToPath(new URL('../database/migrations', import.meta.url)),
  ),
}).pipe(Layer.provide([SqlLive, NodeContext.layer]))

const TracingLive = NodeSdk.layer(() => ({
  resource: { serviceName: 'nuxtBla', serviceVersion: '0.1.0' },
  spanProcessor: new BatchSpanProcessor(new ConsoleSpanExporter()),
}))

export const AppLayer = Layer.mergeAll(TodoRepo.Default, MigratorLive, TracingLive).pipe(
  Layer.provideMerge(SqlLive),
)

export const appRuntime = ManagedRuntime.make(AppLayer)
