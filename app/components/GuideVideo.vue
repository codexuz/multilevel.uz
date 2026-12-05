<script setup lang="ts">
/**
 * The video guide of a main page (Tests, Results, My Words, Discover): a glowing button in the
 * corner while the page has a guide the learner has not watched yet (a calm one after), which opens
 * the video large over the page. From there it can shrink to a small player in the corner and keep
 * playing while the learner tries what it shows, on this page or another, and grow back. Admins set
 * the guides in Platform settings.
 *
 * The player is one element whatever its size, so moving between the two never restarts the video.
 */
const route = useRoute()
const { t } = useI18n()
const { visible: widgetShown } = useVocabWidget()
const { data: guides } = useFetch<VideoGuide[]>('/api/guides', { key: 'video-guides', server: false, default: () => [] })

const page = computed(() => guidePageOf(route.path))
const here = computed(() => guides.value?.find(g => g.page === page.value) ?? null)

const PAGE_NAME: Record<GuidePage, string> = { tests: 'nav.tests', results: 'nav.results', words: 'nav.words', discover: 'discover.nav' }
const titleOf = (g: VideoGuide) => g.title || t('guide.titleFor', { page: t(PAGE_NAME[g.page]) })

// What the learner has watched: page → the version (updatedAt) seen, so a new video glows again.
const SEEN_KEY = 'video-guides-seen'
const seen = ref<Record<string, string>>({})
onMounted(() => {
  try {
    seen.value = JSON.parse(localStorage.getItem(SEEN_KEY) || '{}') ?? {}
  } catch {
    seen.value = {}
  }
})
function markSeen(g: VideoGuide) {
  seen.value = { ...seen.value, [g.page]: g.updatedAt }
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify(seen.value))
  } catch { /* private mode: it glows again next time */ }
}
const fresh = computed(() => !!here.value && seen.value[here.value.page] !== here.value.updatedAt)

const current = ref<VideoGuide | null>(null)
const mode = ref<'modal' | 'pip' | null>(null)
const fab = ref<HTMLButtonElement | null>(null)
const closeBtn = ref<{ $el: HTMLElement } | null>(null)
// One guide at a time: while one plays (large or small) the button waits, so it is never under the player.
const showFab = computed(() => !!here.value && !mode.value)

function open(g: VideoGuide) {
  current.value = g
  mode.value = 'modal'
  markSeen(g)
}
function close() {
  const wasModal = mode.value === 'modal'
  mode.value = null
  current.value = null
  if (wasModal) nextTick(() => fab.value?.focus())
}
const shrink = () => (mode.value = 'pip')
const grow = () => (mode.value = 'modal')

watch(mode, (m) => {
  if (m === 'modal') nextTick(() => closeBtn.value?.$el?.focus())
})
// Going to another page keeps the guide playing, small, out of the way.
watch(() => route.path, () => {
  if (mode.value === 'modal') mode.value = 'pip'
})
function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape' && mode.value === 'modal') {
    e.preventDefault()
    close()
  }
}
onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
</script>

<template>
  <div>
    <Transition name="guide-pop">
      <button
        v-if="showFab && here"
        ref="fab"
        type="button"
        class="guide-fab fixed right-5 z-40 inline-flex items-center gap-2 rounded-full bg-primary text-inverted font-bold shadow-overlay cursor-pointer h-12 px-3.5 sm:px-4 hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        :class="widgetShown ? 'bottom-20 max-lg:bottom-36' : 'bottom-5 max-lg:bottom-20'"
        :data-glow="fresh ? 'on' : undefined"
        :aria-label="titleOf(here)"
        :title="titleOf(here)"
        data-testid="guide-fab"
        @click="open(here)"
      >
        <UIcon
          name="i-lucide-circle-play"
          class="guide-fab__icon size-6 shrink-0"
        />
        <span class="max-sm:sr-only">{{ t('guide.watch') }}</span>
      </button>
    </Transition>

    <Teleport to="body">
      <Transition name="guide-fade">
        <div
          v-if="mode === 'modal'"
          class="fixed inset-0 z-[60] bg-black/70 backdrop-blur-sm"
          aria-hidden="true"
          @click="close"
        />
      </Transition>
      <section
        v-if="current && mode"
        :role="mode === 'modal' ? 'dialog' : 'region'"
        :aria-modal="mode === 'modal' ? 'true' : undefined"
        :aria-label="titleOf(current)"
        class="fixed z-[61] flex flex-col bg-default ring ring-default shadow-overlay"
        :class="mode === 'modal'
          ? 'guide-shell--modal inset-x-3 top-1/2 -translate-y-1/2 mx-auto max-w-4xl rounded-2xl p-3 sm:p-4 gap-3'
          : 'guide-shell--pip right-3 sm:right-5 bottom-5 max-lg:bottom-20 w-[min(17rem,calc(100vw-1.5rem))] sm:w-[22rem] rounded-xl p-2 gap-2'"
        :data-mode="mode"
        data-testid="guide-player"
      >
        <header class="flex items-center gap-2 min-w-0">
          <UIcon
            name="i-lucide-circle-play"
            class="size-5 text-primary shrink-0"
            :class="mode === 'pip' && 'size-4'"
          />
          <h2
            class="flex-1 min-w-0 truncate font-bold text-highlighted"
            :class="mode === 'pip' ? 'text-sm' : 'text-base sm:text-lg'"
          >
            {{ titleOf(current) }}
          </h2>
          <UButton
            v-if="mode === 'modal'"
            icon="i-lucide-picture-in-picture-2"
            :label="t('guide.shrink')"
            color="neutral"
            variant="ghost"
            size="sm"
            class="max-sm:hidden"
            data-testid="guide-shrink"
            @click="shrink"
          />
          <UButton
            v-if="mode === 'modal'"
            icon="i-lucide-picture-in-picture-2"
            :aria-label="t('guide.shrink')"
            color="neutral"
            variant="ghost"
            size="sm"
            square
            class="sm:hidden"
            @click="shrink"
          />
          <UButton
            v-else
            icon="i-lucide-maximize-2"
            :aria-label="t('guide.grow')"
            :title="t('guide.grow')"
            color="neutral"
            variant="ghost"
            size="xs"
            square
            data-testid="guide-grow"
            @click="grow"
          />
          <UButton
            ref="closeBtn"
            icon="i-lucide-x"
            :aria-label="t('guide.close')"
            :title="t('guide.close')"
            color="neutral"
            variant="ghost"
            :size="mode === 'pip' ? 'xs' : 'sm'"
            square
            data-testid="guide-close"
            @click="close"
          />
        </header>
        <MediaVideoPlayer
          :key="current.url"
          :src="current.url"
          :title="titleOf(current)"
          autoplay
        />
      </section>
    </Teleport>
  </div>
