import { Effect, Layer } from 'effect'
// Subpath import (not the barrel) so the browser bundle never pulls in NodeSdk,
// which transitively imports a CJS-only `@opentelemetry/sdk-trace-node` that
// fails to evaluate as ESM in the browser/Vitest env.
import * as WebSdk from '@effect/opentelemetry/WebSdk'
import { BatchSpanProcessor, ConsoleSpanExporter } from '@opentelemetry/sdk-trace-base'

export default defineNuxtPlugin(() => {
  const live = WebSdk.layer(() => ({
    resource: { serviceName: 'nuxtBla-web' },
    spanProcessor: new BatchSpanProcessor(new ConsoleSpanExporter()),
  }))
  Effect.runFork(Layer.launch(live))
})
