<script setup lang="ts">
/**
 * The translator (Tarjimon) in Practice Mode (Reading / Listening) and on review pages: select words,
 * press Translate, and this window shows them in Uzbek or Russian (POST /api/translate). It can be
 * moved by its title bar and resized from its corner, with a mouse or a finger, like a text box; the
 * size is remembered on the device. It stays where it was moved or resized to until closed.
 */
type TargetLang = 'uzn_Latn' | 'rus_Cyrl'

const props = defineProps<{
  anchor: { left: number, right: number, top: number, bottom: number }
  text: string
}>()
const emit = defineEmits<{ close: [] }>()

const { t, locale } = useI18n()
const toast = useToast()

const LANG_KEY = 'translator-target'
const SIZE_KEY = 'translator-size'
const targetLang = ref<TargetLang>(locale.value === 'ru' ? 'rus_Cyrl' : 'uzn_Latn')
const loading = ref(false)
const translated = ref('')
const err = ref('')
const copied = ref(false)
let reqSeq = 0

const TARGETS: { value: TargetLang, short: string, name: string }[] = [
  { value: 'uzn_Latn', short: 'UZ', name: 'O‘zbekcha' },
  { value: 'rus_Cyrl', short: 'RU', name: 'Русский' }
]
const targetName = computed(() => TARGETS.find(x => x.value === targetLang.value)!.name)
/** A word or two reads as a dictionary entry (large); a sentence as text. */
const isShort = computed(() => props.text.trim().split(/\s+/).length <= 3)

// ─── Where it is and how big: kept inside the window ───
const DEFAULT_W = 380
const MIN_W = 260
const MIN_H = 190
const MARGIN = 12
const popoverEl = ref<HTMLElement | null>(null)
/** h null: as tall as what it shows, until resized. */
const box = ref<{ x: number, y: number, w: number, h: number | null }>({ x: MARGIN, y: MARGIN, w: DEFAULT_W, h: null })
const dragging = ref(false)
const resizing = ref(false)
/** Moved or resized on purpose: it stays put (a tap elsewhere no longer closes it). */
const pinned = ref(false)

const viewport = () => ({ vw: window.innerWidth, vh: window.innerHeight })

function clampBox(b: typeof box.value) {
  const { vw, vh } = viewport()
  const w = Math.min(Math.max(MIN_W, b.w), vw - MARGIN * 2)
  const h = b.h === null ? null : Math.min(Math.max(MIN_H, b.h), vh - MARGIN * 2)
  const elH = h ?? popoverEl.value?.offsetHeight ?? 220
  return {
    w,
    h,
    x: Math.min(Math.max(MARGIN, b.x), Math.max(MARGIN, vw - w - MARGIN)),
    y: Math.min(Math.max(MARGIN, b.y), Math.max(MARGIN, vh - elH - MARGIN))
  }
}

function placeNearAnchor() {
  const { vw, vh } = viewport()
  const w = Math.min(box.value.w, vw - MARGIN * 2)
  const centre = (props.anchor.left + props.anchor.right) / 2
  const x = centre - w / 2
  const elH = box.value.h ?? popoverEl.value?.offsetHeight ?? 230
  const below = props.anchor.bottom + 10
  const y = below + elH > vh - MARGIN && props.anchor.top > elH + MARGIN ? props.anchor.top - elH - 10 : below
  box.value = clampBox({ ...box.value, x, y, w })
}

watch(() => props.anchor, () => {
  if (!pinned.value) placeNearAnchor()
})

// ─── Moving (title bar) ───
let grabX = 0
let grabY = 0
function onDragStart(e: PointerEvent) {
  if (e.pointerType === 'mouse' && e.button !== 0) return
  if ((e.target as HTMLElement).closest('button, a, input, select, textarea')) return
  e.preventDefault()
  dragging.value = true
  grabX = e.clientX - box.value.x
  grabY = e.clientY - box.value.y
  ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
}
function onDragMove(e: PointerEvent) {
  if (!dragging.value) return
  pinned.value = true
  box.value = clampBox({ ...box.value, x: e.clientX - grabX, y: e.clientY - grabY })
}
function onDragEnd() {
  dragging.value = false
}

// ─── Resizing (corner), both ways ───
let startX = 0
let startY = 0
let startW = 0
let startH = 0
function onResizeStart(e: PointerEvent) {
  if (e.pointerType === 'mouse' && e.button !== 0) return
  e.preventDefault()
  e.stopPropagation()
  resizing.value = true
  startX = e.clientX
  startY = e.clientY
  startW = box.value.w
  startH = popoverEl.value?.offsetHeight ?? MIN_H
  ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
}
function onResizeMove(e: PointerEvent) {
  if (!resizing.value) return
  pinned.value = true
  const { vw, vh } = viewport()
  // Grows to the right and down, never past the window's edge.
  const w = Math.min(Math.max(MIN_W, startW + e.clientX - startX), vw - MARGIN - box.value.x)
  const h = Math.min(Math.max(MIN_H, startH + e.clientY - startY), vh - MARGIN - box.value.y)
  box.value = { ...box.value, w, h }
}
function onResizeEnd() {
  if (!resizing.value) return
  resizing.value = false
  try {
    localStorage.setItem(SIZE_KEY, JSON.stringify({ w: Math.round(box.value.w), h: box.value.h && Math.round(box.value.h) }))
  } catch { /* private mode */ }
}
/** The corner by keyboard: arrows resize by 20px. */
function onResizeKey(e: KeyboardEvent) {
  const d = { ArrowRight: [20, 0], ArrowLeft: [-20, 0], ArrowDown: [0, 20], ArrowUp: [0, -20] }[e.key]
  if (!d) return
  e.preventDefault()
  pinned.value = true
  const h = box.value.h ?? popoverEl.value?.offsetHeight ?? MIN_H
  box.value = clampBox({ ...box.value, w: box.value.w + d[0]!, h: h + d[1]! })
  onResizeEnd()
  resizing.value = false
}

