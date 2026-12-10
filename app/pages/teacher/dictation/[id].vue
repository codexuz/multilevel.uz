<script setup lang="ts">
import type { Visibility } from '#shared/utils/authoring'
import type { DictationMode, DictationSegment, DictationSource } from '#shared/utils/dictation'
import { uploadFile } from '~/services/http'

/**
 * A dictation's studio (shared/utils/dictation.ts). On the left, the recording (the computer's voice
 * reading a pasted text, an uploaded audio or video file, or a YouTube video) and its segments; in
 * gap-fill mode the teacher clicks the words of each segment that become blanks. On the right, its
 * details and sharing. Every change is saved as it is made.
 */
definePageMeta({ middleware: 'teacher', layout: 'builder' })

interface EditableDictation {
  id: string
  title: string
  description: string | null
  level: string
  category: string | null
  visibility: Visibility
  theme: string
  coverUrl: string | null
  mode: DictationMode
  source: DictationSource
  mediaUrl: string | null
  youtubeUrl: string | null
  audioOnly: boolean
  ttsLang: string
  maxPlays: number
  segments: DictationSegment[]
  ready: boolean
  items: number
  stats: { attempts: number, learners: number, average: number | null }
}

const { t } = useI18n()
const toast = useToast()
const route = useRoute()
const { confirm } = useDialogs()
const id = String(route.params.id ?? '')
const { data, error } = await useFetch<EditableDictation>(`/api/teacher/dictations/${id}`)
if (error.value || !data.value) throw createError({ statusCode: 404, message: t('dictation.notFound'), fatal: true })
useSeoMeta({ title: () => data.value?.title ?? t('authoring.kind.DICTATION'), robots: 'noindex' })

const d = data.value
const form = reactive({
  title: d.title,
  description: d.description ?? '',
  level: d.level,
  category: d.category ?? '',
  visibility: d.visibility,
  coverUrl: d.coverUrl,
  mode: d.mode,
  source: d.source,
  mediaUrl: d.mediaUrl,
  youtubeUrl: d.youtubeUrl ?? '',
  audioOnly: d.audioOnly,
  ttsLang: d.ttsLang,
  maxPlays: d.maxPlays,
  segments: d.segments.map(s => ({ ...s }))
})
const stats = ref(d.stats)

// ---- Saving: every change, a moment after the last one ----
const saveState = ref<'idle' | 'saving' | 'saved' | 'error'>('idle')
let saveTimer: ReturnType<typeof setTimeout> | undefined
let saving: Promise<void> | null = null
let again = false
async function save() {
  if (saving) {
    again = true
    return saving
  }
  if (!form.title.trim()) return
  saveState.value = 'saving'
  saving = (async () => {
    try {
      const r = await $fetch<EditableDictation>(`/api/teacher/dictations/${id}`, {
        method: 'PATCH',
        body: { ...form, youtubeUrl: form.youtubeUrl || null }
      })
      stats.value = r.stats
      saveState.value = 'saved'
    } catch (e) {
      saveState.value = 'error'
      toast.add({ title: t('common.notSaved'), description: errorMessage(e), color: 'error' })
    } finally {
      saving = null
    }
  })()
  await saving
  if (again) {
    again = false
    await save()
  }
}
watch(form, () => {
  clearTimeout(saveTimer)
  saveTimer = setTimeout(save, 700)
}, { deep: true })
onBeforeRouteLeave(async () => {
  if (saveTimer) {
    clearTimeout(saveTimer)
    await save()
  }
})

const ready = computed(() => dictationReady(form.mode, form.segments))
const items = computed(() => dictationItemCount(form.mode, form.segments))
const notReady = computed(() => {
  if (!form.segments.some(s => s.text.trim())) return t('dictation.needText')
  if (form.mode === 'GAPS' && !items.value) return t('dictation.needGaps')
  if (form.source === 'FILE' && !form.mediaUrl) return t('dictation.needFile')
  if (form.source === 'YOUTUBE' && !youtubeId(form.youtubeUrl)) return t('dictation.needYoutube')
  return null
})
const timed = computed(() => form.source !== 'TTS')

