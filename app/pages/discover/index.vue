<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'
import type { DiscoverCardSummary } from '~/components/discover/DetailDrawer.vue'

const { t } = useI18n()
const { me } = useMe()
const route = useRoute()
const router = useRouter()

useSeoMeta({
  title: () => t('discover.pageTitle'),
  description: () => t('discover.pageSubtitle')
})

const isTeacherOrAdmin = computed(() => {
  const area = areaOf(me.value?.role)
  return area === 'teacher' || area === 'admin'
})

const search = ref(String(route.query.q ?? ''))
const debouncedQ = ref(search.value)
let timer: ReturnType<typeof setTimeout> | undefined
watch(search, (v) => {
  clearTimeout(timer)
  timer = setTimeout(() => { debouncedQ.value = v.trim() }, 250)
})

const kind = ref<'all' | 'vocab' | 'grammar'>(
  route.query.kind === 'vocab' || route.query.kind === 'grammar' ? route.query.kind : 'all'
)
const level = ref<string>(String(route.query.level ?? 'ALL').toUpperCase())
const category = ref<string>(String(route.query.category ?? 'all'))

watch([debouncedQ, kind, level, category], () => {
  router.replace({
    query: {
      q: debouncedQ.value || undefined,
      kind: kind.value === 'all' ? undefined : kind.value,
      level: level.value === 'ALL' ? undefined : level.value,
      category: category.value === 'all' ? undefined : category.value
    }
  })
})

const { data, status } = await useFetch<{ items: DiscoverCardSummary[], categories: string[], total: number }>('/api/discover', {
  query: computed(() => ({
    q: debouncedQ.value || undefined,
    kind: kind.value === 'all' ? undefined : kind.value,
    level: level.value === 'ALL' ? undefined : level.value,
    category: category.value === 'all' ? undefined : category.value
  })),
  default: () => ({ items: [], categories: [], total: 0 })
})

const kindTabs = computed(() => [
  { label: t('discover.filterAll'), value: 'all', icon: 'i-lucide-sparkles' },
  { label: t('discover.kindVocab'), value: 'vocab', icon: 'i-lucide-layers' },
  { label: t('discover.kindGrammar'), value: 'grammar', icon: 'i-lucide-compass' }
])

const categoryItems = computed(() => [
  { label: t('discover.allCategories'), value: 'all' },
  ...data.value.categories.map(c => ({ label: c, value: c }))
])

const levelItems = computed(() => [
  { label: t('discover.allLevels'), value: 'ALL' },
  ...VOCAB_LEVELS.map(l => ({ label: l, value: l as string }))
])

const exploreTiles = computed(() => [
  {
    key: 'ielts',
    label: 'IELTS',
    sub: t('discover.tileIelts'),
    icon: 'i-lucide-graduation-cap',
    bg: 'linear-gradient(135deg, #4f46e5 0%, #7c3aed 100%)',
    action: () => { kind.value = 'vocab'; category.value = 'IELTS'; level.value = 'ALL' }
  },
  {
    key: 'multilevel',
    label: 'Multilevel',
    sub: t('discover.tileMultilevel'),
    icon: 'i-lucide-award',
    bg: 'linear-gradient(135deg, #e11d48 0%, #f43f5e 100%)',
    action: () => { kind.value = 'vocab'; category.value = 'Multilevel'; level.value = 'ALL' }
  },
  {
    key: 'grammar',
    label: t('discover.kindGrammar'),
    sub: t('discover.tileGrammar'),
    icon: 'i-lucide-compass',
    bg: 'linear-gradient(135deg, #059669 0%, #10b981 100%)',
    action: () => { kind.value = 'grammar'; category.value = 'all'; level.value = 'ALL' }
  },
  {
    key: 'academic',
    label: 'Academic',
    sub: t('discover.tileAcademic'),
    icon: 'i-lucide-book-open',
    bg: 'linear-gradient(135deg, #d97706 0%, #f59e0b 100%)',
    action: () => { kind.value = 'vocab'; category.value = 'Academic'; level.value = 'ALL' }
  },
  {
    key: 'play',
    label: t('discover.joinLivePin'),
    sub: t('discover.tileJoinPin'),
    icon: 'i-lucide-gamepad-2',
    bg: 'linear-gradient(135deg, #0284c7 0%, #0ea5e9 100%)',
    to: '/play'
  }
])

