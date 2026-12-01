<script setup lang="ts">
/**
 * Floating inline translator popover shown in Practice Mode (Reading / Listening) when a user
 * selects text and clicks the "Tarjima" (Translate) button in the selection toolbar.
 * Calls POST /api/translate (Tilmoch / Tahrirchi) and lets the user toggle UZ / RU target language.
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

const WIDTH = 360
const style = computed(() => {
  const vw = typeof window === 'undefined' ? 1024 : window.innerWidth
  const vh = typeof window === 'undefined' ? 768 : window.innerHeight
  const width = Math.min(WIDTH, vw - 24)
  const centre = (props.anchor.left + props.anchor.right) / 2
  const left = Math.min(Math.max(12, centre - width / 2), vw - width - 12)
  const below = props.anchor.bottom + 8
  return below + 250 > vh && props.anchor.top > 260
    ? { left: `${left}px`, bottom: `${vh - props.anchor.top + 8}px`, width: `${width}px` }
    : { left: `${left}px`, top: `${below}px`, width: `${width}px` }
})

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
    if (seq === reqSeq) loading.value = false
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
onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
</script>

<template>
  <Teleport to="body">
    <div
      class="fixed inset-0 z-[60]"
      @mousedown="emit('close')"
    />
    <div
      class="fixed z-[61] rounded-xl border border-default bg-default p-3.5 shadow-xl flex flex-col gap-2.5 text-default"
      :style="style"
      role="dialog"
      :aria-label="t('practiceMode.translateTitle')"
      data-testid="translate-popover"
      @mousedown.stop
      @mouseup.stop
      @click.stop
    >
      <!-- Header: Title + UZ/RU Target Language Switch + Close -->
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-1.5 text-xs font-bold text-primary">
          <UIcon
            name="i-lucide-languages"
            class="size-4"
          />
          <span>{{ t('practiceMode.translateTitle') }}</span>
        </div>
        <div class="flex items-center gap-1">
          <div class="inline-flex rounded-lg bg-elevated p-0.5 ring ring-default text-[11px] font-bold">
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
  </Teleport>
</template>