// ---- The recording ----
const sources = computed(() => [
  { value: 'TTS' as const, label: t('dictation.sourceTts'), icon: 'i-lucide-audio-lines' },
  { value: 'FILE' as const, label: t('dictation.sourceFile'), icon: 'i-lucide-file-audio' },
  { value: 'YOUTUBE' as const, label: t('dictation.sourceYoutube'), icon: 'i-simple-icons-youtube' }
])
const voices = [
  { label: 'English (UK)', value: 'en-GB' },
  { label: 'English (US)', value: 'en-US' },
  { label: 'English (Australia)', value: 'en-AU' }
]
const media = ref<{ play: (a: number, b: number, r?: number) => Promise<void>, stop: () => void, currentTime: () => number } | null>(null)
const uploading = ref(false)
async function onUpload(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  uploading.value = true
  try {
    const up = await uploadFile(file, { purpose: 'course-media' })
    form.mediaUrl = up.url
    form.audioOnly = false
    toast.add({ title: t('dictation.uploaded'), color: 'success', icon: 'i-lucide-check' })
  } catch (err) {
    toast.add({ title: t('courses.notUploaded'), description: errorMessage(err), color: 'error' })
  } finally {
    uploading.value = false
  }
}
const newSegId = () => `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`
const splitting = ref(false)
async function autoSplit() {
  if (!form.mediaUrl) return
  if (form.segments.some(s => s.text.trim()) && !await confirm({ title: t('dictation.replaceSegments'), confirmLabel: t('dictation.autoSplit'), color: 'warning' })) return
  splitting.value = true
  try {
    const r = await $fetch<{ segments: { start: number, end: number, text: string }[] }>('/api/course-questions/dictation-segments', { method: 'POST', body: { ref: form.mediaUrl } })
    form.segments = r.segments.map(s => ({ ...s, id: newSegId() }))
    toast.add({ title: t('dictation.splitDone', { n: r.segments.length }, r.segments.length), color: 'success' })
  } catch (e) {
    toast.add({ title: t('dictation.splitFailed'), description: errorMessage(e), color: 'error' })
  } finally {
    splitting.value = false
  }
}
const pasteOpen = ref(false)
const pasteText = ref('')
const pastedSentences = computed(() => splitSentences(pasteText.value))
function applyPaste() {
  if (!pastedSentences.value.length) return
  form.segments = pastedSentences.value.map(text => ({ id: newSegId(), start: 0, end: 0, text }))
  pasteOpen.value = false
  pasteText.value = ''
}
function addSegment() {
  const last = form.segments.at(-1)
  const start = last ? last.end : 0
  form.segments.push({ id: newSegId(), start, end: timed.value ? start + 5 : 0, text: '' })
}
async function removeSegment(i: number) {
  const seg = form.segments[i]
  if (seg?.text.trim() && !await confirm({ title: t('dictation.removeSegment'), confirmLabel: t('common.delete'), color: 'error' })) return
  form.segments.splice(i, 1)
}
function moveSegment(i: number, by: -1 | 1) {
  const j = i + by
  if (j < 0 || j >= form.segments.length) return
  const [seg] = form.segments.splice(i, 1)
  form.segments.splice(j, 0, seg!)
}

/** Seconds as m:ss.s */
const fmtTime = (sec: number) => {
  const m = Math.floor(sec / 60)
  const rest = sec - m * 60
  return `${m}:${rest < 10 ? '0' : ''}${rest.toFixed(1)}`
}
function parseTime(v: string): number | null {
  const parts = v.trim().split(':').map(x => x.trim())
  if (!parts.length || parts.some(x => !/^\d+(\.\d+)?$/.test(x))) return null
  return Math.round(parts.reduce((acc, x) => acc * 60 + Number(x), 0) * 10) / 10
}
function setTime(seg: DictationSegment, which: 'start' | 'end', v: string) {
  const n = parseTime(v)
  if (n != null) seg[which] = n
}
function markNow(seg: DictationSegment, which: 'start' | 'end') {
  if (media.value) seg[which] = Math.round(media.value.currentTime() * 10) / 10
}
const previewing = ref<string | null>(null)
function preview(seg: DictationSegment) {
  if (previewing.value === seg.id) {
    stop()
    return
  }
  previewing.value = seg.id
  if (form.source === 'TTS') speakDictation(dictationPlainText(seg.text), form.ttsLang, 1, () => (previewing.value = null))
  else media.value?.play(seg.start, seg.end)
}
function stop() {
  previewing.value = null
  stopDictationVoice()
  media.value?.stop()
}
onBeforeUnmount(stopDictationVoice)

