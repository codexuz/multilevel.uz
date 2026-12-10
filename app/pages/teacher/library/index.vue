<script setup lang="ts">
import type { ContentKind, LibraryKind } from '#shared/utils/authoring'
import type { LibraryItem } from '~/components/authoring/ContentCard.vue'

/**
 * A teacher's library: their vocabulary decks and grammar topics in one place, filtered by kind, level
 * and sharing. Each opens in the authoring studio and is set to groups as homework from here or there.
 */
definePageMeta({ middleware: 'teacher', layout: 'teacher' })
const { t } = useI18n()
const route = useRoute()
const router = useRouter()
useSeoMeta({ title: () => t('authoring.library'), robots: 'noindex' })

const { data, status, refresh } = await useFetch<{ items: LibraryItem[] }>('/api/teacher/library', { default: () => ({ items: [] }) })

const kindOf = (v: unknown): LibraryKind | 'ALL' => (LIBRARY_KINDS.includes(v as LibraryKind) ? v as LibraryKind : 'ALL')
const kind = ref<LibraryKind | 'ALL'>(kindOf(route.query.kind))
watch(kind, k => router.replace({ query: { ...route.query, kind: k === 'ALL' ? undefined : k } }))
watch(() => route.query.kind, q => (kind.value = kindOf(q)))
const level = ref<string>('ALL')
const sharing = ref<'ALL' | 'PRIVATE' | 'PUBLIC'>('ALL')
const search = ref('')

const counts = computed(() => ({
  ALL: data.value.items.length,
  DECK: data.value.items.filter(i => i.kind === 'DECK').length,
  GRAMMAR: data.value.items.filter(i => i.kind === 'GRAMMAR').length,
  DICTATION: data.value.items.filter(i => i.kind === 'DICTATION').length
}))
const kindTabs = computed(() => [
  { label: `${t('authoring.all')} (${counts.value.ALL})`, value: 'ALL' },
  { label: `${t('authoring.kindPlural.DECK')} (${counts.value.DECK})`, value: 'DECK', icon: CONTENT_META.DECK.icon },
  { label: `${t('authoring.kindPlural.GRAMMAR')} (${counts.value.GRAMMAR})`, value: 'GRAMMAR', icon: CONTENT_META.GRAMMAR.icon },
  { label: `${t('authoring.kindPlural.DICTATION')} (${counts.value.DICTATION})`, value: 'DICTATION', icon: CONTENT_META.DICTATION.icon }
])
const levelItems = computed(() => [{ label: t('authoring.allLevels'), value: 'ALL' }, ...CEFR_LEVELS.map(l => ({ label: l, value: l as string }))])
const sharingItems = computed(() => [
  { label: t('authoring.anySharing'), value: 'ALL' },
  { label: t('authoring.private'), value: 'PRIVATE', icon: 'i-lucide-lock' },
  { label: t('authoring.public'), value: 'PUBLIC', icon: 'i-lucide-globe' }
])
const shown = computed(() => {
  const q = search.value.trim().toLowerCase()
  return data.value.items.filter(i => (kind.value === 'ALL' || i.kind === kind.value)
    && (level.value === 'ALL' || i.level === level.value)
    && (sharing.value === 'ALL' || normalizeVisibility(i.visibility) === sharing.value)
    && (!q || i.title.toLowerCase().includes(q) || (i.description ?? '').toLowerCase().includes(q) || (i.category ?? '').toLowerCase().includes(q)))
})
const filtered = computed(() => level.value !== 'ALL' || sharing.value !== 'ALL' || !!search.value.trim())
function clearFilters() {
  level.value = 'ALL'
  sharing.value = 'ALL'
  search.value = ''
}

const createOpen = ref(false)
const createKind = ref<LibraryKind | null>(null)
function create(k: LibraryKind | null = kind.value === 'ALL' ? null : kind.value) {
  createKind.value = k
  createOpen.value = true
}
if (LIBRARY_KINDS.includes(route.query.new as LibraryKind) || route.query.new === '1') {
  onMounted(() => create(route.query.new === '1' ? null : route.query.new as LibraryKind))
}
const assignItem = ref<LibraryItem | null>(null)
const assignOpen = ref(false)
function assign(i: LibraryItem) {
  if (i.kind === 'DICTATION') return
  assignItem.value = i
  assignOpen.value = true
}
const blocked = computed(() => {
  const i = assignItem.value
  if (!i) return null
  if (i.kind === 'DECK' && i.items < MIN_DECK_CARDS) return t('authoring.needCards', { n: MIN_DECK_CARDS })
  if (i.kind === 'GRAMMAR' && i.items < MIN_GRAMMAR_QUESTIONS) return t('authoring.needQuestions', { n: MIN_GRAMMAR_QUESTIONS })
  return null
})
const liveItem = ref<LibraryItem | null>(null)
const liveOpen = ref(false)
function live(i: LibraryItem) {
  liveItem.value = i
  liveOpen.value = true
}
</script>

