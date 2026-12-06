<script setup lang="ts">
/**
 * Speaking mock exams (Multilevel teachers): run a test's Speaking for a candidate in the room, as in
 * the real exam, and find each candidate's answers again by name and date.
 */
definePageMeta({
  middleware: ['teacher', () => {
    const { me } = useMe()
    if (me.value && !me.value.speakingMocks) return navigateTo('/teacher')
  }]
})
const { t, locale } = useI18n()
const toast = useToast()
const { confirm } = useDialogs()
useSeoMeta({ title: () => t('speakingMock.title'), robots: 'noindex' })

interface MockRow { id: string, candidateName: string, testId: string | null, testTitle: string, status: 'IN_PROGRESS' | 'DONE', score: number | null, createdAt: string, finishedAt: string | null, answers: number, aiScore: number | null, aiStatus: string | null, shared: boolean }
interface Page<T> { items: T[], total: number, page: number, limit: number, pages: number }

// ─── Filters ───
const page = ref(1)
const search = ref('')
const q = ref('')
let searchTimer: ReturnType<typeof setTimeout> | undefined
watch(search, (v) => {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => (q.value = v.trim()), 300)
})
const from = ref('')
const to = ref('')
const status = ref<'ALL' | 'UNGRADED' | 'GRADED' | 'IN_PROGRESS'>('ALL')
const statusItems = computed(() => [
  { label: t('speakingMock.stAll'), value: 'ALL' },
  { label: t('speakingMock.stUngraded'), value: 'UNGRADED' },
  { label: t('speakingMock.stGraded'), value: 'GRADED' },
  { label: t('speakingMock.stInProgress'), value: 'IN_PROGRESS' }
])
/** The days typed are the teacher's own days: from the start of the first to the end of the last. */
const dayStart = (d: string) => (d ? new Date(`${d}T00:00:00`).toISOString() : undefined)
const dayAfter = (d: string) => {
  if (!d) return undefined
  const x = new Date(`${d}T00:00:00`)
  x.setDate(x.getDate() + 1)
  return x.toISOString()
}
watch([q, from, to, status], () => (page.value = 1))
const filtered = computed(() => !!(q.value || from.value || to.value || status.value !== 'ALL'))
function clearFilters() {
  search.value = ''
  from.value = ''
  to.value = ''
  status.value = 'ALL'
}

const LIMIT = 20
const { data, status: loadState, refresh } = useFetch<Page<MockRow>>('/api/teacher/speaking-mocks', {
  query: computed(() => ({
    page: page.value,
    limit: LIMIT,
    q: q.value || undefined,
    from: dayStart(from.value),
    to: dayAfter(to.value),
    status: status.value === 'ALL' ? undefined : status.value
  })),
  lazy: true
})
const rows = computed(() => data.value?.items ?? [])
// Answers left on this device by an exam that lost its connection go up from here too.
useMockOutbox(undefined, () => refresh())

const dateFmt = computed(() => new Intl.DateTimeFormat(locale.value, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }))
const when = (iso: string) => dateFmt.value.format(new Date(iso))

function stateOf(r: MockRow) {
  if (r.status === 'IN_PROGRESS') return { label: t('speakingMock.stInProgress'), color: 'warning' as const, icon: 'i-lucide-circle-dashed' }
  if (r.score === null && r.aiScore != null) return { label: t('speakingMock.toMarkAi', { score: r.aiScore }), color: 'info' as const, icon: 'i-lucide-sparkles' }
  if (r.score === null && r.aiStatus === 'PENDING') return { label: t('speakingMock.aiMarking'), color: 'neutral' as const, icon: 'i-lucide-loader-circle' }
  if (r.score === null) return { label: t('speakingMock.stUngraded'), color: 'neutral' as const, icon: 'i-lucide-inbox' }
  return { label: `${r.score} / 75 · ${cefrOf(r.score)}`, color: 'success' as const, icon: 'i-lucide-check' }
}

async function remove(r: MockRow) {
  if (!await confirm({ title: t('speakingMock.deleteTitle'), description: t('speakingMock.deleteText', { name: r.candidateName }), confirmLabel: t('common.delete'), color: 'error' })) return
  await $fetch(`/api/teacher/speaking-mocks/${r.id}`, { method: 'DELETE' }).catch(e => toast.add({ title: t('common.notSaved'), description: errorMessage(e), color: 'error' }))
  await refresh()
}

const startOpen = ref(false)
</script>

