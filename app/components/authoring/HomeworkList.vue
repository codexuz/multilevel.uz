<script setup lang="ts">
import type { ContentKind } from '#shared/utils/authoring'

/**
 * The Results view's first part, the same for decks and topics: each group this is set to as homework,
 * when it is due, how many students have done it and their average.
 */
const props = defineProps<{ kind: ContentKind, id: string }>()
const emit = defineEmits<{ assign: [] }>()
const { t, locale } = useI18n()

interface Homework { id: string, group: { id: string, name: string }, dueAt: string | null, note: string | null, createdAt: string, students: number, done: number, averagePercent: number | null }
const { data, status, refresh } = useFetch<{ homework: Homework[] }>('/api/teacher/library/homework', {
  query: { kind: props.kind, id: props.id }, default: () => ({ homework: [] }), lazy: true, server: false
})
defineExpose({ refresh })
const fmt = (d: string) => new Date(d).toLocaleDateString(locale.value, { day: 'numeric', month: 'short' })
const overdue = (h: Homework) => !!h.dueAt && new Date(h.dueAt) < new Date() && h.done < h.students
</script>

<template>
  <section class="flex flex-col gap-3">
    <div class="flex items-center gap-2">
      <h2 class="text-base font-extrabold text-highlighted me-auto">
        {{ t('authoring.results.homework') }}
      </h2>
      <UButton
        :label="t('authoring.assign.button')"
        icon="i-lucide-send"
        size="sm"
        variant="soft"
        @click="emit('assign')"
      />
    </div>
    <div
      v-if="status === 'pending' && !data.homework.length"
      class="flex flex-col gap-2"
    >
      <USkeleton
        v-for="i in 2"
        :key="i"
        class="h-14 rounded-lg"
      />
    </div>
    <UEmpty
      v-else-if="!data.homework.length"
      icon="i-lucide-send"
      :title="t('authoring.results.noHomework')"
      :description="t('authoring.results.noHomeworkText')"
      variant="outline"
    />
    <ul
      v-else
      class="divide-y divide-default rounded-[var(--card-radius)] ring-1 ring-default bg-default"
      data-testid="homework-list"
    >
      <li
        v-for="h in data.homework"
        :key="h.id"
        class="grid grid-cols-[1fr_auto] sm:grid-cols-[1fr_10rem_6rem] items-center gap-x-4 gap-y-1 px-4 py-3"
      >
        <div class="min-w-0">
          <NuxtLink
            :to="`/classes/${h.group.id}`"
            class="font-bold text-highlighted hover:text-primary truncate block"
          >{{ h.group.name }}</NuxtLink>
          <p class="text-xs text-muted">
            {{ t('authoring.results.setOn', { at: fmt(h.createdAt) }) }}
            <template v-if="h.dueAt">
              ·
              <span :class="overdue(h) && 'text-warning font-bold'">{{ t('authoring.results.due', { at: fmt(h.dueAt) }) }}</span>
            </template>
          </p>
        </div>
        <div class="hidden sm:flex flex-col gap-1">
          <UProgress
            :model-value="h.students ? Math.round(h.done / h.students * 100) : 0"
            size="sm"
            :aria-label="t('authoring.results.doneOf', { done: h.done, total: h.students })"
          />
          <span class="text-xs text-muted tabular-nums">{{ t('authoring.results.doneOf', { done: h.done, total: h.students }) }}</span>
        </div>
        <p class="text-end tabular-nums">
          <span class="block text-lg font-extrabold text-highlighted">{{ h.averagePercent == null ? '–' : `${h.averagePercent}%` }}</span>
          <span class="block text-xs text-muted sm:hidden">{{ h.done }}/{{ h.students }}</span>
        </p>
      </li>
    </ul>
  </section>
</template>
