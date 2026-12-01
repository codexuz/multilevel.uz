<script setup lang="ts">
import type { MarkScale, TaskDto } from '#shared/utils/tasks'

/**
 * The teacher's tasks: hand-ins waiting to be marked (across all groups), the task bank, and the
 * archived tasks. A task is set for a group from the group's Set work.
 */
definePageMeta({ middleware: 'teacher' })
const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const toast = useToast()
const { confirm } = useDialogs()
useSeoMeta({ title: () => t('tasks.nav'), robots: 'noindex' })

const TABS = ['mark', 'bank', 'archived'] as const
const tab = computed<typeof TABS[number]>({
  get: () => TABS.find(x => x === route.query.tab) ?? 'mark',
  set: v => router.replace({ query: { tab: v === 'mark' ? undefined : v } })
})
interface Waiting { id: string, pieceId: string, status: string, aiPercent: number | null, late: boolean, submittedAt: string, attemptNumber: number, task: string, scale: MarkScale, passMark: number, group: { id: string, name: string }, dueAt: string | null, student: { id: string, name: string, avatarUrl: string | null } }
const { data: waiting, refresh: refreshWaiting } = await useFetch<Waiting[]>('/api/teacher/to-mark', { default: () => [] })
const { data: bank, refresh: refreshBank } = await useFetch<TaskDto[]>('/api/tasks', { default: () => [] })
const { data: archived, refresh: refreshArchived } = useLazyFetch<TaskDto[]>('/api/tasks', { query: { archived: '1' }, default: () => [] })
const tabs = computed(() => [
  { label: t('tasks.toMark'), value: 'mark', icon: 'i-lucide-inbox', badge: waiting.value.length || undefined },
  { label: t('tasks.bank'), value: 'bank', icon: 'i-lucide-library' },
  { label: t('tasks.archived'), value: 'archived', icon: 'i-lucide-archive' }
])

const reviewing = ref<string | null>(null)
const reviewOpen = computed({ get: () => !!reviewing.value, set: (v: boolean) => { if (!v) reviewing.value = null } })
const statusBadge = (s: string) => ({
  AI_MARKED: { label: t('tasks.st.AI_MARKED'), color: 'primary' as const, icon: 'i-lucide-sparkles' },
  MARKING: { label: t('tasks.st.MARKING'), color: 'neutral' as const, icon: 'i-lucide-loader-circle' },
  AI_FAILED: { label: t('tasks.st.AI_FAILED'), color: 'warning' as const, icon: 'i-lucide-triangle-alert' },
  SUBMITTED: { label: t('tasks.st.SUBMITTED'), color: 'neutral' as const, icon: 'i-lucide-inbox' }
}[s] ?? { label: s, color: 'neutral' as const, icon: 'i-lucide-circle' })

const what = (task: TaskDto) => [
  task.response.text.on ? t('tasks.kText') : null,
  task.response.voice.on ? t('tasks.kVoice') : null,
  task.response.files.on ? t('tasks.kFiles') : null
].filter(Boolean).join(' · ')
async function archive(task: TaskDto, on: boolean) {
  await $fetch(`/api/tasks/${task.id}`, { method: 'PATCH', body: { archived: on } }).catch(e => toast.add({ title: t('common.notSaved'), description: errorMessage(e), color: 'error' }))
  await Promise.all([refreshBank(), refreshArchived()])
}
async function remove(task: TaskDto) {
  if (!await confirm({ title: t('tasks.deleteTitle'), description: t('tasks.deleteText'), confirmLabel: t('common.delete'), color: 'error' })) return
  const r = await $fetch<{ archived?: boolean }>(`/api/tasks/${task.id}`, { method: 'DELETE' }).catch((e) => { toast.add({ title: t('common.notSaved'), description: errorMessage(e), color: 'error' }); return null })
  if (r?.archived) toast.add({ title: t('tasks.archivedInstead'), color: 'info' })
  await Promise.all([refreshBank(), refreshArchived()])
}
</script>

