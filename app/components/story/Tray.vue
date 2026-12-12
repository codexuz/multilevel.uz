<script setup lang="ts">
/**
 * The row of story rings at the top of a home page. A ring is bright until every slide of its
 * story has been seen, then grey; stories not seen yet come first. Tapping one opens the viewer
 * out of that ring. Shows nothing when there are no stories for this person.
 */
const { t, locale } = useI18n()
const { data } = useFetch<{ stories: StoryCard[] }>('/api/stories', {
  key: 'home-stories',
  query: { lang: locale },
  lazy: true,
  default: () => ({ stories: [] })
})

// Slides seen since the page loaded, so a ring turns grey at once without reordering the row.
const seenNow = ref<Record<string, string[]>>({})
const list = computed<StoryCard[]>(() => (data.value?.stories ?? []).map(s => (seenNow.value[s.id]?.length ? { ...s, seen: [...new Set([...s.seen, ...seenNow.value[s.id]!])] } : s)))

const open = ref<number | null>(null)
const row = ref<HTMLElement | null>(null)

function ringOf(id: string) {
  return row.value?.querySelector<HTMLElement>(`[data-ring="${id}"]`) ?? null
}
/** A ring's centre on screen, for the viewer to open from and close into (null when off screen). */
function originOf(id: string) {
  const el = ringOf(id)
  if (!el) return null
  el.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  const r = el.getBoundingClientRect()
  if (r.bottom < 0 || r.top > window.innerHeight) return null
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
}

function onSeen(storyId: string, slideId: string) {
  const s = list.value.find(x => x.id === storyId)
  if (!s || s.seen.includes(slideId)) return
  seenNow.value = { ...seenNow.value, [storyId]: [...(seenNow.value[storyId] ?? []), slideId] }
  $fetch(`/api/stories/${storyId}/seen`, { method: 'POST', body: { slideId } }).catch(() => {})
}
function onClose() {
  const s = open.value != null ? list.value[open.value] : null
  open.value = null
  if (s) nextTick(() => ringOf(s.id)?.focus({ preventScroll: true }))
}
</script>

<template>
  <nav
    v-if="list.length"
    :aria-label="t('stories.label')"
    class="story-tray -mx-4 sm:mx-0"
    data-testid="story-tray"
  >
    <ul
      ref="row"
      class="flex gap-3 sm:gap-4 overflow-x-auto overscroll-x-contain snap-x px-4 sm:px-0 py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      <li
        v-for="(s, i) in list"
        :key="s.id"
        class="snap-start shrink-0"
      >
        <button
          type="button"
          class="story-ring group flex w-[4.5rem] flex-col items-center gap-1.5 rounded-xl outline-none"
          :class="{ 'is-seen': storySeen(s) }"
          :data-ring="s.id"
          :aria-label="t('stories.open', { title: s.title }) + (storySeen(s) ? ` (${t('stories.seen')})` : '')"
          :data-testid="`story-ring-${s.id}`"
          @click="open = i"
        >
          <span class="ring-edge relative grid size-[4.25rem] place-items-center rounded-full p-[2.5px] transition-transform duration-150 group-active:scale-95">
            <span class="grid size-full place-items-center rounded-full bg-default p-[2.5px]">
              <span class="relative grid size-full place-items-center overflow-hidden rounded-full bg-primary/10 text-lg font-semibold text-primary">
                <img
                  v-if="s.coverUrl"
                  :src="s.coverUrl"
                  alt=""
                  loading="lazy"
                  class="absolute inset-0 size-full object-cover"
                  draggable="false"
                >
                <template v-else>{{ s.title.slice(0, 1) }}</template>
              </span>
            </span>
          </span>
          <span
            class="w-full truncate text-center text-xs leading-tight"
            :class="storySeen(s) ? 'text-muted' : 'text-highlighted font-medium'"
          >{{ s.title }}</span>
        </button>
      </li>
    </ul>

    <StoryViewer
      v-if="open != null"
      :stories="list"
      :start="open"
      :origin-of="originOf"
      @seen="onSeen"
      @close="onClose"
    />
  </nav>
</template>

<style scoped>
.ring-edge {
  background: conic-gradient(from 210deg, #f59e0b, #f43f5e, var(--ui-primary), #f59e0b);
}
.story-ring.is-seen .ring-edge {
  background: var(--ui-border-accented);
  padding: 1.5px;
}
.story-ring.is-seen .ring-edge > span {
  padding: 3.5px;
}
.story-ring:focus-visible .ring-edge {
  box-shadow: 0 0 0 2px var(--ui-bg), 0 0 0 4px var(--ui-primary);
}
@media (hover: hover) {
  .story-ring:hover .ring-edge {
    transform: scale(1.04);
  }
}
</style>
