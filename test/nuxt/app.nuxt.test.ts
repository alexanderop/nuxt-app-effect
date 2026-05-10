// @vitest-environment nuxt
import { describe, expect, it } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import App from '~/app.vue'

describe('app.vue', () => {
  it('mounts inside the Nuxt runtime', async () => {
    const wrapper = await mountSuspended(App)
    expect(wrapper.html()).toBeTruthy()
  })
})
