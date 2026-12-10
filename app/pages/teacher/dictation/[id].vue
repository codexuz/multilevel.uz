<script setup lang="ts">
import type { Visibility } from '#shared/utils/authoring'
import type { DictationMode, DictationPlayback, DictationSegment, DictationSource } from '#shared/utils/dictation'
import { parseWorksheet } from '#shared/utils/dictation-import'
import { uploadFile } from '~/services/http'

/**
 * A dictation's studio (shared/utils/dictation.ts). On the left, the recording (the computer's voice
 * reading a pasted text, an uploaded audio or video file, or a YouTube video) and its segments; in
 * gap-fill mode the teacher clicks the words of each segment that become blanks. It is played segment
 * by segment (each with its times) or as one whole recording (no times needed). A script or a whole
 * worksheet with numbered blanks and its answer key can be pasted in (shared/utils/dictation-import.ts).
 * On the right, its details and sharing. Every change is saved as it is made.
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
  playback: DictationPlayback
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
  playback: d.playback,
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
/** Whether segments have their own times: played one by one from a recording. */
const timed = computed(() => form.source !== 'TTS' && form.playback === 'SEGMENTS')
/** Segments with no times yet, though they need them. */
const untimed = computed(() => (timed.value ? form.segments.filter(s => s.text.trim() && !segmentTimed(s)).length : 0))
const playbacks = computed(() => [
  { value: 'SEGMENTS' as const, label: t('dictation.playbackSegments'), hint: t('dictation.playbackSegmentsHint'), icon: 'i-lucide-list-video' },
  { value: 'WHOLE' as const, label: t('dictation.playbackWhole'), hint: t('dictation.playbackWholeHint'), icon: 'i-lucide-audio-lines' }
])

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
const newSegId = (): string => `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`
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
// ---- Pasting a script or a worksheet (numbered blanks and their answer key) ----
const pasteOpen = ref(false)
const pasteText = ref('')
const pasteKey = ref('')
const pastePlayback = ref<DictationPlayback>(form.playback)
const pastePart = ref(0)
const pasted = computed(() => parseWorksheet(pasteText.value, pasteKey.value, { bySentence: pastePlayback.value === 'SEGMENTS' }))
const pastedPart = computed(() => pasted.value.parts[Math.min(pastePart.value, pasted.value.parts.length - 1)] ?? null)
const partItems = computed(() => pasted.value.parts.map((p, i) => ({
  value: i,
  label: `${/^(?:part|section)\s+\d+/i.exec(p.label ?? '')?.[0] ?? t('dictation.partN', { n: i + 1 })} · ${t('authoring.count.DICTATION_GAPS', { n: p.blanks }, p.blanks)}`
})))
watch(pasteOpen, (open) => {
  if (open) pastePlayback.value = form.playback
})
// A worksheet with numbered blanks is usually played through, like the exam.
watch(() => pasted.value.numbered, (numbered) => {
  if (numbered) pastePlayback.value = 'WHOLE'
})
watch(() => pasted.value.parts.length, () => (pastePart.value = 0))
const numberList = (ns: number[]) => (ns.length > 12 ? `${ns.slice(0, 12).join(', ')}…` : ns.join(', '))
async function applyPaste() {
  const part = pastedPart.value
  if (!part?.segments.length) return
  if (form.segments.some(s => s.text.trim()) && !await confirm({ title: t('dictation.replaceSegments'), confirmLabel: t('dictation.useSegments', { n: part.segments.length }, part.segments.length), color: 'warning' })) return
  form.segments = part.segments.map(s => ({ id: newSegId(), start: 0, end: 0, ...s }))
  form.playback = pastePlayback.value
  const filled = part.blanks - part.missing.length
  if (filled > 0) form.mode = 'GAPS'
  pasteOpen.value = false
  pasteText.value = ''
  pasteKey.value = ''
  toast.add({
    title: t('dictation.imported', { n: part.segments.length }, part.segments.length),
    description: filled ? t('authoring.count.DICTATION_GAPS', { n: filled }, filled) : undefined,
    color: 'success',
    icon: 'i-lucide-check'
  })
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

            <fieldset class="flex flex-col gap-2">
              <legend class="text-sm font-bold text-highlighted mb-2">
                {{ t('dictation.playbackQuestion') }}
              </legend>
              <div
                class="grid sm:grid-cols-2 gap-2"
                role="radiogroup"
                data-testid="dictation-playback"
              >
                <button
                  v-for="pb in playbacks"
                  :key="pb.value"
                  type="button"
                  role="radio"
                  :aria-checked="form.playback === pb.value"
                  class="text-start rounded-lg ring-1 p-3 flex gap-2.5 cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                  :class="form.playback === pb.value ? 'ring-2 ring-primary bg-primary/5' : 'ring-default hover:bg-elevated/60'"
                  :data-testid="`playback-${pb.value.toLowerCase()}`"
                  @click="form.playback = pb.value"
                >
                  <UIcon
                    :name="pb.icon"
                    class="size-5 shrink-0 mt-0.5"
                    :class="form.playback === pb.value ? 'text-primary' : 'text-muted'"
                  />
                  <span class="flex flex-col gap-0.5">
                    <span class="text-sm font-bold text-highlighted">{{ pb.label }}</span>
                    <span class="text-xs text-muted">{{ pb.hint }}</span>
                  </span>
                </button>
              </div>
            </fieldset>
          </section>

          <UAlert
            v-if="untimed"
            :title="t('dictation.untimed', { n: untimed }, untimed)"
            :description="t('dictation.untimedHelp')"
            icon="i-lucide-timer-off"
            color="warning"
            variant="subtle"
            :actions="[{ label: t('dictation.useWhole'), icon: 'i-lucide-audio-lines', color: 'warning', variant: 'solid', onClick: () => { form.playback = 'WHOLE' } }]"
            data-testid="dictation-untimed"
          />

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
                data-testid="dictation-paste-segments"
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
                <UInput
                  :model-value="seg.speaker ?? ''"
                  size="xs"
                  class="w-28"
                  icon="i-lucide-user-round"
                  :maxlength="SPEAKER_MAX"
                  :placeholder="t('dictation.speaker')"
                  :aria-label="t('dictation.speaker')"
                  data-testid="dictation-speaker"
                  @update:model-value="(v: string | number) => (seg.speaker = String(v) || undefined)"
                />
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
                  <UTooltip :text="seg.heading != null ? t('dictation.removeHeading') : t('dictation.addHeading')">
                    <UButton
                      icon="i-lucide-heading"
                      size="xs"
                      color="neutral"
                      :variant="seg.heading != null ? 'soft' : 'ghost'"
                      :aria-label="seg.heading != null ? t('dictation.removeHeading') : t('dictation.addHeading')"
                      :aria-pressed="seg.heading != null"
                      data-testid="dictation-heading-toggle"
                      @click="seg.heading = seg.heading != null ? undefined : ''"
                    />
                  </UTooltip>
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
              <UInput
                v-if="seg.heading != null"
                v-model="seg.heading"
                size="sm"
                :maxlength="HEADING_MAX"
                :placeholder="t('dictation.headingPlaceholder')"
                :aria-label="t('dictation.addHeading')"
                class="w-full"
                :ui="{ base: 'font-extrabold uppercase tracking-wider text-xs' }"
                data-testid="dictation-heading-input"
              />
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
            :label="form.playback === 'WHOLE' ? t('dictation.listensOfWhole') : t('dictation.playsPerSegment')"
            :help="form.playback === 'WHOLE' ? t('dictation.listensHelp') : t('dictation.playsHelp')"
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
      :description="t('dictation.importHelp')"
      :ui="{ content: 'sm:max-w-2xl' }"
    >
      <template #body>
        <div class="flex flex-col gap-4">
          <UFormField :label="t('dictation.importScript')">
            <UTextarea
              v-model="pasteText"
              :rows="9"
              autofocus
              :placeholder="t('dictation.importPlaceholder')"
              class="w-full"
              :ui="{ base: 'font-mono text-xs' }"
              data-testid="dictation-paste-text"
            />
          </UFormField>
          <UFormField
            :label="t('dictation.importKey')"
            :hint="t('dictation.optional')"
            :help="t('dictation.importKeyHelp')"
          >
            <UTextarea
              v-model="pasteKey"
              :rows="3"
              :placeholder="t('dictation.importKeyPlaceholder')"
              class="w-full"
              :ui="{ base: 'font-mono text-xs' }"
              data-testid="dictation-paste-key"
            />
          </UFormField>

          <UFormField
            v-if="pasted.parts.length > 1"
            :label="t('dictation.importWhichPart')"
            :help="t('dictation.importPartsHelp', { n: pasted.parts.length })"
          >
            <USelect
              v-model="pastePart"
              :items="partItems"
              class="w-full"
              data-testid="dictation-paste-part"
            />
          </UFormField>

          <fieldset class="flex flex-col gap-2">
            <legend class="text-sm font-bold text-highlighted mb-2">
              {{ t('dictation.playbackQuestion') }}
            </legend>
            <div
              class="grid sm:grid-cols-2 gap-2"
              role="radiogroup"
            >
              <button
                v-for="pb in playbacks"
                :key="pb.value"
                type="button"
                role="radio"
                :aria-checked="pastePlayback === pb.value"
                class="text-start rounded-lg ring-1 px-3 py-2 flex items-center gap-2 cursor-pointer text-sm font-bold focus-visible:outline-2 focus-visible:outline-primary"
                :class="pastePlayback === pb.value ? 'ring-2 ring-primary bg-primary/5 text-highlighted' : 'ring-default text-toned hover:bg-elevated/60'"
                :data-testid="`paste-playback-${pb.value.toLowerCase()}`"
                @click="pastePlayback = pb.value"
              >
                <UIcon
                  :name="pb.icon"
                  class="size-4"
                />{{ pb.label }}
              </button>
            </div>
          </fieldset>

          <div
            v-if="pastedPart"
            class="rounded-lg bg-elevated/50 ring-1 ring-default p-3 flex flex-col gap-2 text-sm"
            data-testid="dictation-paste-summary"
          >
            <p class="font-bold text-highlighted">
              {{ t('dictation.segments', { n: pastedPart.segments.length }, pastedPart.segments.length) }}
              <template v-if="pastedPart.blanks">
                · {{ t('authoring.count.DICTATION_GAPS', { n: pastedPart.blanks - pastedPart.missing.length }, pastedPart.blanks - pastedPart.missing.length) }}
              </template>
            </p>
            <p
              v-if="pastedPart.missing.length"
              class="text-warning flex items-start gap-1.5"
              data-testid="dictation-paste-missing"
            >
              <UIcon
                name="i-lucide-triangle-alert"
                class="size-4 mt-0.5 shrink-0"
              />{{ pasted.keyFound ? t('dictation.importMissing', { list: numberList(pastedPart.missing) }) : t('dictation.importNoKey', { n: pastedPart.missing.length }, pastedPart.missing.length) }}
            </p>
            <p
              v-if="pastedPart.unused.length"
              class="text-muted flex items-start gap-1.5"
            >
              <UIcon
                name="i-lucide-info"
                class="size-4 mt-0.5 shrink-0"
              />{{ t('dictation.importUnused', { list: numberList(pastedPart.unused) }) }}
            </p>
            <ol class="flex flex-col gap-1 max-h-40 overflow-y-auto text-xs text-toned border-t border-default pt-2">
              <li
                v-for="(seg, si) in pastedPart.segments.slice(0, 6)"
                :key="si"
                class="truncate"
              >
                <span
                  v-if="seg.heading"
                  class="font-extrabold uppercase text-muted me-1.5"
                >{{ seg.heading }} ·</span>
                <strong
                  v-if="seg.speaker"
                  class="text-highlighted"
                >{{ seg.speaker }}: </strong>{{ seg.text }}
              </li>
              <li
                v-if="pastedPart.segments.length > 6"
                class="text-dimmed"
              >
                …
              </li>
            </ol>
          </div>
        </div>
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
            :label="t('dictation.useSegments', { n: pastedPart?.segments.length ?? 0 }, pastedPart?.segments.length ?? 0)"
            :disabled="!pastedPart?.segments.length"
            data-testid="dictation-paste-apply"
            @click="applyPaste"
          />
        </div>
      </template>
    </UModal>
  </div>
</template>