<template>
  <AppPage
    :title="t('authoring.library')"
    icon="i-lucide-library-big"
  >
    <template #actions>
      <UButton
        :label="t('discover.nav')"
        icon="i-lucide-compass"
        color="neutral"
        variant="ghost"
        to="/discover"
      />
      <UButton
        :label="t('authoring.create.button')"
        icon="i-lucide-plus"
        data-testid="library-create"
        @click="create()"
      />
    </template>

    <div class="flex flex-col gap-5">
      <div class="flex flex-wrap items-center gap-2">
        <UTabs
          v-model="kind"
          :items="kindTabs"
          :content="false"
          size="sm"
          class="min-w-0 overflow-x-auto"
          data-testid="library-kinds"
        />
        <div class="flex flex-wrap items-center gap-2 w-full lg:w-auto lg:ms-auto">
          <USelect
            v-model="level"
            :items="levelItems"
            class="w-32"
            :aria-label="t('authoring.level')"
          />
          <USelect
            v-model="sharing"
            :items="sharingItems"
            class="w-36"
            :aria-label="t('authoring.visibility')"
          />
          <UInput
            v-model="search"
            icon="i-lucide-search"
            :placeholder="t('authoring.search')"
            class="flex-1 sm:w-56 sm:flex-none"
          />
        </div>
      </div>

      <div
        v-if="status === 'pending' && !data.items.length"
        class="grid sm:grid-cols-2 xl:grid-cols-3 gap-4"
      >
        <USkeleton
          v-for="i in 6"
          :key="i"
          class="h-56 rounded-[var(--card-radius)]"
        />
      </div>

      <div
        v-else-if="shown.length"
        class="grid sm:grid-cols-2 xl:grid-cols-3 gap-4"
      >
        <AuthoringContentCard
          v-for="i in shown"
          :key="`${i.kind}-${i.id}`"
          :item="i"
          @assign="assign(i)"
          @live="live(i)"
        />
      </div>

      <UEmpty
        v-else-if="filtered"
        icon="i-lucide-search-x"
        :title="t('authoring.noMatch')"
        :actions="[{ label: t('authoring.clearFilters'), color: 'neutral', variant: 'outline', onClick: clearFilters }]"
        variant="naked"
      />

      <!-- Nothing yet (of this kind): what each kind is, and making one -->
      <div
        v-else
        class="grid gap-4"
        :class="kind === 'ALL' ? 'sm:grid-cols-2 xl:grid-cols-3' : 'max-w-xl'"
        data-testid="library-empty"
      >
        <button
          v-for="k in (kind === 'ALL' ? LIBRARY_KINDS : [kind])"
          :key="k"
          type="button"
          class="flex flex-col items-start gap-3 rounded-[var(--card-radius)] border-2 border-dashed border-accented p-5 text-start transition-colors cursor-pointer hover:border-primary hover:bg-primary/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          @click="create(k)"
        >
          <span
            class="grid place-items-center size-11 rounded-lg"
            :class="CONTENT_META[k].tint"
          >
            <UIcon
              :name="CONTENT_META[k].icon"
              class="size-6"
            />
          </span>
          <span>
            <span class="block font-extrabold text-highlighted">{{ t(`authoring.create.first${k}`) }}</span>
            <span class="block text-sm text-muted mt-1">{{ t(`authoring.create.${k}Hint`) }}</span>
          </span>
          <span class="inline-flex items-center gap-1 text-sm font-bold text-primary">
            {{ t('authoring.create.button') }}<UIcon
              name="i-lucide-arrow-right"
              class="size-4"
            />
          </span>
        </button>
      </div>
    </div>

    <AuthoringCreateModal
      v-model:open="createOpen"
      :kind="createKind"
    />
    <AuthoringAssignModal
      v-if="assignItem && assignItem.kind !== 'DICTATION'"
      :id="assignItem.id"
      v-model:open="assignOpen"
      :kind="assignItem.kind as ContentKind"
      :title="assignItem.title"
      :blocked="blocked"
      @assigned="refresh()"
    />
    <VocabLiveHostModal
      v-if="liveItem"
      v-model:open="liveOpen"
      :deck-id="liveItem.id"
      :deck-title="liveItem.title"
      :card-count="liveItem.items"
    />
  </AppPage>
</template>
