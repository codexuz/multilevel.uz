<script setup lang="ts">
/**
 * Stories, full screen. Tap the right of a slide to go on and the left to go back, hold to pause,
 * swipe sideways to turn to the next or previous story on a cube, swipe down (or Back, or Esc) to
 * close. Photos run for their own time; a video plays to its end. Opens out of the ring it was
 * tapped on and closes back into the current story's ring.
 */
const props = defineProps<{
  stories: StoryCard[]
  start: number
  /** Where a story's ring is on screen (its centre), to open from and close into. */
  originOf?: (storyId: string) => { x: number, y: number } | null
  /** The admin preview: nothing is counted and Back is left alone. */
  preview?: boolean
}>()
const emit = defineEmits<{ close: [], seen: [storyId: string, slideId: string] }>()
const { t, locale } = useI18n()

const reduceMotion = import.meta.client && window.matchMedia('(prefers-reduced-motion: reduce)').matches

// Where we are
const si = ref(Math.max(0, Math.min(props.start, props.stories.length - 1)))
const story = computed(() => props.stories[si.value]!)
const slideIdx = ref(firstUnseen(story.value))
const slide = computed(() => story.value.slides[slideIdx.value]!)
const progress = ref(0)
let elapsed = 0

const ready = ref(false)
const failed = ref(false)
const slowLoad = ref(false)
const paused = ref(false)
const held = ref(false)
const muted = ref(false)
const visible = ref(true)
const closing = ref(false)

// The cube: its turn in degrees (0 faces the current story; -90 shows the next), and its width
const stage = ref<HTMLElement | null>(null)
const width = ref(400)
const height = ref(700)
const turn = ref(0)
const turning = ref(false)
const drop = ref(0)
const dragging = ref(false)
const dropOut = ref(false)

/** Wants to play: nothing holds it. The clock also waits for the slide to load; a video is asked to play before (iOS loads one only then). */
const playing = computed(() => !paused.value && !held.value && !dragging.value && !turning.value && visible.value && !closing.value)
const running = computed(() => playing.value && ready.value)

/** The three faces: previous, current and next stories, each at its slide. */
const faces = computed(() => [-1, 0, 1]
  .map((k) => {
    const s = props.stories[si.value + k]
    if (!s) return null
    return { k, story: s, slide: s.slides[k === 0 ? slideIdx.value : firstUnseen(s)]! }
  })
  .filter(f => !!f))

const shade = (k: number) => Math.min(1, Math.abs(turn.value + k * 90) / 90) * 0.55

// Slides
const video = ref<HTMLVideoElement | null>(null)
const setVideo = (el: unknown, k: number) => {
  if (k === 0) video.value = (el as HTMLVideoElement | null) ?? null
}
let slowTimer: ReturnType<typeof setTimeout> | null = null

function resetSlide() {
  elapsed = 0
  progress.value = 0
  ready.value = false
  failed.value = false
  slowLoad.value = false
  if (slowTimer) clearTimeout(slowTimer)
  slowTimer = setTimeout(() => (slowLoad.value = !ready.value), 350)
  preloadNext()
}
function onReady() {
  ready.value = true
  slowLoad.value = false
}
function onFail() {
  failed.value = true
  ready.value = true
  slowLoad.value = false
}
const imageRef = (el: unknown, k: number) => {
  if (k === 0 && el instanceof HTMLImageElement && el.complete && el.naturalWidth) onReady()
}

/** Each photo's shape (width / height), to fill the screen when it is nearly the screen's shape. */
const shapes = ref<Record<string, number>>({})
function onImageLoad(e: Event, slideId: string, k: number) {
  const el = e.target as HTMLImageElement
  if (el.naturalHeight) shapes.value = { ...shapes.value, [slideId]: el.naturalWidth / el.naturalHeight }
  if (k === 0) onReady()
}
function fillsScreen(slideId: string) {
  const shape = shapes.value[slideId]
  const screen = width.value / Math.max(1, height.value)
  return !!shape && Math.abs(shape - screen) / screen < 0.18
}