<template>
  <AppPage
    :title="t('tasks.nav')"
    icon="i-lucide-clipboard-pen-line"
  >
    <template #actions>
      <UButton
        to="/teacher/tasks/new"
        :label="t('tasks.newTask')"
        icon="i-lucide-plus"
        data-testid="task-new"
      />
    </template>
    <div class="flex flex-col gap-4 max-w-5xl w-full">
      <p class="text-sm text-muted">
        {{ t('tasks.intro') }}
      </p>
      <UTabs
        v-model="tab"
        :items="tabs"
        :content="false"
      />

      <!-- Waiting for me -->
      <template v-if="tab === 'mark'">
        <UEmpty
          v-if="!waiting.length"
          icon="i-lucide-check-check"
          :title="t('tasks.nothingToMark')"
          :description="t('tasks.nothingToMarkText')"
        />
        <div
          v-else
          class="rounded-xl ring ring-default divide-y divide-default overflow-hidden"
          data-testid="to-mark"
        >
          <button
            v-for="w in waiting"
            :key="w.id"
            type="button"
            class="w-full text-left flex items-center gap-3 px-4 py-3 hover:bg-muted transition-colors"
            @click="reviewing = w.id"
          >
            <UAvatar
              :src="w.student.avatarUrl ?? undefined"
              :alt="w.student.name"
              size="sm"
            />
            <div class="flex-1 min-w-0">
              <p class="font-medium text-highlighted truncate">
                {{ w.student.name }}
              </p>
              <p class="text-sm text-toned truncate">
                {{ w.task }}
              </p>
              <p class="text-xs text-muted truncate">
                {{ w.group.name }} · {{ relativeTime(w.submittedAt) }}<span v-if="w.late"> · {{ t('tasks.lateBadge') }}</span><span v-if="w.attemptNumber > 1"> · {{ t('tasks.attemptN', { n: w.attemptNumber }) }}</span>
              </p>
            </div>
            <span
              v-if="w.aiPercent != null"
              class="text-sm font-bold tabular-nums text-highlighted"
            >{{ formatMark(w.aiPercent, w.scale, w.passMark) }}</span>
            <UBadge
              :label="statusBadge(w.status).label"
              :icon="statusBadge(w.status).icon"
              :color="statusBadge(w.status).color"
              variant="subtle"
              class="max-sm:hidden"
            />
          </button>
        </div>
      </template>

      <!-- The bank (or the archive) -->
      <template v-else>
        <UEmpty
          v-if="!(tab === 'bank' ? bank : archived).length"
          icon="i-lucide-clipboard-pen-line"
          :title="tab === 'bank' ? t('tasks.noTasks') : t('tasks.noArchived')"
          :description="tab === 'bank' ? t('tasks.noTasksText') : undefined"
          :actions="tab === 'bank' ? [{ label: t('tasks.newTask'), icon: 'i-lucide-plus', to: '/teacher/tasks/new' }] : undefined"
        />
        <div
          v-else
          class="grid sm:grid-cols-2 gap-3"
          data-testid="task-bank"
        >
          <UCard
            v-for="task in (tab === 'bank' ? bank : archived)"
            :key="task.id"
            :ui="{ body: 'flex flex-col gap-2' }"
          >
            <div class="flex items-start gap-2">
              <NuxtLink
                :to="`/teacher/tasks/${task.id}`"
                class="font-bold text-highlighted hover:text-primary flex-1 min-w-0"
              >
                {{ task.title }}
              </NuxtLink>
              <UDropdownMenu
                :items="[[
                  { label: t('common.edit'), icon: 'i-lucide-pencil', to: `/teacher/tasks/${task.id}` },
                  tab === 'bank'
                    ? { label: t('tasks.archive'), icon: 'i-lucide-archive', onSelect: () => archive(task, true) }
                    : { label: t('tasks.unarchive'), icon: 'i-lucide-archive-restore', onSelect: () => archive(task, false) },
                  { label: t('common.delete'), icon: 'i-lucide-trash-2', color: 'error' as const, onSelect: () => remove(task) }
                ]]"
                :content="{ align: 'end' }"
              >
                <UButton
                  icon="i-lucide-ellipsis"
                  size="xs"
                  color="neutral"
                  variant="ghost"
                  :aria-label="t('tasks.actions')"
                />
              </UDropdownMenu>
            </div>
            <div class="flex flex-wrap gap-1.5">
              <UBadge
                v-if="task.exam"
                :label="task.exam === 'IELTS' ? 'IELTS' : t('tasks.cefr')"
                color="primary"
                variant="subtle"
                size="sm"
              />
              <UBadge
                :label="t(`tasks.mode.${task.marking.mode}`)"
                :icon="task.marking.mode === 'TEACHER_ONLY' ? 'i-lucide-user-check' : 'i-lucide-sparkles'"
                color="neutral"
                variant="outline"
                size="sm"
              />
              <UBadge
                :label="t(`tasks.scale.${task.marking.scale}`)"
                color="neutral"
                variant="subtle"
                size="sm"
              />
            </div>
            <p class="text-xs text-muted">
              {{ what(task) }} · {{ t('tasks.usedN', { n: task.uses ?? 0 }, task.uses ?? 0) }} · {{ t('tasks.handInsN', { n: task.handIns ?? 0 }, task.handIns ?? 0) }}
            </p>
          </UCard>
        </div>
      </template>
    </div>

    <TaskReviewModal
      v-model:open="reviewOpen"
      :submission-id="reviewing"
      @saved="refreshWaiting"
    />
  </AppPage>
</template>
