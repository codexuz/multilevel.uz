<script setup lang="ts">
import type { LibraryKind } from '#shared/utils/authoring'

/** One deck, topic or dictation in the teacher's library: its cover, what and how much it is, and where it is set. */
export interface LibraryItem {
  kind: LibraryKind
  /** A dictation's kind: typed out in full, or blanks to fill. */
  mode?: 'FULL' | 'GAPS'
  id: string
  title: string
  description: string | null
  level: string | null
  visibility: string
  theme: string | null
  coverUrl: string | null
  items: number
  plays: number
  updatedAt: string
  slug: string | null
  category: string | null
  featured: boolean
  islandStatus: string | null
  reviewNote: string | null
  groups: { id: string, name: string }[]
}
const props = defineProps<{ item: LibraryItem }>()
const emit = defineEmits<{ assign: [], live: [] }>()
const { t } = useI18n()
const meta = computed(() => CONTENT_META[props.item.kind])
const to = computed(() => editorPath(props.item.kind, props.item.id))
const swatch = computed(() => getKahootTheme(normalizeKahootTheme(props.item.theme)).swatchStyle)
const island = computed(() => {
  const s = props.item.islandStatus
  if (s === 'PUBLISHED') return { label: t('authoring.grammar.onIsland'), color: 'success' as const, icon: 'i-lucide-star' }
  if (s === 'PENDING') return { label: t('authoring.grammar.waiting'), color: 'warning' as const, icon: 'i-lucide-hourglass' }
  if (s === 'REJECTED') return { label: t('authoring.grammar.notFeatured'), color: 'error' as const, icon: 'i-lucide-circle-x' }
  return null
})
const countKey = computed(() => (props.item.kind === 'DICTATION' && props.item.mode === 'GAPS' ? 'DICTATION_GAPS' : props.item.kind))
const menu = computed(() => [[
  ...(props.item.kind === 'DICTATION'
    ? [{ label: t('authoring.studio.preview'), icon: 'i-lucide-play', to: `/discover/dictation/${props.item.id}`, disabled: !props.item.items }]
    : [{ label: t('authoring.studio.results'), icon: 'i-lucide-chart-column', to: `${to.value}?view=results` }]),
  ...(props.item.kind === 'DICTATION'
    ? []
    : props.item.kind === 'DECK'
      ? [
          { label: t('authoring.studio.preview'), icon: 'i-lucide-play', to: `/discover/vocab/${props.item.id}/play?mode=classic`, disabled: props.item.items < 2 },
          { label: t('vocabLive.liveGame'), icon: 'i-lucide-radio', onSelect: () => emit('live'), disabled: props.item.items < MIN_DECK_CARDS }
        ]
      : [{ label: t('authoring.studio.preview'), icon: 'i-lucide-play', to: `/grammar/${props.item.slug}` }])
]])
</script>

<template>
  <article
    class="group relative flex flex-col rounded-[var(--card-radius)] ring-1 ring-default bg-default overflow-hidden transition-shadow hover:shadow-md has-[a:focus-visible]:outline-2 has-[a:focus-visible]:outline-primary"
    data-testid="library-item"
  >
    <div
      class="relative h-28 bg-elevated"
      :style="item.coverUrl ? undefined : { background: swatch }"
    >
      <img
        v-if="item.coverUrl"
        :src="item.coverUrl"
        alt=""
        loading="lazy"
        class="size-full object-cover"
      >
      <span class="absolute top-2 start-2 inline-flex items-center gap-1 rounded-md bg-white/95 px-1.5 py-0.5 text-[11px] font-bold text-slate-800 shadow-xs">
        <UIcon
          :name="meta.icon"
          class="size-3.5"
          :class="meta.color"
        />{{ t(`authoring.kind.${item.kind}`) }}
      </span>
      <span
        class="absolute top-2 end-2 grid place-items-center size-6 rounded-md bg-white/95 shadow-xs"
        :class="item.visibility === 'PUBLIC' ? 'text-emerald-600' : 'text-slate-500'"
        :title="item.visibility === 'PUBLIC' ? t('authoring.public') : t('authoring.private')"
      >
        <UIcon
          :name="item.visibility === 'PUBLIC' ? 'i-lucide-globe' : 'i-lucide-lock'"
          class="size-3.5"
        />
        <span class="sr-only">{{ item.visibility === 'PUBLIC' ? t('authoring.public') : t('authoring.private') }}</span>
      </span>
    </div>
    <div class="flex-1 flex flex-col gap-2 p-3.5">
      <h3 class="font-extrabold text-highlighted leading-snug line-clamp-2">
        <NuxtLink
          :to="to"
          class="after:absolute after:inset-0 focus-visible:outline-none"
        >{{ item.title }}</NuxtLink>
      </h3>
      <p class="text-xs text-muted flex flex-wrap items-center gap-x-1.5">
        <span>{{ t(`authoring.count.${countKey}`, { n: item.items }, item.items) }}</span>
        <template v-if="item.kind === 'DICTATION'">
          <span aria-hidden="true">·</span>
          <span>{{ item.mode === 'GAPS' ? t('dictation.modeGaps') : t('dictation.modeFull') }}</span>
        </template>
        <span aria-hidden="true">·</span>
        <span>{{ item.level ?? t('authoring.anyLevel') }}</span>
        <template v-if="item.plays">
          <span aria-hidden="true">·</span>
          <span>{{ t('authoring.plays', { n: item.plays }, item.plays) }}</span>
        </template>
      </p>
      <UBadge
        v-if="island"
        :label="island.label"
        :icon="island.icon"
        :color="island.color"
        variant="subtle"
        size="sm"
        class="self-start"
      />
      <div class="mt-auto flex items-center gap-1.5 pt-1 min-h-7">
        <p class="text-xs text-muted truncate flex-1 min-w-0">
          <template v-if="item.kind === 'DICTATION'">
            <span class="text-dimmed">{{ item.visibility === 'PUBLIC' ? t('dictation.onDiscover') : t('dictation.onlyYou') }}</span>
          </template>
          <template v-else-if="item.groups.length">
            <UIcon
              name="i-lucide-users"
              class="size-3.5 align-[-2px] me-0.5"
            />{{ item.groups.map(g => g.name).join(', ') }}
          </template>
          <span
            v-else
            class="text-dimmed"
          >{{ t('authoring.notSet') }}</span>
        </p>
        <UButton
          v-if="item.kind === 'DICTATION'"
          :label="t('dictation.play')"
          icon="i-lucide-play"
          size="xs"
          variant="soft"
          class="relative z-10"
          :to="`/discover/dictation/${item.id}`"
          :disabled="!item.items"
        />
        <UButton
          v-else
          :label="t('authoring.assign.button')"
          icon="i-lucide-send"
          size="xs"
          variant="soft"
          class="relative z-10"
          @click="emit('assign')"
        />
        <UDropdownMenu
          :items="menu"
          :content="{ align: 'end' }"
        >
          <UButton
            icon="i-lucide-ellipsis-vertical"
            size="xs"
            color="neutral"
            variant="ghost"
            class="relative z-10"
            :aria-label="t('authoring.studio.more')"
          />
        </UDropdownMenu>
      </div>
    </div>
  </article>
</template>