function onWindowResize() {
  box.value = clampBox(box.value)
}

function onOutsidePointerDown(e: PointerEvent) {
  if (pinned.value || dragging.value || resizing.value) return
  if (popoverEl.value && !popoverEl.value.contains(e.target as Node)) emit('close')
}

// ─── Translating ───
async function runTranslate() {
  const q = props.text.trim()
  if (!q) return
  const seq = ++reqSeq
  loading.value = true
  err.value = ''
  translated.value = ''
  try {
    const res = await $fetch<{ translations: string[] }>('/api/translate', {
      method: 'POST',
      body: { text: q, source_lang: 'eng_Latn', target_lang: targetLang.value }
    })
    if (seq !== reqSeq) return
    translated.value = res.translations?.[0] ?? ''
    if (!translated.value) err.value = t('practiceMode.translateEmpty')
  } catch (e) {
    if (seq !== reqSeq) return
    err.value = errorMessage(e, t('practiceMode.translateFailed'))
  } finally {
    if (seq === reqSeq) {
      loading.value = false
      nextTick(() => (box.value = clampBox(box.value)))
    }
  }
}
watch([() => props.text, targetLang], runTranslate)
watch(targetLang, (v) => {
  try {
    localStorage.setItem(LANG_KEY, v)
  } catch { /* private mode */ }
})

async function copyTranslation() {
  if (!translated.value) return
  try {
    await navigator.clipboard.writeText(translated.value)
    copied.value = true
    setTimeout(() => (copied.value = false), 1500)
  } catch {
    toast.add({ title: t('practiceMode.copyFailed'), color: 'warning' })
  }
}
const listen = () => speakWord(props.text)

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') emit('close')
}

onMounted(() => {
  try {
    const lang = localStorage.getItem(LANG_KEY)
    if (lang === 'uzn_Latn' || lang === 'rus_Cyrl') targetLang.value = lang
    const size = JSON.parse(localStorage.getItem(SIZE_KEY) || 'null') as { w?: number, h?: number | null } | null
    if (size?.w) box.value = { ...box.value, w: size.w, h: size.h ?? null }
  } catch { /* defaults */ }
  runTranslate()
  nextTick(placeNearAnchor)
  window.addEventListener('keydown', onKey)
  window.addEventListener('resize', onWindowResize)
  // After the tap that opened it, so that tap does not close it again.
  setTimeout(() => window.addEventListener('pointerdown', onOutsidePointerDown), 0)
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey)
  window.removeEventListener('resize', onWindowResize)
  window.removeEventListener('pointerdown', onOutsidePointerDown)
})
</script>