<template>
  <AppPage
    :title="t('speakingMock.title')"
    icon="i-lucide-mic-vocal"
  >
    <template #actions>
      <UButton
        :label="t('speakingMock.new')"
        icon="i-lucide-plus"
        data-testid="mock-new"
        @click="startOpen = true"
      />
    </template>

    <div class="flex flex-col gap-4 max-w-5xl w-full">
      <p class="text-sm text-muted max-w-prose">
        {{ t('speakingMock.intro') }}
      </p>

      <!-- Filters -->
      <div
        class="flex flex-wrap items-end gap-2"
        role="search"
      >
        <UFormField
          :label="t('speakingMock.searchLabel')"
          class="grow basis-56"
        >
          <UInput
            v-model="search"
            icon="i-lucide-search"
            :placeholder="t('speakingMock.searchPlaceholder')"
            class="w-full"
            data-testid="mock-search"
          />
        </UFormField>
        <UFormField :label="t('speakingMock.from')">
          <UInput
            v-model="from"
            type="date"
            :max="to || undefined"
            data-testid="mock-from"
          />
        </UFormField>
        <UFormField :label="t('speakingMock.to')">
          <UInput
            v-model="to"
            type="date"
            :min="from || undefined"
            data-testid="mock-to"
          />
        </UFormField>
        <UFormField :label="t('speakingMock.status')">
          <USelect
            v-model="status"
            :items="statusItems"
            class="w-44"
          />
        </UFormField>
        <UButton
          v-if="filtered"
          :label="t('speakingMock.clear')"
          icon="i-lucide-x"
          color="neutral"
          variant="ghost"
          @click="clearFilters"
        />
      </div>

      <!-- Nothing yet / nothing found -->
      <UEmpty
        v-if="loadState !== 'pending' && !rows.length"
        :icon="filtered ? 'i-lucide-search-x' : 'i-lucide-mic-vocal'"
        :title="filtered ? t('speakingMock.noneFound') : t('speakingMock.none')"
        :description="filtered ? t('speakingMock.noneFoundText') : t('speakingMock.noneText')"
        :actions="filtered ? [{ label: t('speakingMock.clear'), color: 'neutral', variant: 'outline', onClick: clearFilters }] : [{ label: t('speakingMock.new'), icon: 'i-lucide-plus', onClick: () => { startOpen = true } }]"
      />

      <div
        v-else
        class="rounded-[var(--card-radius)] ring ring-default overflow-hidden"
        :class="loadState === 'pending' && 'opacity-60'"
      >
        <div class="hidden md:grid grid-cols-[minmax(0,1.3fr)_minmax(0,1.2fr)_10rem_11rem_2.5rem] gap-3 px-4 py-2 bg-elevated/50 text-xs font-semibold text-muted">
          <span>{{ t('speakingMock.candidate') }}</span>
          <span>{{ t('speakingMock.test') }}</span>
          <span>{{ t('speakingMock.date') }}</span>
          <span>{{ t('speakingMock.result') }}</span>
          <span class="sr-only">{{ t('speakingMock.actions') }}</span>
        </div>
        <ul class="divide-y divide-default">
          <li
            v-for="r in rows"
            :key="r.id"
            class="relative grid grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[minmax(0,1.3fr)_minmax(0,1.2fr)_10rem_11rem_2.5rem] gap-x-3 gap-y-1 items-center px-4 py-3 hover:bg-elevated/40 transition-colors"
            data-testid="mock-row"
          >
            <NuxtLink
              :to="r.status === 'IN_PROGRESS' && !r.answers ? `/teacher/speaking-mock/${r.id}/run` : `/teacher/speaking-mock/${r.id}`"
              class="font-semibold text-highlighted truncate after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-primary focus-visible:after:rounded-sm"
            >
              {{ r.candidateName }}
            </NuxtLink>
            <span class="text-sm text-muted truncate max-md:col-start-1">{{ r.testTitle }}</span>
            <span class="text-sm text-muted tabular-nums max-md:col-start-1">{{ when(r.createdAt) }}</span>
            <span class="max-md:col-start-2 max-md:row-start-1 max-md:justify-self-end flex items-center gap-1.5">
              <UIcon
                v-if="r.shared"
                name="i-lucide-link"
                class="size-3.5 text-success shrink-0"
                :aria-label="t('speakingMock.shared')"
              />
              <UBadge
                :label="stateOf(r).label"
                :icon="stateOf(r).icon"
                :color="stateOf(r).color"
                variant="subtle"
              />
            </span>
            <UDropdownMenu
              :items="[[
                { label: t('speakingMock.open'), icon: 'i-lucide-headphones', to: `/teacher/speaking-mock/${r.id}` },
                ...(r.status === 'IN_PROGRESS' ? [{ label: t('speakingMock.continue'), icon: 'i-lucide-play', to: `/teacher/speaking-mock/${r.id}/run` }] : [])
              ], [{ label: t('common.delete'), icon: 'i-lucide-trash-2', color: 'error' as const, onSelect: () => remove(r) }]]"
              :content="{ align: 'end' }"
            >
              <UButton
                icon="i-lucide-ellipsis"
                color="neutral"
                variant="ghost"
                size="sm"
                class="relative z-10 max-md:col-start-2 max-md:row-start-2 max-md:row-span-2 justify-self-end"
                :aria-label="t('speakingMock.actions')"
              />
            </UDropdownMenu>
          </li>
        </ul>
      </div>

      <div
        v-if="(data?.pages ?? 1) > 1"
        class="flex items-center justify-between gap-3"
      >
        <span class="text-sm text-muted">{{ t('speakingMock.count', { n: data?.total ?? 0 }, data?.total ?? 0) }}</span>
        <UPagination
          v-model:page="page"
          :total="data?.total ?? 0"
          :items-per-page="LIMIT"
        />
      </div>
    </div>

    <TeacherSpeakingMockStart v-model:open="startOpen" />
  </AppPage>
</template>