function preloadNext() {
  if (!import.meta.client) return
  const nextSlide = story.value.slides[slideIdx.value + 1] ?? props.stories[si.value + 1]?.slides[0]
  if (nextSlide?.kind === 'IMAGE') new Image().src = nextSlide.url
}

watch([si, slideIdx], resetSlide)

// Seen: once a slide has loaded
watch([ready, si, slideIdx], () => {
  if (!ready.value || failed.value) return
  const s = story.value
  if (!s.seen.includes(slide.value.id)) emit('seen', s.id, slide.value.id)
})

// Playing a video along with the clock
async function syncVideo() {
  const v = video.value
  if (!v || slide.value.kind !== 'VIDEO') return
  v.muted = muted.value
  if (!playing.value) return v.pause()
  try {
    await v.play()
  } catch (e) {
    // Sound needs a tap on some phones: play without it.
    if ((e as DOMException)?.name === 'NotAllowedError' && !v.muted) {
      muted.value = true
      v.muted = true
      await v.play().catch(() => {})
    }
  }
}
watch([playing, muted, video], syncVideo)

let raf = 0
let last = 0
function frame(now: number) {
  raf = requestAnimationFrame(frame)
  const dt = last ? Math.min(now - last, 100) : 0
  last = now
  if (!running.value) return
  const s = slide.value
  if (s.kind === 'VIDEO' && !failed.value) {
    const v = video.value
    if (!v) return
    const len = Math.min(Number.isFinite(v.duration) ? v.duration : 0, STORY_VIDEO_MAX_MS / 1000)
    if (len) progress.value = Math.min(1, v.currentTime / len)
    if (len && v.currentTime >= len - 0.05) next()
    return
  }
  const total = s.kind === 'VIDEO' ? STORY_IMAGE_MS.min : s.duration
  elapsed += dt
  progress.value = Math.min(1, elapsed / total)
  if (elapsed >= total) next()
}

// Moving
function next() {
  if (slideIdx.value < story.value.slides.length - 1) slideIdx.value++
  else if (si.value < props.stories.length - 1) turnTo(1)
  else close()
}
function prev() {
  if (slideIdx.value > 0) slideIdx.value--
  else if (si.value > 0) turnTo(-1)
  else resetSlide()
}

/** Turns the cube to the next (1) or previous (-1) story, or back to this one (0). */
function turnTo(dir: -1 | 0 | 1) {
  if (dir !== 0 && reduceMotion) return commit(dir)
  const target = -dir * 90
  pendingDir = dir
  if (Math.abs(turn.value - target) < 0.5) return dir ? commit(dir) : undefined
  turning.value = true
  turn.value = target
  // In case the transition never ends (a hidden tab), finish anyway.
  if (turnTimer) clearTimeout(turnTimer)
  turnTimer = setTimeout(finishTurn, 600)
}
let pendingDir: -1 | 0 | 1 = 0
let turnTimer: ReturnType<typeof setTimeout> | null = null
function onTurned(e: TransitionEvent) {
  if (e.target !== e.currentTarget || e.propertyName !== 'transform') return
  finishTurn()
}
function finishTurn() {
  if (turnTimer) clearTimeout(turnTimer)
  turnTimer = null
  if (!turning.value) return
  if (pendingDir === 0) {
    turning.value = false
    return
  }
  commit(pendingDir)
}
function commit(dir: -1 | 1) {
  turning.value = false
  turn.value = 0
  si.value += dir
  slideIdx.value = dir === 1 ? firstUnseen(story.value) : 0
  pendingDir = 0
}

// Gestures: tap, hold, sideways drag (the cube), drag down (close)
let press: { x: number, y: number, t: number, id: number } | null = null
let mode: 'h' | 'v' | null = null
let holdTimer: ReturnType<typeof setTimeout> | null = null
let wasHeld = false