const createMenu = computed<DropdownMenuItem[][]>(() => [[
  {
    label: t('discover.createVocab'),
    description: t('discover.createVocabDesc'),
    icon: 'i-lucide-layers',
    to: '/teacher/library?new=DECK'
  },
  {
    label: t('discover.createGrammar'),
    description: t('discover.createGrammarDesc'),
    icon: 'i-lucide-puzzle',
    to: '/teacher/library?new=GRAMMAR'
  },
  {
    label: t('discover.createCourse'),
    description: t('discover.createCourseDesc'),
    icon: 'i-lucide-graduation-cap',
    to: '/teacher/courses'
  }
]])

// Kahoot Detail Drawer state
const selectedIdx = ref<number>(-1)
const drawerOpen = ref(false)
const selectedItem = computed(() => (selectedIdx.value >= 0 ? data.value.items[selectedIdx.value] ?? null : null))

function openItem(idx: number) {
  selectedIdx.value = idx
  drawerOpen.value = true
}

function resetFilters() {
  search.value = ''
  debouncedQ.value = ''
  kind.value = 'all'
  level.value = 'ALL'
  category.value = 'all'
}
</script>

<template>
  <AppPage
    :title="t('discover.nav')"
    icon="i-lucide-sparkles"
  >
    <div class="flex flex-col gap-6">
      <!-- Top Kahoot Utility Bar: Search + Join PIN + Create -->
      <div class="flex flex-wrap items-center gap-3">
        <UInput
          v-model="search"
          icon="i-lucide-search"
          size="lg"
          :placeholder="t('discover.searchPlaceholder')"
          class="flex-1 min-w-60"
          data-testid="discover-search"
        />
        <UButton
          :label="t('discover.joinLivePin')"
          icon="i-lucide-gamepad-2"
          color="neutral"
          variant="outline"
          size="lg"
          to="/play"
        />
        <UDropdownMenu
          v-if="isTeacherOrAdmin"
          :items="createMenu"
        >
          <UButton
            :label="t('discover.create')"
            icon="i-lucide-plus"
            trailing-icon="i-lucide-chevron-down"
            color="primary"
            size="lg"
            data-testid="discover-create-btn"
          />
        </UDropdownMenu>
      </div>

      <!-- Explore Category Color-Blocked Strip (inspired by Kahoot Discover) -->
      <section class="flex flex-col gap-2.5">
        <div class="flex items-center justify-between gap-2">
          <h1 class="text-xl sm:text-2xl font-black text-highlighted tracking-tight">
            {{ t('discover.exploreHeading') }}
          </h1>
          <UButton
            v-if="kind !== 'all' || level !== 'ALL' || category !== 'all' || search"
            :label="t('discover.resetFilters')"
            color="neutral"
            variant="ghost"
            size="xs"
            @click="resetFilters"
          />
        </div>

        <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          <component
            :is="tile.to ? 'NuxtLink' : 'button'"
            v-for="tile in exploreTiles"
            :key="tile.key"
            :to="tile.to"
            :type="tile.to ? undefined : 'button'"
            class="rounded-2xl p-4 text-start text-white shadow-sm hover:shadow-md hover:-translate-y-0.5 transition cursor-pointer flex flex-col justify-between min-h-24 relative overflow-hidden"
            :style="{ background: tile.bg }"
            @click="tile.action && tile.action()"
          >
            <UIcon
              :name="tile.icon"
              class="size-7 opacity-90"
            />
            <div class="mt-3">
              <p class="font-black text-base leading-tight">
                {{ tile.label }}
              </p>
              <p class="text-[11px] opacity-85 line-clamp-1 mt-0.5">
                {{ tile.sub }}
              </p>
            </div>
          </component>
        </div>
      </section>

      <!-- Filter Bar: Type Tabs + CEFR Level + Category Chips -->
      <div class="flex flex-wrap items-center gap-2.5 pt-1">
        <UTabs
          v-model="kind"
          :items="kindTabs"
          :content="false"
          size="sm"
        />
        <USelect
          v-model="level"
          :items="levelItems"
          size="sm"
          class="w-36"
        />
        <USelect
          v-model="category"
          :items="categoryItems"
          icon="i-lucide-tag"
          size="sm"
          class="w-44"
          :aria-label="t('discover.category')"
          data-testid="discover-category"
        />
      </div>

      <!-- Public Content Grid -->
      <section
        v-if="data.items.length"
        class="grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4"
      >
        <button
          v-for="(item, idx) in data.items"
          :key="`${item.kind}-${item.id}`"
          type="button"
          class="rounded-2xl border border-default bg-default hover:border-primary/60 hover:shadow-md transition overflow-hidden text-start cursor-pointer flex flex-col group"
          data-testid="discover-card"
          @click="openItem(idx)"
        >
          <!-- Cover header -->
          <div
            class="aspect-[16/10] w-full relative p-3 flex flex-col justify-between text-white"
            :style="item.coverUrl ? undefined : { background: getKahootTheme(item.theme).canvasStyle }"
          >
            <img
              v-if="item.coverUrl"
              :src="item.coverUrl"
              :alt="item.title"
              class="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition duration-300"
            >
            <div class="relative z-10 flex items-center justify-between gap-2">
              <span class="flex items-center gap-1.5 min-w-0">
                <span class="px-2 py-0.5 rounded-md bg-black/45 backdrop-blur-xs text-[11px] font-bold">
                  {{ item.kind === 'vocab' ? t('discover.kindVocab') : t('discover.kindGrammar') }}
                </span>
                <span
                  v-if="item.featured"
                  class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-400 text-amber-950 text-[11px] font-extrabold shadow-xs"
                  data-testid="discover-featured"
                >
                  <UIcon
                    name="i-lucide-star"
                    class="size-3"
                  />{{ t('discover.featured') }}
                </span>
              </span>
              <span
                v-if="item.level"
                class="px-2 py-0.5 rounded-md bg-white/20 backdrop-blur-xs text-[11px] font-black"
              >
                {{ item.level }}
              </span>
            </div>

            <div class="relative z-10 flex items-end justify-between gap-2">
              <span
                v-if="item.category"
                class="text-[11px] font-semibold opacity-90 truncate"
              >
                {{ item.category }}
              </span>
              <span class="ms-auto px-2 py-0.5 rounded-md bg-black/55 text-[11px] font-extrabold shrink-0">
                {{ item.kind === 'vocab'
                  ? t('vocab.cardCount', { n: item.itemCount }, item.itemCount)
                  : t('grammar.gameCount', { n: item.itemCount }, item.itemCount) }}
              </span>
            </div>
          </div>

          <!-- Card info -->
          <div class="p-3.5 flex-1 flex flex-col gap-1.5">
            <h2 class="font-extrabold text-sm sm:text-base text-highlighted line-clamp-2 group-hover:text-primary transition">
              {{ item.title }}
            </h2>
            <p
              v-if="item.description"
              class="text-xs text-muted line-clamp-2"
            >
              {{ item.description }}
            </p>
            <div class="mt-auto pt-2 flex items-center justify-between text-[11px] font-semibold text-dimmed">
              <span class="truncate">{{ item.author || 'Mockmee' }}</span>
              <span class="inline-flex items-center gap-1 shrink-0">
                <UIcon
                  name="i-lucide-play"
                  class="size-3"
                />
                {{ item.plays }}
              </span>
            </div>
          </div>
        </button>
      </section>

      <!-- Empty state -->
      <UEmpty
        v-else-if="status !== 'pending'"
        icon="i-lucide-compass"
        :title="t('discover.emptyTitle')"
        :description="t('discover.emptyDesc')"
        :actions="isTeacherOrAdmin
          ? [{ label: t('discover.createVocab'), icon: 'i-lucide-plus', to: '/teacher/library?new=DECK' }, { label: t('discover.createGrammar'), icon: 'i-lucide-puzzle', color: 'neutral', variant: 'outline', to: '/teacher/library?new=GRAMMAR' }]
          : [{ label: t('discover.resetFilters'), onClick: resetFilters }]"
      />

      <!-- Kahoot Detail Drawer -->
      <DiscoverDetailDrawer
        v-model:open="drawerOpen"
        :item="selectedItem"
        :has-prev="selectedIdx > 0"
        :has-next="selectedIdx >= 0 && selectedIdx < data.items.length - 1"
        @prev="selectedIdx--"
        @next="selectedIdx++"
      />
    </div>
  </AppPage>
</template>
