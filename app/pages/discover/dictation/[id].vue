<script setup lang="ts">
import type { DictationMode, DictationSource } from '#shared/utils/dictation'

/**
 * Playing a dictation (shared/utils/dictation.ts). Each segment is played on its own, a set number of
 * times. FULL: each is typed out in a box, then marked word by word. GAPS: the script is shown with
 * its blanks as boxes in the text. Checking marks it on the server, which then shows the answers.
 */
type Part = { t: 'text', s: string } | { t: 'gap', id: string, words: number }
interface PlayerSegment { id: string, start: number, end: number, speak: string | null, parts: Part[] | null }
interface PlayerDictation {
  id: string
  title: string
  description: string | null
  level: string
  category: string | null
  visibility: string
  mode: DictationMode
  source: DictationSource
  mediaUrl: string | null
  youtubeUrl: string | null
  audioOnly: boolean
  ttsLang: string
  maxPlays: number
  author: string | null
  editable: boolean
  ready: boolean
  items: number
  best: number | null
  attempts: number
  segments: PlayerSegment[]
}
interface CheckResult {
  percent: number
  best: number
  xp: number
  segments: Record<string, { expected: string, given: string, diff: Array<{ word: string, status: 'match' | 'missing' | 'extra' }>, accuracy: number, exact: boolean }> | null
  gaps: Record<string, { given: string, answer: string, right: boolean }> | null
  script: Array<{ id: string, text: string }>
}

const { t } = useI18n()
const toast = useToast()
const route = useRoute()
const id = String(route.params.id ?? '')
const { data, error } = await useFetch<PlayerDictation>(`/api/dictations/${id}`)
if (error.value || !data.value) throw createError({ statusCode: 404, message: t('dictation.notFound'), fatal: true })
const dict = computed(() => data.value!)
useSeoMeta({ title: () => `${dict.value.title} · ${t('discover.nav')}`, robots: 'noindex' })

const answers = ref<Record<string, string>>({})
const result = ref<CheckResult | null>(null)
const rate = ref(1)
const plays = ref<Record<string, number>>({})
const playing = ref<string | null>(null)
const media = ref<{ play: (a: number, b: number, r?: number) => Promise<void>, stop: () => void } | null>(null)
const isTts = computed(() => dict.value.source === 'TTS')

const left = (segId: string) => (dict.value.maxPlays ? Math.max(0, dict.value.maxPlays - (plays.value[segId] ?? 0)) : null)
const allLeft = computed(() => dict.value.segments.every(s => left(s.id) !== 0))

function stop() {
  playing.value = null
  stopDictationVoice()
  media.value?.stop()
}
/** Plays one segment; while marking (after Check) as often as they like. */
function play(seg: PlayerSegment) {
  if (playing.value === seg.id) return stop()
  const review = !!result.value
  if (!review && left(seg.id) === 0) return
  if (!review) plays.value = { ...plays.value, [seg.id]: (plays.value[seg.id] ?? 0) + 1 }
  playing.value = seg.id
  if (isTts.value) speakDictation(review ? scriptOf(seg.id) : seg.speak ?? '', dict.value.ttsLang, rate.value, () => (playing.value = null))
  else media.value?.play(seg.start, seg.end, rate.value)
}
/** The whole recording in one go: a play of every segment. */
function playAll() {
  if (playing.value === 'all') return stop()
  if (!result.value && !allLeft.value) return
  const segs = dict.value.segments
  if (!segs.length) return
  if (!result.value) plays.value = Object.fromEntries(segs.map(s => [s.id, (plays.value[s.id] ?? 0) + 1]))
  playing.value = 'all'
  if (isTts.value) speakDictation(segs.map(s => (result.value ? scriptOf(s.id) : s.speak ?? '')).join(' '), dict.value.ttsLang, rate.value, () => (playing.value = null))
  else media.value?.play(Math.min(...segs.map(s => s.start)), Math.max(...segs.map(s => s.end)), rate.value)
}
onBeforeUnmount(stopDictationVoice)

const scriptOf = (segId: string) => result.value?.script.find(s => s.id === segId)?.text ?? ''
const gapIds = computed(() => dict.value.segments.flatMap(s => (s.parts ?? []).filter(p => p.t === 'gap').map(p => (p as { id: string }).id)))
const toFill = computed(() => (dict.value.mode === 'GAPS' ? gapIds.value : dict.value.segments.map(s => s.id)))
const empty = computed(() => toFill.value.filter(k => !(answers.value[k] ?? '').trim()).length)