</template>

<style scoped>
/* A soft ring that keeps leaving the button, and a slow breath of light, until the guide is watched. */
.guide-fab[data-glow] {
  box-shadow:
    0 0 0 0 color-mix(in oklab, var(--ui-primary) 55%, transparent),
    0 8px 28px -6px color-mix(in oklab, var(--ui-primary) 70%, transparent);
  animation: guide-ring 2.2s cubic-bezier(0.22, 1, 0.36, 1) infinite;
}
.guide-fab[data-glow]::after {
  content: '';
  position: absolute;
  inset: -3px;
  border-radius: inherit;
  pointer-events: none;
  box-shadow: 0 0 18px 2px color-mix(in oklab, var(--ui-primary) 60%, transparent);
  animation: guide-breathe 2.2s ease-in-out infinite;
}
.guide-fab[data-glow] .guide-fab__icon {
  animation: guide-nudge 2.2s ease-in-out infinite;
}
@keyframes guide-ring {
  0% { box-shadow: 0 0 0 0 color-mix(in oklab, var(--ui-primary) 55%, transparent), 0 8px 28px -6px color-mix(in oklab, var(--ui-primary) 70%, transparent); }
  70%, 100% { box-shadow: 0 0 0 16px color-mix(in oklab, var(--ui-primary) 0%, transparent), 0 8px 28px -6px color-mix(in oklab, var(--ui-primary) 70%, transparent); }
}
@keyframes guide-breathe {
  0%, 100% { opacity: 0.35; }
  50% { opacity: 1; }
}
@keyframes guide-nudge {
  0%, 60%, 100% { transform: scale(1); }
  30% { transform: scale(1.14); }
}

.guide-pop-enter-active { transition: opacity 0.25s ease, transform 0.35s cubic-bezier(0.34, 1.56, 0.64, 1); }
.guide-pop-leave-active { transition: opacity 0.15s ease, transform 0.15s ease; }
.guide-pop-enter-from, .guide-pop-leave-to { opacity: 0; transform: scale(0.6); }

.guide-fade-enter-active, .guide-fade-leave-active { transition: opacity 0.2s ease; }
.guide-fade-enter-from, .guide-fade-leave-to { opacity: 0; }

.guide-shell--modal { animation: guide-in 0.28s cubic-bezier(0.22, 1, 0.36, 1); }
.guide-shell--pip { animation: guide-dock 0.28s cubic-bezier(0.22, 1, 0.36, 1); }
@keyframes guide-in {
  from { opacity: 0; scale: 0.94; }
}
@keyframes guide-dock {
  from { opacity: 0; translate: 0 12px; scale: 0.92; }
}

@media (prefers-reduced-motion: reduce) {
  .guide-fab[data-glow],
  .guide-fab[data-glow]::after,
  .guide-fab[data-glow] .guide-fab__icon,
  .guide-shell--modal,
  .guide-shell--pip { animation: none; }
  /* Still easy to spot, without the movement. */
  .guide-fab[data-glow] { box-shadow: 0 0 0 4px color-mix(in oklab, var(--ui-primary) 35%, transparent), 0 8px 28px -6px color-mix(in oklab, var(--ui-primary) 70%, transparent); }
  .guide-pop-enter-active, .guide-pop-leave-active { transition: opacity 0.15s ease; }
  .guide-pop-enter-from, .guide-pop-leave-to { transform: none; }
}
</style>
