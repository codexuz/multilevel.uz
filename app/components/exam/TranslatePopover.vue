<script setup lang="ts">
/**
 * Draggable floating inline translator popover shown in Practice Mode (Reading / Listening) and
 * on Review pages when a user selects text and clicks the "Tarjima" button.
 * Calls POST /api/translate (Tilmoch / Tahrirchi) and can be dragged freely across the window.
 */
type TargetLang = 'uzn_Latn' | 'rus_Cyrl'

const props = defineProps<{
  anchor: { left: number, right: number, top: number, bottom: number }
  text: string
}>()
const emit = defineEmits<{ close: [] }>()

const { t, locale } = useI18n()
const toast = useToast()

const targetLang = ref<TargetLang>(locale.value === 'ru' ? 'rus_Cyrl' : 'uzn_Latn')
const loading = ref(false)
const translated = ref('')
const err = ref('')
const copied = ref(false)
let reqSeq = 0

// ─── Viewport-clamped draggable positioning ───
const WIDTH = 360
const MARGIN = 12
const popoverEl = ref<HTMLElement | null>(null)
const pos = ref({ x: MARGIN, y: MARGIN, width: WIDTH })
const dragging = ref(false)
const dragged = ref(false)
let dragOffsetX = 0
let dragOffsetY = 0

function clampToViewport(x: number, y: number, width: number) {
  const vw = typeof window === 'undefined' ? 1024 : window.innerWidth
  const vh = typeof window === 'undefined' ? 768 : window.innerHeight
  const elH = popoverEl.value?.offsetHeight || 220
  const clampedW = Math.min(WIDTH, vw - MARGIN * 2)
  const w = Math.min(width || clampedW, vw - MARGIN * 2)
  return {
    x: Math.min(Math.max(MARGIN, x), Math.max(MARGIN, vw - w - MARGIN)),
    y: Math.min(Math.max(MARGIN, y), Math.max(MARGIN, vh - elH - MARGIN)),
    width: w
  }
}

function placeNearAnchor() {
  const vw = typeof window === 'undefined' ? 1024 : window.innerWidth
  const vh = typeof window === 'undefined' ? 768 : window.innerHeight
  const width = Math.min(WIDTH, vw - MARGIN * 2)
  const centre = (props.anchor.left + props.anchor.right) / 2
  const x = Math.min(Math.max(MARGIN, centre - width / 2), vw - width - MARGIN)
  const elH = popoverEl.value?.offsetHeight || 230
  const below = props.anchor.bottom + 8
  const y = below + elH > vh - MARGIN && props.anchor.top > elH + MARGIN
    ? props.anchor.top - elH - 8
    : below
  pos.value = clampToViewport(x, y, width)
}

watch(() => props.anchor, () => {
  if (!dragged.value) placeNearAnchor()
}, { immediate: true })

function onDragStart(e: PointerEvent) {
  if (e.button !== 0 && e.pointerType === 'mouse') return
  if ((e.target as HTMLElement).closest('button, a, input, select, textarea')) return
  dragging.value = true
  dragOffsetX = e.clientX - pos.value.x
  dragOffsetY = e.clientY - pos.value.y
  window.addEventListener('pointermove', onDragMove)
  window.addEventListener('pointerup', onDragEnd)
  window.addEventListener('pointercancel', onDragEnd)
}

function onDragMove(e: PointerEvent) {
  if (!dragging.value) return
  dragged.value = true
  pos.value = clampToViewport(e.clientX - dragOffsetX, e.clientY - dragOffsetY, pos.value.width)
}

function onDragEnd() {
  dragging.value = false
  window.removeEventListener('pointermove', onDragMove)
  window.removeEventListener('pointerup', onDragEnd)
  window.removeEventListener('pointercancel', onDragEnd)
}

function onResize() {
  pos.value = clampToViewport(pos.value.x, pos.value.y, pos.value.width)
}

function onOutsidePointerDown(e: PointerEvent) {
  // Once the user deliberately drags the translator to a spot on screen, keep it pinned until closed.
  if (dragged.value || dragging.value) return
  if (popoverEl.value && !popoverEl.value.contains(e.target as Node)) {
    emit('close')
  }
}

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
      body: {
        text: q,
        source_lang: 'eng_Latn',
        target_lang: targetLang.value
      }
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
      nextTick(() => {
        pos.value = clampToViewport(pos.value.x, pos.value.y, pos.value.width)
      })
    }
  }
}

watch([() => props.text, targetLang], runTranslate, { immediate: true })

async function copyTranslation() {
  if (!translated.value) return
  try {
    await navigator.clipboard.writeText(translated.value)
    copied.value = true
    setTimeout(() => { copied.value = false }, 1500)
  } catch {
    toast.add({ title: t('common.notSaved'), color: 'warning' })
  }
}

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') emit('close')
}