const checking = ref(false)
async function check() {
  if (checking.value || result.value) return
  stop()
  checking.value = true
  try {
    result.value = await $fetch<CheckResult>(`/api/dictations/${id}/check`, { method: 'POST', body: { answers: answers.value } })
    if (result.value.xp) toast.add({ title: t('dictation.xp', { n: result.value.xp }), icon: 'i-lucide-zap', color: 'success' })
    await nextTick()
    document.getElementById('dictation-result')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  } catch (e) {
    toast.add({ title: t('dictation.notChecked'), description: errorMessage(e), color: 'error' })
  } finally {
    checking.value = false
  }
}
function again() {
  stop()
  answers.value = {}
  plays.value = {}
  result.value = null
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

/** Enter in a blank goes to the next one. */
function nextGap(gid: string) {
  const i = gapIds.value.indexOf(gid)
  const next = gapIds.value[i + 1]
  if (next) document.querySelector<HTMLInputElement>(`[data-gap="${next}"]`)?.focus()
}
const gapWidth = (words: number) => `${Math.max(6, words * 7)}ch`
const verdict = computed(() => {
  const p = result.value?.percent ?? 0
  return p >= 90 ? t('dictation.verdictGreat') : p >= 60 ? t('dictation.verdictGood') : t('dictation.verdictKeep')
})
const rightCount = computed(() => {
  const r = result.value
  if (!r) return 0
  return r.gaps ? Object.values(r.gaps).filter(g => g.right).length : Object.values(r.segments ?? {}).filter(s => s.exact).length
})
</script>

<template>
  <AppPage
    :title="dict.title"
    :icon="CONTENT_META.DICTATION.icon"
  >
    <template #actions>
      <UButton
        v-if="dict.editable"
        :label="t('discover.openInStudio')"
        icon="i-lucide-pencil"
        color="neutral"
        variant="ghost"
        :to="editorPath('DICTATION', dict.id)"
      />
      <UButton
        :label="t('discover.nav')"
        icon="i-lucide-compass"
        color="neutral"
        variant="ghost"
        to="/discover?kind=dictation"
      />
    </template>

    <div class="w-full max-w-3xl mx-auto flex flex-col gap-5">
      <!-- What it is -->
      <div class="flex flex-col gap-2">
        <div class="flex flex-wrap items-center gap-1.5">
          <UBadge
            :label="dict.mode === 'GAPS' ? t('dictation.modeGaps') : t('dictation.modeFull')"
            :icon="dict.mode === 'GAPS' ? 'i-lucide-text-cursor-input' : 'i-lucide-pen-line'"
            color="warning"
            variant="soft"
          />
          <UBadge
            :label="dict.level"
            color="neutral"
            variant="subtle"
          />
          <UBadge
            v-if="dict.category"
            :label="dict.category"
            color="neutral"
            variant="subtle"
          />
          <span class="text-xs text-muted ms-1">{{ dict.author || 'Mockmee' }}</span>
          <span
            v-if="dict.best != null"
            class="ms-auto text-xs font-bold text-toned"
            data-testid="dictation-best"
          >{{ t('dictation.best', { n: dict.best }) }}</span>
        </div>
        <p
          v-if="dict.description"
          class="text-sm text-toned"
        >
          {{ dict.description }}
        </p>
        <p class="text-sm text-muted">
          {{ dict.mode === 'GAPS' ? t('dictation.howGaps') : t('dictation.howFull') }}
        </p>
      </div>

      <UEmpty
        v-if="!dict.ready || !dict.segments.length"
        icon="i-lucide-audio-lines"
        :title="t('dictation.notReadyTitle')"
        :description="dict.editable ? t('dictation.notReadyOwner') : t('dictation.notReadyText')"
        :actions="dict.editable ? [{ label: t('discover.openInStudio'), icon: 'i-lucide-pencil', to: editorPath('DICTATION', dict.id) }] : []"
      />

      <template v-else>
        <!-- The recording -->
        <div class="sticky top-0 z-10 -mx-1 px-1 py-2 bg-default/95 backdrop-blur-sm flex flex-col gap-3">
          <LmsSegmentMedia
            v-if="!isTts"
            ref="media"
            :src="dict.mediaUrl"
            :youtube-url="dict.youtubeUrl"
            :audio-only="dict.audioOnly"
            @ended="playing = null"
          />
          <div class="flex flex-wrap items-center gap-2">
            <UButton
              :label="playing === 'all' ? t('dictation.stop') : t('dictation.playAll')"
              :icon="playing === 'all' ? 'i-lucide-square' : 'i-lucide-play'"
              size="sm"
              :disabled="!result && !allLeft && playing !== 'all'"
              data-testid="dictation-play-all"
              @click="playAll"
            />
            <div
              class="inline-flex items-center gap-1 rounded-lg ring-1 ring-default p-0.5"
              role="radiogroup"
              :aria-label="t('quiz.speed')"
            >
              <button
                v-for="r in [0.75, 1]"
                :key="r"
                type="button"
                role="radio"
                :aria-checked="rate === r"
                class="rounded-md px-2.5 py-1 text-xs font-extrabold tabular-nums cursor-pointer focus-visible:outline-2 focus-visible:outline-primary"
                :class="rate === r ? 'bg-primary text-inverted' : 'text-muted hover:text-highlighted'"
                @click="rate = r"
              >
                {{ r === 0.75 ? '0.75×' : '1×' }}
              </button>
            </div>
            <span class="ms-auto text-xs font-bold text-muted">
              {{ dict.maxPlays ? t('dictation.playsEach', { n: dict.maxPlays }, dict.maxPlays) : t('dictation.playsAny') }}
            </span>
          </div>
        </div>

        <!-- The mark -->
        <section
          v-if="result"
          id="dictation-result"
          class="rounded-[var(--card-radius)] ring-1 ring-default bg-elevated/40 p-4 flex flex-wrap items-center gap-4"
          data-testid="dictation-result"
        >
          <div
            class="grid place-items-center size-20 rounded-full ring-8 font-black text-2xl tabular-nums"
            :class="result.percent >= 90 ? 'ring-success/25 text-success' : result.percent >= 60 ? 'ring-warning/25 text-warning' : 'ring-error/20 text-error'"
          >
            {{ result.percent }}%
          </div>
          <div class="flex-1 min-w-48">
            <p class="font-extrabold text-highlighted text-lg">
              {{ verdict }}
            </p>
            <p class="text-sm text-muted">
              {{ dict.mode === 'GAPS'
                ? t('dictation.gapsRight', { n: rightCount, total: gapIds.length })
                : t('dictation.segmentsExact', { n: rightCount, total: dict.segments.length }) }}
              · {{ t('dictation.best', { n: result.best }) }}
            </p>
          </div>
          <UButton
            :label="t('dictation.again')"
            icon="i-lucide-rotate-ccw"
            data-testid="dictation-again"
            @click="again"
          />
        </section>

        <!-- FULL: each segment typed out -->
        <div
          v-if="dict.mode === 'FULL'"
          class="flex flex-col gap-3"
        >
          <article
            v-for="(seg, si) in dict.segments"
            :key="seg.id"
            class="rounded-xl ring-1 p-3.5 flex flex-col gap-2.5"
            :class="result?.segments?.[seg.id] ? (result.segments[seg.id]!.exact ? 'ring-success/50 bg-success/5' : 'ring-warning/50 bg-warning/5') : 'ring-default bg-default'"
            data-testid="dictation-row"
          >
            <div class="flex items-center gap-3">
              <button
                type="button"
                class="grid place-items-center size-10 rounded-lg bg-primary text-inverted cursor-pointer hover:bg-primary/90 disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                :disabled="!result && left(seg.id) === 0"
                :aria-label="playing === seg.id ? t('dictation.stop') : t('dictation.playSegment', { n: si + 1 })"
                :data-testid="`dictation-play-${si}`"
                @click="play(seg)"
              >
                <UIcon
                  :name="playing === seg.id ? 'i-lucide-volume-2' : 'i-lucide-play'"
                  class="size-5"
                />
              </button>
              <p class="text-sm font-extrabold text-highlighted">
                {{ t('dictation.segmentN', { n: si + 1 }) }}
              </p>
              <span
                v-if="!result && left(seg.id) != null"
                class="ms-auto text-xs font-bold tabular-nums"
                :class="left(seg.id) ? 'text-muted' : 'text-error'"
              >{{ t('dictation.playsLeft', { n: left(seg.id) }, left(seg.id)!) }}</span>
              <span
                v-else-if="result?.segments?.[seg.id]"
                class="ms-auto text-sm font-extrabold tabular-nums"
                :class="result.segments[seg.id]!.exact ? 'text-success' : 'text-warning'"
              >{{ Math.round(result.segments[seg.id]!.accuracy * 100) }}%</span>
            </div>
            <UTextarea
              v-model="answers[seg.id]"
              :disabled="!!result"
              :rows="1"
              autoresize
              :placeholder="t('dictation.typeWhatYouHear')"
              class="w-full"
              autocomplete="off"
              autocapitalize="off"
              spellcheck="false"
              :data-testid="`dictation-input-${si}`"
            />
            <template v-if="result?.segments?.[seg.id]">
              <div class="flex flex-wrap gap-1.5 text-sm">
                <span
                  v-for="(dw, di) in result.segments[seg.id]!.diff"
                  :key="di"
                  class="px-1.5 py-0.5 rounded-md font-bold"
                  :class="dw.status === 'match'
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                    : dw.status === 'missing'
                      ? 'bg-amber-100 text-amber-900 underline decoration-dotted dark:bg-amber-950/50 dark:text-amber-200'
                      : 'bg-rose-100 text-rose-800 line-through dark:bg-rose-950/50 dark:text-rose-300'"
                  :title="dw.status === 'missing' ? t('dictation.missed') : dw.status === 'extra' ? t('dictation.extra') : undefined"
                >{{ dw.word }}</span>
              </div>
              <p class="text-sm text-toned">
                <UIcon
                  name="i-lucide-check"
                  class="size-4 align-[-3px] text-success me-1"
                />{{ result.segments[seg.id]!.expected }}
              </p>
            </template>
          </article>
          <p
            v-if="result"
            class="text-xs text-muted flex flex-wrap gap-x-4 gap-y-1"
          >
            <span><span class="inline-block size-2.5 rounded-sm bg-emerald-400 me-1" />{{ t('dictation.legendRight') }}</span>
            <span><span class="inline-block size-2.5 rounded-sm bg-amber-400 me-1" />{{ t('dictation.missed') }}</span>
            <span><span class="inline-block size-2.5 rounded-sm bg-rose-400 me-1" />{{ t('dictation.extra') }}</span>
          </p>
        </div>

        <!-- GAPS: the script with its blanks -->
        <div
          v-else
          class="rounded-[var(--card-radius)] ring-1 ring-default bg-default divide-y divide-default"
        >
          <div
            v-for="(seg, si) in dict.segments"
            :key="seg.id"
            class="flex items-start gap-3 p-3"
            data-testid="dictation-row"
          >
            <button
              type="button"
              class="mt-1 grid place-items-center size-9 shrink-0 rounded-lg bg-primary/10 text-primary cursor-pointer hover:bg-primary/20 disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              :disabled="!result && left(seg.id) === 0"
              :aria-label="playing === seg.id ? t('dictation.stop') : t('dictation.playSegment', { n: si + 1 })"
              :title="!result && left(seg.id) != null ? t('dictation.playsLeft', { n: left(seg.id) }, left(seg.id)!) : undefined"
              :data-testid="`dictation-play-${si}`"
              @click="play(seg)"
            >
              <UIcon
                :name="playing === seg.id ? 'i-lucide-volume-2' : 'i-lucide-play'"
                class="size-4"
              />
            </button>
            <p class="flex-1 text-base leading-[2.6] text-default">
              <template
                v-for="(p, pi) in seg.parts ?? []"
                :key="pi"
              >
                <span v-if="p.t === 'text'">{{ p.s }}</span>
                <template v-else-if="result?.gaps?.[p.id]">
                  <span
                    v-if="result.gaps[p.id]!.right"
                    class="inline-block rounded-md bg-success/15 text-success font-bold px-1.5 leading-7"
                    data-testid="gap-right"
                  >{{ result.gaps[p.id]!.given }}</span>
                  <span
                    v-else
                    class="inline-flex items-baseline gap-1 rounded-md bg-error/10 px-1.5 leading-7"
                    data-testid="gap-wrong"
                  >
                    <span
                      v-if="result.gaps[p.id]!.given"
                      class="text-error line-through"
                    >{{ result.gaps[p.id]!.given }}</span>
                    <span class="font-bold text-success">{{ result.gaps[p.id]!.answer }}</span>
                  </span>
                </template>
                <input
                  v-else
                  v-model="answers[p.id]"
                  type="text"
                  :data-gap="p.id"
                  :style="{ width: gapWidth(p.words) }"
                  class="mx-0.5 rounded-md border-0 border-b-2 border-primary/60 bg-primary/5 px-1.5 py-0.5 text-base font-semibold text-highlighted leading-6 align-baseline focus:outline-none focus:border-primary focus:bg-primary/10"
                  :aria-label="t('dictation.blankN', { n: gapIds.indexOf(p.id) + 1 })"
                  autocomplete="off"
                  autocapitalize="off"
                  spellcheck="false"
                  data-testid="gap-input"
                  @keydown.enter.prevent="nextGap(p.id)"
                >
              </template>
            </p>
          </div>
        </div>

        <div
          v-if="!result"
          class="flex flex-wrap items-center justify-end gap-3 pb-6"
        >
          <span
            v-if="empty"
            class="text-sm text-muted"
          >{{ t('dictation.emptyLeft', { n: empty }, empty) }}</span>
          <UButton
            :label="t('dictation.check')"
            icon="i-lucide-check-check"
            size="lg"
            :loading="checking"
            :disabled="empty === toFill.length"
            data-testid="dictation-check"
            @click="check"
          />
        </div>
      </template>
    </div>
  </AppPage>
</template>