// ---- Blanks (gap-fill): click a word to blank it ----
const tokensOf = (text: string) => gapTokens(text).map((k, i) => ({ ...k, i }))
function toggleWord(seg: DictationSegment, index: number) {
  seg.text = toggleGap(seg.text, index)
}
const modes = computed(() => [
  { value: 'FULL' as const, label: t('dictation.modeFull'), icon: 'i-lucide-pen-line' },
  { value: 'GAPS' as const, label: t('dictation.modeGaps'), icon: 'i-lucide-text-cursor-input' }
])

// ---- Title, sharing, deleting ----
function saveTitle() {
  if (!form.title.trim()) form.title = d.title
}
const levelItems = CEFR_LEVELS.map(l => ({ label: l, value: l as string }))
const categoryItems = ['IELTS', 'Multilevel', 'General English', 'Academic', 'Business', 'Stories', 'News']
async function remove() {
  if (!await confirm({ title: t('dictation.deleteConfirm'), description: t('dictation.deleteText'), confirmLabel: t('common.delete'), color: 'error' })) return
  try {
    clearTimeout(saveTimer)
    saveTimer = undefined
    await $fetch(`/api/teacher/dictations/${id}`, { method: 'DELETE' })
    await navigateTo('/teacher/library?kind=DICTATION')
  } catch (e) {
    toast.add({ title: t('common.notSaved'), description: errorMessage(e), color: 'error' })
  }
}
const menu = computed(() => [[
  { label: t('dictation.deleteConfirm'), icon: 'i-lucide-trash-2', color: 'error' as const, onSelect: remove }
]])
const playTo = `/discover/dictation/${id}`
async function openPreview() {
  clearTimeout(saveTimer)
  await save()
  await navigateTo(playTo)
}
// Homework: set it to groups (saved first, so the groups get what is on screen).
const assignOpen = ref(false)
async function openAssign() {
  clearTimeout(saveTimer)
  await save()
  assignOpen.value = true
}
</script>