onMounted(() => {
  nextTick(placeNearAnchor)
  window.addEventListener('keydown', onKey)
  window.addEventListener('resize', onResize)
  // Delay binding so the click that opened the popover doesn't immediately dismiss it.
  setTimeout(() => window.addEventListener('pointerdown', onOutsidePointerDown), 0)
})

onBeforeUnmount(() => {
  onDragEnd()
  window.removeEventListener('keydown', onKey)
  window.removeEventListener('resize', onResize)
  window.removeEventListener('pointerdown', onOutsidePointerDown)
})
</script>

<template>
  <Teleport to="body">
    <div
      ref="popoverEl"
      class="fixed z-[61] rounded-xl border border-default bg-default shadow-xl flex flex-col text-default overflow-hidden"
      :class="dragging ? 'shadow-2xl ring-2 ring-primary/40' : ''"
      :style="{ left: `${pos.x}px`, top: `${pos.y}px`, width: `${pos.width}px` }"
      role="dialog"
      :aria-label="t('practiceMode.translateTitle')"
      data-testid="translate-popover"
      @mousedown.stop
      @mouseup.stop
      @click.stop
    >
      <!-- Draggable Header Bar: Grip + Title + UZ/RU Switch + Close -->
      <div
        class="flex items-center justify-between gap-2 px-3.5 py-2.5 border-b border-default bg-elevated/50 select-none touch-none"
        :class="dragging ? 'cursor-grabbing' : 'cursor-grab'"
        data-testid="translate-popover-handle"
        @pointerdown="onDragStart"
      >
        <div class="flex items-center gap-1.5 text-xs font-bold text-primary">
          <UIcon
            name="i-lucide-grip-horizontal"
            class="size-4 text-muted shrink-0"
          />
          <UIcon
            name="i-lucide-languages"
            class="size-4 shrink-0"
          />
          <span>{{ t('practiceMode.translateTitle') }}</span>
        </div>
        <div class="flex items-center gap-1">
          <div class="inline-flex rounded-lg bg-default p-0.5 ring ring-default text-[11px] font-bold">
            <button
              type="button"
              class="px-2 py-0.5 rounded-md transition-colors cursor-pointer"
              :class="targetLang === 'uzn_Latn' ? 'bg-primary text-inverted' : 'text-muted hover:text-highlighted'"
              @click="targetLang = 'uzn_Latn'"
            >
              UZ
            </button>
            <button
              type="button"
              class="px-2 py-0.5 rounded-md transition-colors cursor-pointer"
              :class="targetLang === 'rus_Cyrl' ? 'bg-primary text-inverted' : 'text-muted hover:text-highlighted'"
              @click="targetLang = 'rus_Cyrl'"
            >
              RU
            </button>
          </div>
          <UButton
            type="button"
            icon="i-lucide-x"
            size="xs"
            color="neutral"
            variant="ghost"
            :aria-label="t('common.close')"
            @click="emit('close')"
          />
        </div>
      </div>

      <!-- Body -->
      <div class="p-3.5 flex flex-col gap-2.5">
        <!-- Original English Selection -->
        <div class="rounded-lg bg-elevated/60 px-2.5 py-2 text-xs text-muted max-h-24 overflow-y-auto leading-relaxed">
          {{ text }}
        </div>

        <!-- Translation Body -->
        <div class="min-h-10 flex flex-col gap-2">
          <div
            v-if="loading"
            class="flex items-center gap-2 text-sm text-muted py-1"
          >
            <UIcon
              name="i-lucide-loader-circle"
              class="size-4 animate-spin text-primary shrink-0"
            />
            <span>{{ t('practiceMode.translating') }}</span>
          </div>

          <div
            v-else-if="err"
            class="flex items-center justify-between gap-2 text-xs text-error"
          >
            <span class="min-w-0">{{ err }}</span>
            <UButton
              type="button"
              :label="t('common.tryAgain')"
              size="xs"
              color="neutral"
              variant="outline"
              @click="runTranslate"
            />
          </div>

          <div
            v-else
            class="flex items-start justify-between gap-2"
          >
            <p
              class="text-sm font-medium text-highlighted leading-relaxed max-h-40 overflow-y-auto flex-1 select-text"
              data-testid="translate-popover-result"
            >
              {{ translated }}
            </p>
            <UButton
              type="button"
              :icon="copied ? 'i-lucide-check' : 'i-lucide-copy'"
              size="xs"
              color="neutral"
              variant="ghost"
              :aria-label="t('common.copy')"
              @click="copyTranslation"
            />
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>