function onDown(e: PointerEvent) {
  if (closing.value || turning.value || (e.pointerType === 'mouse' && e.button !== 0)) return
  press = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId }
  mode = null
  wasHeld = false
  stage.value?.setPointerCapture(e.pointerId)
  holdTimer = setTimeout(() => {
    held.value = true
    wasHeld = true
  }, 200)
}
function onMove(e: PointerEvent) {
  if (!press || e.pointerId !== press.id) return
  const dx = e.clientX - press.x
  const dy = e.clientY - press.y
  if (!mode) {
    if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) mode = 'h'
    else if (dy > 10 && dy > Math.abs(dx)) mode = 'v'
    if (!mode) return
    if (holdTimer) clearTimeout(holdTimer)
    held.value = false
    dragging.value = true
  }
  if (mode === 'h') {
    const edge = (dx > 0 && si.value === 0) || (dx < 0 && si.value === props.stories.length - 1)
    const deg = (dx / width.value) * 90
    turn.value = Math.max(-90, Math.min(90, edge ? deg * 0.2 : deg))
  } else {
    drop.value = Math.max(0, dy)
  }
}
function onUp(e: PointerEvent) {
  if (!press || e.pointerId !== press.id) return
  if (holdTimer) clearTimeout(holdTimer)
  const dx = e.clientX - press.x
  const dy = e.clientY - press.y
  const ms = Math.max(1, performance.now() - press.t)
  const s = press
  press = null
  dragging.value = false
  if (mode === 'h') {
    const flick = Math.abs(dx) / ms > 0.5
    const dir = dx < 0 ? 1 : -1
    const can = dir === 1 ? si.value < props.stories.length - 1 : si.value > 0
    turnTo(can && (Math.abs(dx) > width.value * 0.28 || flick) ? dir : 0)
  } else if (mode === 'v') {
    if (dy > 110 || dy / ms > 0.6) close('drop')
    else drop.value = 0
  } else if (held.value || wasHeld) {
    held.value = false
  } else if (e.type === 'pointerup') {
    const rect = stage.value!.getBoundingClientRect()
    if (s.x - rect.left < rect.width * 0.3) prev()
    else next()
  }
  mode = null
}

function onKey(e: KeyboardEvent) {
  if (closing.value) return
  if (e.key === 'Escape') close()
  else if (e.key === 'ArrowRight') next()
  else if (e.key === 'ArrowLeft') prev()
  else if (e.key === 'ArrowDown' && si.value < props.stories.length - 1) turnTo(1)
  else if (e.key === 'ArrowUp' && si.value > 0) turnTo(-1)
  else if (e.key === ' ') paused.value = !paused.value
  else return
  e.preventDefault()
}

// Opening out of the ring and closing into it
const root = ref<HTMLElement | null>(null)
const opened = ref(false)
/** Where the stage grows out of and shrinks back into: the ring's centre (the screen's centre when off screen). */
const from = ref<{ x: number, y: number } | null>(null)

let pushed = false
function onPop() {
  pushed = false
  close('back')
}

/** Closes: into the current story's ring when it is on screen, else fading out. */
function close(how: 'button' | 'drop' | 'back' = 'button') {
  if (closing.value) return
  closing.value = true
  if (pushed && how !== 'back') {
    pushed = false
    window.removeEventListener('popstate', onPop)
    history.back()
  }
  if (how === 'drop') {
    // Let it fall away from the finger.
    dropOut.value = true
    drop.value = height.value
  }
  if (how !== 'drop') from.value = props.originOf?.(story.value.id) ?? null
  setTimeout(() => emit('close'), reduceMotion ? 120 : 300)
}