<template>
  <div class="flex-1 flex flex-col lg:min-h-0">
    <!-- Top bar -->
    <header class="flex flex-wrap items-center gap-2 px-3 sm:px-4 py-2.5 border-b border-default shrink-0">
      <UButton
        icon="i-lucide-arrow-left"
        color="neutral"
        variant="ghost"
        size="sm"
        to="/teacher/library?kind=DICTATION"
        :aria-label="t('authoring.backToLibrary')"
      />
      <span
        class="hidden sm:grid place-items-center size-8 rounded-lg shrink-0"
        :class="CONTENT_META.DICTATION.tint"
      >
        <UIcon
          :name="CONTENT_META.DICTATION.icon"
          class="size-4"
        />
      </span>
      <label
        class="sr-only"
        for="dictation-title"
      >{{ t('authoring.title') }}</label>
      <input
        id="dictation-title"
        v-model="form.title"
        :maxlength="TITLE_MAX"
        :placeholder="t('dictation.namePlaceholder')"
        class="flex-1 min-w-0 max-w-md rounded-lg ring-1 ring-default bg-elevated/40 px-3 py-1.5 text-sm font-bold text-highlighted placeholder:text-dimmed focus:outline-none focus:ring-primary"
        data-testid="dictation-title"
        @blur="saveTitle"
        @keydown.enter="($event.target as HTMLInputElement).blur()"
      >
      <div
        class="inline-flex rounded-lg ring-1 ring-default p-0.5 bg-elevated/40"
        role="radiogroup"
        :aria-label="t('dictation.kindQuestion')"
      >
        <button
          v-for="m in modes"
          :key="m.value"
          type="button"
          role="radio"
          :aria-checked="form.mode === m.value"
          class="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-bold cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-primary"
          :class="form.mode === m.value ? 'bg-primary text-inverted shadow-xs' : 'text-muted hover:text-highlighted'"
          :data-testid="`studio-mode-${m.value.toLowerCase()}`"
          @click="form.mode = m.value"
        >
          <UIcon
            :name="m.icon"
            class="size-3.5"
          />{{ m.label }}
        </button>
      </div>
      <span
        class="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold ring-1"
        :class="form.visibility === 'PUBLIC' ? 'text-success ring-success/30 bg-success/10' : 'text-toned ring-default bg-elevated/50'"
      >
        <UIcon
          :name="form.visibility === 'PUBLIC' ? 'i-lucide-globe' : 'i-lucide-lock'"
          class="size-3.5"
        />{{ form.visibility === 'PUBLIC' ? t('authoring.public') : t('authoring.private') }}
      </span>
      <span
        class="hidden md:inline-flex items-center gap-1 text-xs text-muted min-w-[5.5rem]"
        aria-live="polite"
        data-testid="dictation-save-state"
      >
        <template v-if="saveState === 'saving'">
          <UIcon
            name="i-lucide-loader-circle"
            class="size-3.5 animate-spin"
          />{{ t('authoring.studio.saving') }}
        </template>
        <template v-else-if="saveState === 'saved'">
          <UIcon
            name="i-lucide-cloud-check"
            class="size-3.5"
          />{{ t('authoring.studio.saved') }}
        </template>
        <span
          v-else-if="saveState === 'error'"
          class="text-error"
        >{{ t('common.notSaved') }}</span>
      </span>
      <div class="ms-auto flex items-center gap-1.5">
        <UTooltip
          :text="notReady ?? t('dictation.tryIt')"
        >
          <UButton
            :label="t('authoring.studio.preview')"
            icon="i-lucide-play"
            color="neutral"
            variant="outline"
            size="sm"
            :disabled="!ready"
            data-testid="dictation-preview"
            @click="openPreview"
          />
        </UTooltip>
        <UButton
          :label="t('authoring.assign.button')"
          icon="i-lucide-send"
          size="sm"
          :disabled="!ready"
          data-testid="dictation-assign"
          @click="openAssign"
        />
        <UDropdownMenu
          :items="menu"
          :content="{ align: 'end' }"
        >
          <UButton
            icon="i-lucide-ellipsis-vertical"
            color="neutral"
            variant="ghost"
            size="sm"
            :aria-label="t('authoring.studio.more')"
          />
        </UDropdownMenu>
      </div>
    </header>

    <div class="flex-1 grid lg:grid-cols-[1fr_20rem] lg:min-h-0">
      <!-- The recording and its segments -->
      <main class="p-4 sm:p-6 flex flex-col gap-5 lg:overflow-y-auto">
        <div class="w-full max-w-3xl mx-auto flex flex-col gap-5">
          <UAlert
            v-if="notReady"
            :title="notReady"
            icon="i-lucide-info"
            color="warning"
            variant="subtle"
            data-testid="dictation-not-ready"
          />

          <section class="rounded-[var(--card-radius)] ring-1 ring-default bg-default p-4 flex flex-col gap-4">
            <div class="flex flex-wrap items-center gap-2">
              <h2 class="font-extrabold text-highlighted me-auto">
                {{ t('dictation.recording') }}
              </h2>
              <UTabs
                v-model="form.source"
                :items="sources"
                :content="false"
                size="xs"
                data-testid="dictation-source"
              />
            </div>

            <template v-if="form.source === 'TTS'">
              <p class="text-sm text-muted">
                {{ t('dictation.ttsHelp') }}
              </p>
              <div class="flex flex-wrap items-center gap-2">
                <USelect
                  v-model="form.ttsLang"
                  :items="voices"
                  size="sm"
                  class="w-44"
                  :aria-label="t('dictation.voice')"
                />
                <UButton
                  :label="t('dictation.pasteText')"
                  icon="i-lucide-clipboard-paste"
                  size="sm"
                  data-testid="dictation-paste"
                  @click="pasteOpen = true"
                />
              </div>
            </template>

            <template v-else-if="form.source === 'FILE'">
              <div class="flex flex-wrap items-center gap-2">
                <label class="cursor-pointer">
                  <UButton
                    as="span"
                    :label="uploading ? t('dictation.uploading') : (form.mediaUrl ? t('dictation.replaceFile') : t('dictation.uploadFile'))"
                    icon="i-lucide-upload"
                    size="sm"
                    variant="outline"
                    :loading="uploading"
                  />
                  <input
                    type="file"
                    accept="audio/*,video/mp4,video/webm,video/quicktime"
                    class="sr-only"
                    data-testid="dictation-upload"
                    @change="onUpload"
                  >
                </label>
                <UButton
                  :label="t('dictation.autoSplit')"
                  icon="i-lucide-sparkles"
                  size="sm"
                  :loading="splitting"
                  :disabled="!form.mediaUrl"
                  data-testid="dictation-autosplit"
                  @click="autoSplit"
                />
                <span class="text-xs text-muted basis-full">{{ t('dictation.fileHelp') }}</span>
              </div>
            </template>

            <UFormField
              v-else
              :label="t('dictation.youtubeLink')"
            >
              <UInput
                v-model="form.youtubeUrl"
                placeholder="https://www.youtube.com/watch?v=…"
                icon="i-simple-icons-youtube"
                class="w-full"
                data-testid="dictation-youtube"
              />
            </UFormField>

            <LmsSegmentMedia
              v-if="(form.source === 'FILE' && form.mediaUrl) || (form.source === 'YOUTUBE' && youtubeId(form.youtubeUrl))"
              :key="`${form.source}-${form.mediaUrl}-${form.youtubeUrl}`"
              ref="media"
              :src="form.source === 'FILE' ? form.mediaUrl : null"
              :youtube-url="form.source === 'YOUTUBE' ? form.youtubeUrl : null"
              controls
              @ended="previewing = null"
            />
            <USwitch
              v-if="(form.source === 'FILE' && isVideoFile(form.mediaUrl)) || (form.source === 'YOUTUBE' && youtubeId(form.youtubeUrl))"
              v-model="form.audioOnly"
              :label="t('dictation.audioOnly')"
              :description="t('dictation.audioOnlyHelp')"
            />
          </section>

          <!-- Segments -->
          <section class="flex flex-col gap-3">
            <div class="flex flex-wrap items-center gap-2">
              <h2 class="font-extrabold text-highlighted me-auto">
                {{ t('dictation.segments', { n: form.segments.length }, form.segments.length) }}
                <span
                  v-if="form.mode === 'GAPS'"
                  class="ms-1 text-sm font-bold text-muted"
                >· {{ t('authoring.count.DICTATION_GAPS', { n: items }, items) }}</span>
              </h2>
              <UButton
                v-if="form.source !== 'TTS'"
                :label="t('dictation.pasteText')"
                icon="i-lucide-clipboard-paste"
                size="xs"
                color="neutral"
                variant="outline"
                @click="pasteOpen = true"
              />
              <UButton
                :label="t('dictation.addSegment')"
                icon="i-lucide-plus"
                size="xs"
                color="neutral"
                variant="outline"
                data-testid="dictation-add"
                @click="addSegment"
              />
            </div>
            <p
              v-if="form.mode === 'FULL' && form.segments.length"
              class="text-sm text-muted flex items-start gap-2"
            >
              <UIcon
                name="i-lucide-spell-check"
                class="size-4 mt-0.5 shrink-0 text-primary"
              />{{ t('dictation.spellingsHelp') }}
            </p>
            <p
              v-else-if="form.mode === 'GAPS' && form.segments.length"
              class="text-sm text-muted flex items-start gap-2"
            >
              <UIcon
                name="i-lucide-mouse-pointer-click"
                class="size-4 mt-0.5 shrink-0 text-primary"
              />{{ t('dictation.gapsHelp') }}
            </p>

            <UEmpty
              v-if="!form.segments.length"
              icon="i-lucide-audio-lines"
              :title="t('dictation.noSegments')"
              :description="form.source === 'TTS' ? t('dictation.noSegmentsTts') : form.source === 'FILE' ? t('dictation.noSegmentsFile') : t('dictation.noSegmentsYoutube')"
              :actions="[
                ...(form.source === 'FILE' && form.mediaUrl ? [{ label: t('dictation.autoSplit'), icon: 'i-lucide-sparkles', loading: splitting, onClick: autoSplit }] : []),
                { label: t('dictation.pasteText'), icon: 'i-lucide-clipboard-paste', color: 'neutral' as const, variant: 'outline' as const, onClick: () => { pasteOpen = true } },
                { label: t('dictation.addSegment'), icon: 'i-lucide-plus', color: 'neutral' as const, variant: 'ghost' as const, onClick: addSegment }
              ]"
              variant="naked"
            />

            <article
              v-for="(seg, i) in form.segments"
              :key="seg.id"
              class="rounded-xl ring-1 ring-default bg-default p-3 flex flex-col gap-2.5"
              data-testid="dictation-segment"
            >
              <div class="flex flex-wrap items-center gap-1.5">
                <span class="grid place-items-center size-6 rounded-md bg-elevated text-xs font-extrabold text-toned tabular-nums">{{ i + 1 }}</span>
                <template v-if="timed">
                  <UInput
                    :model-value="fmtTime(seg.start)"
                    size="xs"
                    class="w-20 font-mono"
                    :aria-label="t('dictation.start')"
                    @change="(e: Event) => setTime(seg, 'start', (e.target as HTMLInputElement).value)"
                  />
                  <UTooltip :text="t('dictation.setFromPlayer')">
                    <UButton
                      icon="i-lucide-map-pin"
                      size="xs"
                      color="neutral"
                      variant="ghost"
                      :aria-label="t('dictation.setFromPlayer')"
                      @click="markNow(seg, 'start')"
                    />
                  </UTooltip>
                  <span class="text-dimmed">–</span>
                  <UInput
                    :model-value="fmtTime(seg.end)"
                    size="xs"
                    class="w-20 font-mono"
                    :aria-label="t('dictation.end')"
                    @change="(e: Event) => setTime(seg, 'end', (e.target as HTMLInputElement).value)"
                  />
                  <UTooltip :text="t('dictation.setFromPlayer')">
                    <UButton
                      icon="i-lucide-map-pin"
                      size="xs"
                      color="neutral"
                      variant="ghost"
                      :aria-label="t('dictation.setFromPlayer')"
                      @click="markNow(seg, 'end')"
                    />
                  </UTooltip>
                </template>
                <span
                  v-if="form.mode === 'GAPS'"
                  class="text-xs font-bold"
                  :class="countGaps(seg.text) ? 'text-primary' : 'text-dimmed'"
                >{{ t('authoring.count.DICTATION_GAPS', { n: countGaps(seg.text) }, countGaps(seg.text)) }}</span>
                <div class="ms-auto flex items-center gap-0.5">
                  <UButton
                    :icon="previewing === seg.id ? 'i-lucide-square' : 'i-lucide-play'"
                    size="xs"
                    color="neutral"
                    variant="outline"
                    :aria-label="previewing === seg.id ? t('dictation.stop') : t('dictation.listen')"
                    :disabled="form.source === 'TTS' ? !seg.text.trim() : !media"
                    @click="preview(seg)"
                  />
                  <UButton
                    icon="i-lucide-arrow-up"
                    size="xs"
                    color="neutral"
                    variant="ghost"
                    :disabled="i === 0"
                    :aria-label="t('dictation.moveUp')"
                    @click="moveSegment(i, -1)"
                  />
                  <UButton
                    icon="i-lucide-arrow-down"
                    size="xs"
                    color="neutral"
                    variant="ghost"
                    :disabled="i === form.segments.length - 1"
                    :aria-label="t('dictation.moveDown')"
                    @click="moveSegment(i, 1)"
                  />
                  <UButton
                    icon="i-lucide-trash-2"
                    size="xs"
                    color="error"
                    variant="ghost"
                    :aria-label="t('common.delete')"
                    @click="removeSegment(i)"
                  />
                </div>
              </div>
              <UTextarea
                v-model="seg.text"
                :rows="1"
                autoresize
                :maxlength="DICTATION_SEGMENT_MAX"
                :placeholder="t('dictation.segmentText')"
                class="w-full"
                data-testid="dictation-segment-text"
              />
              <!-- Gap-fill: the words, each a button that blanks it -->
              <div
                v-if="form.mode === 'GAPS' && seg.text.trim()"
                class="rounded-lg bg-elevated/50 px-2.5 py-2 leading-9 text-[15px]"
                data-testid="dictation-gap-words"
              >
                <template
                  v-for="k in tokensOf(seg.text)"
                  :key="k.i"
                >
                  <span v-if="k.t === 'space'">{{ ' ' }}</span>
                  <button
                    v-else-if="k.t === 'gap'"
                    type="button"
                    class="inline-flex items-center gap-1 rounded-md bg-primary px-1.5 py-0.5 font-bold text-inverted leading-6 cursor-pointer hover:bg-primary/85 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary"
                    :aria-label="t('dictation.unblank', { w: gapAnswers(k.s)[0] })"
                    data-testid="gap-on"
                    @click="toggleWord(seg, k.i)"
                  >
                    {{ gapAnswers(k.s).join(' / ') }}
                  </button>
                  <button
                    v-else
                    type="button"
                    class="rounded-md px-0.5 leading-6 cursor-pointer text-default hover:bg-primary/15 hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary"
                    data-testid="gap-word"
                    @click="toggleWord(seg, k.i)"
                  >
                    {{ k.s }}
                  </button>
                </template>
              </div>
            </article>
          </section>
        </div>
      </main>

      <!-- Details and sharing -->
      <aside class="border-t lg:border-t-0 lg:border-s border-default bg-elevated/30 p-4 sm:p-5 flex flex-col gap-5 lg:overflow-y-auto">
        <section class="flex flex-col gap-3">
          <h2 class="text-xs font-extrabold uppercase tracking-wider text-muted">
            {{ t('dictation.details') }}
          </h2>
          <UFormField :label="t('authoring.level')">
            <USelect
              v-model="form.level"
              :items="levelItems"
              class="w-full"
            />
          </UFormField>
          <UFormField :label="t('discover.category')">
            <UInputMenu
              v-model="form.category"
              :items="categoryItems"
              create-item
              class="w-full"
              @create="(v: string) => (form.category = v)"
            />
          </UFormField>
          <UFormField
            :label="t('authoring.description')"
            :hint="`${form.description.length}/${DESCRIPTION_MAX}`"
          >
            <UTextarea
              v-model="form.description"
              :rows="3"
              autoresize
              :maxlength="DESCRIPTION_MAX"
              :placeholder="t('dictation.descriptionPlaceholder')"
              class="w-full"
            />
          </UFormField>
          <UFormField
            :label="t('dictation.playsPerSegment')"
            :help="t('dictation.playsHelp')"
          >
            <UInputNumber
              v-model="form.maxPlays"
              :min="0"
              :max="20"
              class="w-full"
            />
          </UFormField>
          <AuthoringImageSlot
            v-model="form.coverUrl"
            :label="t('authoring.settings.cover')"
            :suggest="form.title"
          />
        </section>

        <section class="flex flex-col gap-2">
          <h2 class="text-xs font-extrabold uppercase tracking-wider text-muted">
            {{ t('authoring.visibility') }}
          </h2>
          <AuthoringVisibilityChoice
            v-model="form.visibility"
            compact
          />
        </section>

        <section
          class="flex flex-col gap-2"
          data-testid="dictation-stats"
        >
          <h2 class="text-xs font-extrabold uppercase tracking-wider text-muted">
            {{ t('dictation.howItGoes') }}
          </h2>
          <dl class="grid grid-cols-3 gap-2 text-center">
            <div class="rounded-lg bg-default ring-1 ring-default p-2">
              <dt class="text-[11px] text-muted">
                {{ t('dictation.statTries') }}
              </dt>
              <dd class="text-lg font-black text-highlighted tabular-nums">
                {{ stats.attempts }}
              </dd>
            </div>
            <div class="rounded-lg bg-default ring-1 ring-default p-2">
              <dt class="text-[11px] text-muted">
                {{ t('dictation.statLearners') }}
              </dt>
              <dd class="text-lg font-black text-highlighted tabular-nums">
                {{ stats.learners }}
              </dd>
            </div>
            <div class="rounded-lg bg-default ring-1 ring-default p-2">
              <dt class="text-[11px] text-muted">
                {{ t('dictation.statAverage') }}
              </dt>
              <dd class="text-lg font-black text-highlighted tabular-nums">
                {{ stats.average == null ? '–' : `${stats.average}%` }}
              </dd>
            </div>
          </dl>
        </section>
      </aside>
    </div>

    <AuthoringAssignModal
      :id="id"
      v-model:open="assignOpen"
      kind="DICTATION"
      :title="form.title"
      :blocked="notReady"
    />
    <UModal
      v-model:open="pasteOpen"
      :title="t('dictation.pasteText')"
      :description="timed ? t('dictation.pasteHelpTimed') : t('dictation.pasteHelp')"
    >
      <template #body>
        <UTextarea
          v-model="pasteText"
          :rows="8"
          autofocus
          :placeholder="t('dictation.pastePlaceholder')"
          class="w-full"
          data-testid="dictation-paste-text"
        />
        <p class="text-xs text-muted mt-2">
          {{ t('dictation.pasteFound', { n: pastedSentences.length }, pastedSentences.length) }}
        </p>
      </template>
      <template #footer>
        <div class="flex justify-end gap-2 w-full">
          <UButton
            :label="t('common.cancel')"
            color="neutral"
            variant="ghost"
            @click="pasteOpen = false"
          />
          <UButton
            :label="t('dictation.useSentences', { n: pastedSentences.length }, pastedSentences.length)"
            :disabled="!pastedSentences.length"
            data-testid="dictation-paste-apply"
            @click="applyPaste"
          />
        </div>
      </template>
    </UModal>
  </div>
</template>
