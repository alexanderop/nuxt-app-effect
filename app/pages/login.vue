<script setup lang="ts">
import { Schema } from 'effect'
import type { FormSubmitEvent } from '@nuxt/ui'
import { validateWithSchema } from '~~/shared/effect/form'

const Login = Schema.Struct({
  email: Schema.NonEmptyTrimmedString.pipe(Schema.pattern(/^[^\s@]+@[^\s@][^\s.@]*\.[^\s@]+$/)),
  password: Schema.NonEmptyTrimmedString,
})
type LoginInput = typeof Login.Type

const { fetch: refreshSession } = useUserSession()
const toast = useToast()

const fields = [
  {
    name: 'email',
    type: 'email' as const,
    label: 'Email',
    placeholder: 'you@example.com',
    required: true,
  },
  { name: 'password', type: 'password' as const, label: 'Password', required: true },
]

const onSubmit = async (event: FormSubmitEvent<LoginInput>) => {
  try {
    await $fetch('/api/auth/login', { method: 'POST', body: event.data })
    await refreshSession()
    await navigateTo('/')
  } catch (e) {
    toast.add({
      title: 'Sign-in failed',
      description: e instanceof Error ? e.message : 'unknown error',
      color: 'error',
      icon: 'i-lucide-x',
    })
  }
}
</script>

<template>
  <UPageCard
    title="Sign in"
    description="Use the demo credentials from your .env"
    icon="i-lucide-log-in"
    class="max-w-md mx-auto mt-16"
  >
    <UAuthForm
      :fields="fields"
      :validate="validateWithSchema(Login)"
      :submit="{ label: 'Sign in', loadingAuto: true, block: true }"
      @submit="onSubmit"
    />
  </UPageCard>
</template>