let ro: ResizeObserver | null = null
onMounted(() => {
  from.value = props.originOf?.(story.value.id) ?? null
  requestAnimationFrame(() => requestAnimationFrame(() => (opened.value = true)))

  ro = new ResizeObserver(([entry]) => {
    if (!entry) return
    width.value = entry.contentRect.width
    height.value = entry.contentRect.height
  })
  if (stage.value) ro.observe(stage.value)

  document.documentElement.style.overflow = 'hidden'
  window.addEventListener('keydown', onKey)
  document.addEventListener('visibilitychange', onVisibility)
  if (!props.preview) {
    history.pushState({ ...history.state, storyViewer: true }, '')
    pushed = true
    window.addEventListener('popstate', onPop)
  }
  resetSlide()
  raf = requestAnimationFrame(frame)
  root.value?.focus()
})
function onVisibility() {
  visible.value = document.visibilityState === 'visible'
}
onBeforeUnmount(() => {
  cancelAnimationFrame(raf)
  ro?.disconnect()
  if (holdTimer) clearTimeout(holdTimer)
  if (slowTimer) clearTimeout(slowTimer)
  if (turnTimer) clearTimeout(turnTimer)
  document.documentElement.style.overflow = ''
  window.removeEventListener('keydown', onKey)
  window.removeEventListener('popstate', onPop)
  document.removeEventListener('visibilitychange', onVisibility)
  if (pushed) history.back()
})

/** A link: off the site it opens a new tab (the story waits); a page of the site leaves the viewer. */
function onLink(sl: StorySlide) {
  paused.value = true
  if (sl.linkUrl && isExternalStoryLink(sl.linkUrl)) return
  if (pushed) {
    pushed = false
    window.removeEventListener('popstate', onPop)
    history.replaceState({ ...history.state, storyViewer: undefined }, '')
  }
}
const linkHref = (s: StoryCard, sl: StorySlide) => props.preview ? sl.linkUrl! : `/api/stories/${s.id}/go?s=${sl.id}`

const rel = computed(() => new Intl.RelativeTimeFormat(locale.value, { numeric: 'auto', style: 'narrow' }))
function ago(iso: string) {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000)
  if (mins < 60) return rel.value.format(-Math.max(1, mins), 'minute')
  const hours = Math.round(mins / 60)
  if (hours < 24) return rel.value.format(-hours, 'hour')
  const days = Math.round(hours / 24)
  return days < 7 ? rel.value.format(-days, 'day') : rel.value.format(-Math.round(days / 7), 'week')
}

const chromeHidden = computed(() => held.value || dragging.value)
/** The stage's origin, relative to the stage's own box (centred on the screen). */
const origin = computed(() => {
  if (!from.value || !import.meta.client) return undefined
  const x = from.value.x - (window.innerWidth - width.value) / 2
  const y = from.value.y - (window.innerHeight - height.value) / 2
  return `${Math.round(x)}px ${Math.round(y)}px`
})
const stageStyle = computed(() => {
  if (!drop.value) return origin.value ? { transformOrigin: origin.value } : undefined
  const k = Math.min(1, drop.value / Math.max(1, height.value))
  return { transform: `translate3d(0, ${drop.value}px, 0) scale(${1 - k * 0.3})`, borderRadius: `${Math.min(24, drop.value / 6)}px` }
})
const backdropOpacity = computed(() => (closing.value || !opened.value ? 0 : 1 - Math.min(0.7, drop.value / Math.max(1, height.value))))
</script>

