import { Effect } from 'effect'
import { appRuntime } from '~~/server/effect/runtime'

export default defineNitroPlugin(async nitro => {
  await appRuntime.runPromise(Effect.logInfo('effect runtime ready'))
  nitro.hooks.hook('close', async () => {
    await appRuntime.dispose()
  })
})
