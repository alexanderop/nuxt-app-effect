<script setup lang="ts">
import { Schema } from 'effect'
import type { FormSubmitEvent } from '@nuxt/ui'
import { validateWithSchema } from '~~/shared/effect/form'

definePageMeta({ middleware: ['auth'] })

interface TodoDto {
  id: number
  title: string
  completedAt: string | null
}

const NewTodo = Schema.Struct({
  title: Schema.NonEmptyTrimmedString.pipe(Schema.maxLength(280)),
})
type NewTodo = typeof NewTodo.Type

const toast = useToast()
const { data: todos, refresh } = await useFetch<TodoDto[]>('/api/todos', { default: () => [] })
const state = reactive<{ title: string }>({ title: '' })

const add = async (event: FormSubmitEvent<NewTodo>) => {
  await $fetch('/api/todos', { method: 'POST', body: event.data })
  state.title = ''
  await refresh()
  toast.add({ title: 'Todo added', icon: 'i-lucide-check', color: 'success' })
}

const complete = async (id: number) => {
  await $fetch(`/api/todos/${id}` as string, { method: 'PATCH' })
  await refresh()
}
</script>

<template>
  <UCard
    title="Your todos"
    description="One trace per request, traced end-to-end."
    class="max-w-xl mx-auto mt-12"
  >
    <UForm
      :state="state"
      :validate="validateWithSchema(NewTodo)"
      class="flex gap-2 mb-4"
      @submit="add"
    >
      <UFormField name="title" class="flex-1">
        <UInput v-model="state.title" placeholder="add a todo" class="w-full" />
      </UFormField>
      <UButton type="submit" icon="i-lucide-plus" label="Add" loading-auto />
    </UForm>

    <UEmpty
      v-if="(todos ?? []).length === 0"
      icon="i-lucide-list-todo"
      title="No todos yet"
      description="Add your first task above."
    />

    <ul v-else class="space-y-2">
      <li v-for="todo in todos" :key="todo.id" class="flex items-center gap-2">
        <UCheckbox
          :model-value="!!todo.completedAt"
          :disabled="!!todo.completedAt"
          @update:model-value="complete(todo.id)"
        />
        <span :class="{ 'line-through opacity-60': todo.completedAt }">{{ todo.title }}</span>
      </li>
    </ul>
  </UCard>
</template>