<template>
  <Teleport to="body">
    <div
      ref="root"
      class="story-viewer fixed inset-0 z-[100] grid place-items-center outline-none select-none"
      :class="{ 'is-open': opened, 'is-closing': closing }"
      role="dialog"
      aria-modal="true"
      :aria-label="t('stories.viewer', { title: story.title })"
      :aria-description="t('stories.hint')"
      tabindex="-1"
      data-testid="story-viewer"
    >
      <div
        class="absolute inset-0 bg-neutral-950 transition-opacity duration-200"
        :style="{ opacity: backdropOpacity }"
        aria-hidden="true"
        @click="close()"
      />

      <!-- Desktop: step buttons beside the frame -->
      <UButton
        icon="i-lucide-chevron-left"
        color="neutral"
        variant="solid"
        class="story-step hidden sm:inline-flex absolute rounded-full z-10"
        :style="{ insetInlineEnd: `calc(50% + ${width / 2 + 16}px)` }"
        :aria-label="t('stories.prev')"
        :disabled="si === 0 && slideIdx === 0"
        @click="prev"
      />
      <UButton
        icon="i-lucide-chevron-right"
        color="neutral"
        variant="solid"
        class="story-step hidden sm:inline-flex absolute rounded-full z-10"
        :style="{ insetInlineStart: `calc(50% + ${width / 2 + 16}px)` }"
        :aria-label="t('stories.next')"
        @click="next"
      />

      <div
        ref="stage"
        class="story-stage relative overflow-hidden touch-none bg-black sm:rounded-2xl"
        :class="{ 'is-dropping': (drop > 0 || dragging) && !dropOut }"
        :style="stageStyle"
        @pointerdown="onDown"
        @pointermove="onMove"
        @pointerup="onUp"
        @pointercancel="onUp"
        @contextmenu.prevent
      >
        <div class="story-space absolute inset-0">
          <div
            class="story-cube absolute inset-0"
            :class="{ 'is-turning': turning }"
            :style="{ transform: `translateZ(${-width / 2}px) rotateY(${turn}deg)` }"
            @transitionend="onTurned"
          >
            <section
              v-for="f in faces"
              :key="f.story.id"
              class="story-face absolute inset-0 overflow-hidden bg-black"
              :style="{ transform: `rotateY(${f.k * 90}deg) translateZ(${width / 2}px)` }"
              :aria-hidden="f.k !== 0"
              :data-testid="f.k === 0 ? 'story-face' : undefined"
              :data-story="f.story.id"
              :data-slide="f.k === 0 ? slideIdx : undefined"
            >
              <!-- The story's cover (already loaded for its ring) while the slide loads, so it is never a black screen -->
              <img
                v-if="f.k === 0 && !ready && f.story.coverUrl"
                :src="f.story.coverUrl"
                alt=""
                aria-hidden="true"
                class="absolute inset-0 size-full object-cover scale-110 blur-xl opacity-70"
                draggable="false"
              >
              <!-- The slide -->
              <template v-if="f.slide.kind === 'IMAGE'">
                <img
                  :key="f.slide.id"
                  :src="f.slide.url"
                  alt=""
                  aria-hidden="true"
                  class="absolute inset-0 size-full object-cover scale-125 blur-2xl opacity-60"
                  decoding="async"
                  draggable="false"
                >
                <img
                  :key="`m-${f.slide.id}`"
                  :ref="el => imageRef(el, f.k)"
                  :src="f.slide.url"
                  :alt="f.slide.caption ?? ''"
                  class="absolute inset-0 size-full"
                  :class="fillsScreen(f.slide.id) ? 'object-cover' : 'object-contain'"
                  decoding="async"
                  draggable="false"
                  @load="e => onImageLoad(e, f.slide.id, f.k)"
                  @error="f.k === 0 && onFail()"
                >
              </template>
              <video
                v-else
                :key="`v-${f.slide.id}`"
                :ref="el => setVideo(el, f.k)"
                :src="f.slide.url"
                class="absolute inset-0 size-full object-contain"
                playsinline
                :muted="f.k !== 0 || muted"
                :preload="f.k === 0 ? 'auto' : 'metadata'"
                disablepictureinpicture
                @loadeddata="f.k === 0 && onReady()"
                @playing="f.k === 0 && onReady()"
                @canplay="f.k === 0 && onReady()"
                @waiting="f.k === 0 && (ready = false)"
                @error="f.k === 0 && onFail()"
              />

              <template v-if="f.k === 0">
                <div
                  v-if="failed"
                  class="absolute inset-0 grid place-items-center text-white/80 text-sm gap-2 content-center"
                >
                  <UIcon
                    name="i-lucide-image-off"
                    class="size-8 mx-auto"
                  />
                  {{ t('stories.failed') }}
                </div>
                <UIcon
                  v-else-if="slowLoad && !ready"
                  name="i-lucide-loader-circle"
                  class="absolute top-1/2 left-1/2 -ms-5 -mt-5 size-10 text-white/80 animate-spin"
                />
              </template>

              <!-- Scrims for the bars and the caption -->
              <div
                class="story-chrome pointer-events-none absolute inset-x-0 top-0 h-28 bg-linear-to-b from-black/55 to-transparent"
                :class="{ 'is-hidden': f.k === 0 && chromeHidden }"
              />
              <div
                v-if="f.slide.caption || f.slide.linkUrl"
                class="story-chrome pointer-events-none absolute inset-x-0 bottom-0 h-48 bg-linear-to-t from-black/70 to-transparent"
                :class="{ 'is-hidden': f.k === 0 && chromeHidden }"
              />

              <!-- Bars and header -->
              <div
                class="story-chrome absolute inset-x-0 top-0 px-2.5 pt-[max(0.625rem,env(safe-area-inset-top))]"
                :class="{ 'is-hidden': f.k === 0 && chromeHidden }"
              >
                <div
                  class="flex gap-1"
                  role="progressbar"
                  :aria-label="t('stories.slideOf', { n: (f.k === 0 ? slideIdx : firstUnseen(f.story)) + 1, total: f.story.slides.length })"
                >
                  <div
                    v-for="(sl, i) in f.story.slides"
                    :key="sl.id"
                    class="h-[2.5px] flex-1 rounded-full bg-white/35 overflow-hidden"
                  >
                    <div
                      class="h-full w-full origin-left rtl:origin-right bg-white"
                      :style="{ transform: `scaleX(${f.k !== 0 ? (i < firstUnseen(f.story) ? 1 : 0) : i < slideIdx ? 1 : i === slideIdx ? progress : 0})` }"
                    />
                  </div>
                </div>
                <div class="flex items-center gap-2.5 mt-2.5 ps-1">
                  <span class="relative size-8 shrink-0 rounded-full overflow-hidden ring-1 ring-white/40 bg-white/15 grid place-items-center text-xs font-semibold text-white">
                    <img
                      v-if="f.story.coverUrl"
                      :src="f.story.coverUrl"
                      alt=""
                      class="absolute inset-0 size-full object-cover"
                      draggable="false"
                    >
                    <template v-else>{{ f.story.title.slice(0, 1) }}</template>
                  </span>
                  <p class="min-w-0 flex items-baseline gap-2 text-white text-sm leading-tight">
                    <span class="font-semibold truncate">{{ f.story.title }}</span>
                    <span class="text-white/70 shrink-0">{{ ago(f.story.updatedAt) }}</span>
                  </p>
                  <div
                    v-if="f.k === 0"
                    class="ms-auto flex items-center"
                    @pointerdown.stop
                  >
                    <button
                      v-if="slide.kind === 'VIDEO'"
                      type="button"
                      class="story-icon"
                      :aria-label="muted ? t('stories.unmute') : t('stories.mute')"
                      data-testid="story-mute"
                      @click="muted = !muted"
                    >
                      <UIcon
                        :name="muted ? 'i-lucide-volume-x' : 'i-lucide-volume-2'"
                        class="size-5"
                      />
                    </button>
                    <button
                      type="button"
                      class="story-icon"
                      :aria-label="paused ? t('stories.play') : t('stories.pause')"
                      data-testid="story-pause"
                      @click="paused = !paused"
                    >
                      <UIcon
                        :name="paused ? 'i-lucide-play' : 'i-lucide-pause'"
                        class="size-5"
                      />
                    </button>
                    <button
                      type="button"
                      class="story-icon"
                      :aria-label="t('stories.close')"
                      data-testid="story-close"
                      @click="close()"
                    >
                      <UIcon
                        name="i-lucide-x"
                        class="size-6"
                      />
                    </button>
                  </div>
                </div>
              </div>

              <!-- Caption and link -->
              <div
                v-if="f.slide.caption || f.slide.linkUrl"
                class="story-chrome absolute inset-x-0 bottom-0 px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] flex flex-col items-center gap-4"
                :class="{ 'is-hidden': f.k === 0 && chromeHidden }"
              >
                <p
                  v-if="f.slide.caption"
                  class="self-stretch text-white text-[15px] leading-snug font-medium line-clamp-5 whitespace-pre-line [text-shadow:0_1px_8px_rgb(0_0_0/0.45)]"
                  data-testid="story-caption"
                >
                  {{ f.slide.caption }}
                </p>
                <a
                  v-if="f.slide.linkUrl && f.k === 0"
                  :href="linkHref(f.story, f.slide)"
                  :target="isExternalStoryLink(f.slide.linkUrl) ? '_blank' : undefined"
                  :rel="isExternalStoryLink(f.slide.linkUrl) ? 'noopener' : undefined"
                  class="story-link inline-flex items-center gap-1.5 rounded-full bg-white text-neutral-900 ps-4 pe-3.5 py-2 text-sm font-semibold shadow-[0_4px_18px_rgb(0_0_0/0.28)] max-w-full"
                  data-testid="story-link"
                  @pointerdown.stop
                  @click="onLink(f.slide)"
                >
                  <UIcon
                    :name="isExternalStoryLink(f.slide.linkUrl) ? 'i-lucide-link' : 'i-lucide-arrow-right'"
                    class="size-4 shrink-0"
                  />
                  <span class="truncate">{{ f.slide.linkLabel || t('stories.more') }}</span>
                </a>
              </div>

              <!-- The cube's shading as a face turns away -->
              <div
                class="pointer-events-none absolute inset-0 bg-black"
                :style="{ opacity: shade(f.k) }"
              />
            </section>
          </div>
        </div>

        <div
          v-if="paused && !held"
          class="pointer-events-none absolute inset-0 grid place-items-center"
        >
          <span class="size-16 rounded-full bg-black/40 grid place-items-center text-white backdrop-blur-sm">
            <UIcon
              name="i-lucide-play"
              class="size-7 ms-1"
            />
          </span>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.story-stage {
  width: 100vw;
  height: 100dvh;
  transition: transform 300ms cubic-bezier(.22, .9, .24, 1), border-radius 260ms ease, opacity 220ms ease;
  will-change: transform;
}
.story-stage.is-dropping {
  transition: none;
}
@media (min-width: 640px) {
  .story-stage {
    height: min(calc(100dvh - 3rem), 860px);
    width: auto;
    aspect-ratio: 9 / 16;
    box-shadow: 0 30px 80px -20px rgb(0 0 0 / 0.6);
  }
}
.story-space {
  perspective: 1100px;
  perspective-origin: 50% 50%;
}
.story-cube {
  transform-style: preserve-3d;
}
.story-cube.is-turning {
  transition: transform 420ms cubic-bezier(.3, .7, .2, 1);
}
.story-face {
  backface-visibility: hidden;
  -webkit-backface-visibility: hidden;
}
.story-chrome {
  transition: opacity 180ms ease;
}
.story-chrome.is-hidden {
  opacity: 0;
}
.story-icon {
  display: grid;
  place-items: center;
  width: 2.5rem;
  height: 2.5rem;
  color: white;
  border-radius: 9999px;
  filter: drop-shadow(0 1px 4px rgb(0 0 0 / 0.4));
}
.story-icon:focus-visible,
.story-link:focus-visible {
  outline: 2px solid white;
  outline-offset: 2px;
}
.story-viewer .story-stage {
  opacity: 0;
  transform: scale(0.12);
}
.story-viewer.is-open .story-stage {
  opacity: 1;
  transform: none;
}
.story-viewer.is-closing .story-stage {
  opacity: 0;
  transform: scale(0.12);
}
.story-viewer .story-step {
  opacity: 0;
  transition: opacity 200ms ease;
}
.story-viewer.is-open:not(.is-closing) .story-step {
  opacity: 1;
}
.story-step {
  top: 50%;
  translate: 0 -50%;
}
@media (prefers-reduced-motion: reduce) {
  .story-stage,
  .story-cube.is-turning {
    transition: opacity 150ms ease;
  }
}
</style>