<template>
  <Teleport to="body">
    <div
      ref="popoverEl"
      class="fixed z-[61] flex flex-col overflow-hidden rounded-2xl bg-default text-default ring ring-default shadow-[0_18px_50px_-12px_rgb(0_0_0/0.28),0_4px_12px_-4px_rgb(0_0_0/0.12)]"
      :class="[(dragging || resizing) && 'ring-2 ring-primary/50 select-none', box.h === null && 'max-h-[min(32rem,calc(100dvh-1.5rem))]']"
      :style="{ left: `${box.x}px`, top: `${box.y}px`, width: `${box.w}px`, height: box.h ? `${box.h}px` : undefined }"
      role="dialog"
      :aria-label="t('practiceMode.translateTitle')"
      data-testid="translate-popover"
      @mousedown.stop
      @mouseup.stop
      @click.stop
    >
      <!-- Title bar: move it from here -->
      <div
        class="flex items-center gap-2 h-11 shrink-0 ps-3 pe-1.5 border-b border-default select-none touch-none"
        :class="dragging ? 'cursor-grabbing' : 'cursor-grab'"
        data-testid="translate-popover-handle"
        @pointerdown="onDragStart"
        @pointermove="onDragMove"
        @pointerup="onDragEnd"
        @pointercancel="onDragEnd"
      >
        <span class="grid place-items-center size-6 rounded-md bg-primary/10 text-primary shrink-0">
          <UIcon
            name="i-lucide-languages"
            class="size-3.5"
          />
        </span>
        <span class="text-sm font-semibold text-highlighted truncate">{{ t('practiceMode.translateTitle') }}</span>

        <div
          class="ms-auto flex items-center gap-1 text-[11px] font-semibold"
          role="radiogroup"
          :aria-label="t('practiceMode.translateInto')"
        >
          <span class="text-dimmed tracking-wide me-0.5">EN</span>
          <UIcon
            name="i-lucide-arrow-right"
            class="size-3 text-dimmed"
          />
          <div class="inline-flex rounded-lg bg-elevated p-0.5 ms-0.5">
            <button
              v-for="l in TARGETS"
              :key="l.value"
              type="button"
              role="radio"
              :aria-checked="targetLang === l.value"
              :aria-label="l.name"
              class="min-w-8 px-1.5 py-1 rounded-md tracking-wide transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-primary"
              :class="targetLang === l.value ? 'bg-default text-highlighted shadow-xs' : 'text-muted hover:text-highlighted'"
              :data-testid="`translate-to-${l.short.toLowerCase()}`"
              @click="targetLang = l.value"
            >
              {{ l.short }}
            </button>
          </div>
        </div>
        <UButton
          icon="i-lucide-x"
          size="sm"
          color="neutral"
          variant="ghost"
          :aria-label="t('common.close')"
          @click="emit('close')"
        />
      </div>

      <!-- What was selected -->
      <section
        class="shrink-0 flex flex-col px-4 pt-3 pb-3 bg-elevated/40 border-b border-default"
        :class="box.h !== null && 'max-h-[42%]'"
      >
        <div class="flex items-center gap-2 mb-1">
          <span class="text-[11px] font-semibold uppercase tracking-wider text-dimmed">English</span>
          <UButton
            icon="i-lucide-volume-2"
            size="xs"
            color="neutral"
            variant="ghost"
            class="-my-1"
            :aria-label="t('practiceMode.listen')"
            :title="t('practiceMode.listen')"
            @click="listen"
          />
        </div>
        <p
          class="min-h-0 text-sm text-toned leading-relaxed overflow-y-auto overscroll-contain select-text"
          :class="box.h === null && 'max-h-24'"
          data-testid="translate-popover-source"
        >
          {{ text }}
        </p>
      </section>

      <!-- The translation -->
      <section
        class="flex-1 min-h-0 flex flex-col px-4 pt-3 pb-4"
        aria-live="polite"
      >
        <div class="flex items-center gap-2 mb-1.5 shrink-0">
          <span class="text-[11px] font-semibold uppercase tracking-wider text-primary">{{ targetName }}</span>
          <UButton
            v-if="translated && !loading"
            :icon="copied ? 'i-lucide-check' : 'i-lucide-copy'"
            :label="copied ? t('practiceMode.copied') : undefined"
            size="xs"
            :color="copied ? 'success' : 'neutral'"
            variant="ghost"
            class="ms-auto -my-1"
            :aria-label="t('common.copy')"
            data-testid="translate-copy"
            @click="copyTranslation"
          />
        </div>

        <div
          v-if="loading"
          class="flex flex-col gap-2 pt-1"
          :aria-label="t('practiceMode.translating')"
        >
          <USkeleton class="h-4 w-4/5" />
          <USkeleton
            v-if="!isShort"
            class="h-4 w-3/5"
          />
        </div>

        <div
          v-else-if="err"
          class="flex items-start gap-2.5 rounded-lg bg-error/8 px-3 py-2.5"
        >
          <UIcon
            name="i-lucide-circle-alert"
            class="size-4 text-error shrink-0 mt-0.5"
          />
          <p class="flex-1 min-w-0 text-sm text-toned">
            {{ err }}
          </p>
          <UButton
            :label="t('common.tryAgain')"
            size="xs"
            color="neutral"
            variant="outline"
            @click="runTranslate"
          />
        </div>

        <p
          v-else
          class="flex-1 min-h-0 overflow-y-auto overscroll-contain text-highlighted select-text break-words"
          :class="isShort ? 'text-xl font-semibold leading-snug' : 'text-[15px] font-medium leading-relaxed'"
          data-testid="translate-popover-result"
        >
          {{ translated }}
        </p>
      </section>

      <!-- Resize from the corner, like a text box -->
      <div
        class="absolute bottom-0 end-0 size-6 grid place-items-end p-1 cursor-nwse-resize touch-none text-dimmed hover:text-muted focus-visible:outline-2 focus-visible:outline-primary rounded-br-2xl"
        role="separator"
        tabindex="0"
        :aria-label="t('practiceMode.resize')"
        :title="t('practiceMode.resize')"
        data-testid="translate-resize"
        @pointerdown="onResizeStart"
        @pointermove="onResizeMove"
        @pointerup="onResizeEnd"
        @pointercancel="onResizeEnd"
        @keydown="onResizeKey"
      >
        <svg
          viewBox="0 0 10 10"
          class="size-2.5"
          aria-hidden="true"
        ><path
          d="M9 1 1 9M9 5 5 9"
          stroke="currentColor"
          stroke-width="1.4"
          stroke-linecap="round"
        /></svg>
      </div>
    </div>
  </Teleport>
</template>
