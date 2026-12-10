<script setup lang="ts">
import type { VocabCard } from '~/utils/vocab'

export interface DiscoverCardSummary {
  id: string
  kind: 'vocab' | 'grammar' | 'dictation'
  /** A dictation's kind: typed out in full, or blanks to fill. */
  mode?: 'FULL' | 'GAPS'
  slug?: string
  title: string
  description: string | null
  category: string | null
  topic: string | null
  level: string | null
  theme: string
  coverUrl: string | null
  author: string | null
  itemCount: number
  plays: number
  /** A grammar topic an admin featured: badged and listed first. */
  featured?: boolean
  updatedAt: string
}

const props = defineProps<{
  item: DiscoverCardSummary | null
  hasPrev?: boolean
  hasNext?: boolean
}>()

const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ prev: [], next: [] }>()

const { t, locale } = useI18n()
const toast = useToast()
const { me, loggedIn } = useMe()

const isTeacherOrAdmin = computed(() => {
  const area = areaOf(me.value?.role)
  return area === 'teacher' || area === 'admin'
})

interface PublicVocabDetail {
  id: string
  title: string
  description: string | null
  category: string | null
  topic: string | null
  level: string | null
  visibility: string
  theme: string
  coverUrl: string | null
  playsCount: number
  updatedAt: string
  author: string | null
  editable: boolean
  cards: VocabCard[]
}

interface GrammarPreview {
  id: string
  slug: string
  level: string
  title: string
  summary: string | null
  author: string | null
  games: Array<{ id: string, title: string, type: string | null, questions: Array<{ id: string, prompt: string, context?: string | null }> }>
}

interface DictationPreview {
  id: string
  source: 'TTS' | 'FILE' | 'YOUTUBE'
  maxPlays: number
  editable: boolean
  best: number | null
  attempts: number
  segments: Array<{ id: string }>
}

const loading = ref(false)
const vocabDetail = ref<PublicVocabDetail | null>(null)
const dictationDetail = ref<DictationPreview | null>(null)
const grammarDetail = ref<GrammarPreview | null>(null)
const showAnswers = ref(false)
const cloning = ref(false)
const downloadingPdf = ref(false)
const liveOpen = ref(false)
const assignOpen = ref(false)
const assignKind = computed(() => (props.item?.kind === 'vocab' ? 'DECK' as const : props.item?.kind === 'dictation' ? 'DICTATION' as const : 'GRAMMAR' as const))
const assignBlocked = computed(() => {
  const n = props.item?.itemCount ?? 0
  if (assignKind.value === 'DICTATION') return n ? null : t('dictation.finishFirst')
  if (assignKind.value === 'DECK') return n < MIN_DECK_CARDS ? t('authoring.needCards', { n: MIN_DECK_CARDS }) : null
  return n < MIN_GRAMMAR_QUESTIONS ? t('authoring.needQuestions', { n: MIN_GRAMMAR_QUESTIONS }) : null
})

watch([open, () => props.item?.id], async ([isOpen]) => {
  if (!isOpen || !props.item) return
  showAnswers.value = false
  vocabDetail.value = null
  grammarDetail.value = null
  dictationDetail.value = null
  loading.value = true
  try {
    if (props.item.kind === 'dictation') {
      dictationDetail.value = await $fetch<DictationPreview>(`/api/dictations/${props.item.id}`)
    } else if (props.item.kind === 'vocab') {
      vocabDetail.value = await $fetch<PublicVocabDetail>(`/api/discover/vocab/${props.item.id}`)
    } else if (props.item.slug) {
      grammarDetail.value = await $fetch<GrammarPreview>(`/api/grammar/${encodeURIComponent(props.item.slug)}`)
    }
  } catch (e) {
    toast.add({ title: t('discover.loadError'), description: errorMessage(e), color: 'error' })
  } finally {
    loading.value = false
  }
}, { immediate: true })

const themeObj = computed(() => getKahootTheme(props.item?.theme))
const kindLabel = computed(() => props.item?.kind === 'vocab' ? t('discover.kindVocab') : props.item?.kind === 'dictation' ? t('discover.kindDictation') : t('discover.kindGrammar'))
const sourceLabel = computed(() => {
  const s = dictationDetail.value?.source
  return s === 'FILE' ? t('dictation.sourceFile') : s === 'YOUTUBE' ? t('dictation.sourceYoutube') : t('dictation.sourceTts')
})

function translationOf(c: VocabCard): string {
  if (locale.value === 'ru' && c.translationRu) return c.translationRu
  if (locale.value === 'uz' && c.translationUz) return c.translationUz
  return c.translationUz || c.translationRu || c.definition
}

async function cloneDeck() {
  if (!props.item || props.item.kind !== 'vocab' || cloning.value) return
  cloning.value = true
  try {
    const res = await $fetch<{ id: string }>(`/api/discover/vocab/${props.item.id}/clone`, { method: 'POST' })
    open.value = false
    toast.add({ title: t('discover.clonedToast'), color: 'success', icon: 'i-lucide-check' })
    await navigateTo(editorPath('DECK', res.id))
  } catch (e) {
    toast.add({ title: t('common.notSaved'), description: errorMessage(e), color: 'error' })
  } finally {
    cloning.value = false
  }
}

async function downloadGrammarPdf() {
  if (!props.item?.slug) return
  if (!loggedIn.value) {
    await navigateTo(`/login?next=${encodeURIComponent(`/grammar/${props.item.slug}`)}`)
    return
  }
  downloadingPdf.value = true
  try {
    const ws = await $fetch<GrammarWorksheetData>(`/api/grammar/${encodeURIComponent(props.item.slug)}/worksheet`)
    await downloadGrammarWorksheetPdf(ws)
    toast.add({ title: t('grammar.pdfReady'), color: 'success', icon: 'i-lucide-file-check' })
  } catch (e) {
    toast.add({ title: t('grammar.pdfFailed'), description: errorMessage(e), color: 'error' })
  } finally {
    downloadingPdf.value = false
  }
}
</script>

<template>
  <UModal
    v-model:open="open"
    :ui="{ content: 'sm:max-w-5xl' }"
  >
    <template #content>
      <div
        v-if="item"
        class="flex flex-col max-h-[90dvh] bg-default overflow-hidden rounded-xl"
      >
        <!-- Top Kahoot-style drawer header -->
        <div class="px-5 py-3.5 border-b border-default flex items-center justify-between gap-3 shrink-0">
          <div class="flex items-center gap-2.5 min-w-0">
            <UAvatar
              :alt="item.author || 'Mockmee'"
              size="sm"
            />
            <div class="min-w-0">
              <p class="font-extrabold text-sm text-highlighted truncate">
                {{ item.author || 'Mockmee Studio' }}
              </p>
              <p class="text-[11px] text-muted">
                {{ kindLabel }}
                <template v-if="item.level">
                  · {{ item.level }}
                </template>
              </p>
            </div>
          </div>

          <div class="flex items-center gap-1.5 shrink-0">
            <UButton
              v-if="hasPrev !== undefined"
              icon="i-lucide-arrow-left"
              color="neutral"
              variant="outline"
              size="xs"
              :disabled="!hasPrev"
              @click="emit('prev')"
            />
            <UButton
              v-if="hasNext !== undefined"
              icon="i-lucide-arrow-right"
              color="neutral"
              variant="outline"
              size="xs"
              :disabled="!hasNext"
              @click="emit('next')"
            />
            <UButton
              icon="i-lucide-x"
              color="neutral"
              variant="ghost"
              size="sm"
              @click="open = false"
            />
          </div>
        </div>

        <!-- 2-column Kahoot body -->
        <div class="flex-1 overflow-y-auto grid lg:grid-cols-[1fr_18.5rem]">
          <!-- Left: Cover, meta & question/word list -->
          <div class="p-5 sm:p-6 flex flex-col gap-6 min-w-0">
            <div class="grid sm:grid-cols-[11rem_1fr] gap-4 items-start">
              <!-- Cover thumbnail -->
              <div
                class="aspect-[4/3] rounded-xl overflow-hidden relative flex items-end p-3 text-white shadow-sm"
                :style="item.coverUrl ? undefined : { background: themeObj.canvasStyle }"
              >
                <img
                  v-if="item.coverUrl"
                  :src="item.coverUrl"
                  :alt="item.title"
                  class="absolute inset-0 w-full h-full object-cover"
                >
                <span class="relative z-10 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-black/55 text-xs font-bold">
                  {{ item.level || 'CEFR' }}
                </span>
              </div>

              <div class="flex flex-col gap-2 min-w-0">
                <div class="flex flex-wrap items-center gap-1.5">
                  <UBadge
                    :label="kindLabel"
                    :color="item.kind === 'vocab' ? 'primary' : item.kind === 'dictation' ? 'warning' : 'success'"
                    variant="soft"
                    size="xs"
                  />
                  <UBadge
                    v-if="item.featured"
                    :label="t('discover.featured')"
                    icon="i-lucide-star"
                    color="warning"
                    variant="solid"
                    size="xs"
                  />
                  <UBadge
                    v-if="item.kind === 'dictation'"
                    :label="item.mode === 'GAPS' ? t('dictation.modeGaps') : t('dictation.modeFull')"
                    color="neutral"
                    variant="outline"
                    size="xs"
                  />
                  <UBadge
                    v-if="item.category && item.kind !== 'grammar'"
                    :label="item.category"
                    color="neutral"
                    variant="subtle"
                    size="xs"
                  />
                </div>
                <h2 class="text-xl sm:text-2xl font-black text-highlighted leading-tight">
                  {{ item.title }}
                </h2>
                <p
                  v-if="item.description"
                  class="text-sm text-toned leading-relaxed"
                >
                  {{ item.description }}
                </p>
                <div class="flex flex-wrap items-center gap-4 text-xs font-semibold text-muted pt-1">
                  <span class="inline-flex items-center gap-1">
                    <UIcon
                      name="i-lucide-play"
                      class="size-3.5"
                    />
                    {{ t('discover.playsN', { n: item.plays }) }}
                  </span>
                  <span class="inline-flex items-center gap-1">
                    <UIcon
                      :name="item.kind === 'vocab' ? 'i-lucide-layers' : item.kind === 'dictation' ? CONTENT_META.DICTATION.icon : 'i-lucide-gamepad-2'"
                      class="size-3.5"
                    />
                    {{ item.kind === 'vocab'
                      ? t('vocab.cardCount', { n: item.itemCount }, item.itemCount)
                      : item.kind === 'dictation'
                        ? t(item.mode === 'GAPS' ? 'authoring.count.DICTATION_GAPS' : 'authoring.count.DICTATION', { n: item.itemCount }, item.itemCount)
                        : t('grammar.gameCount', { n: item.itemCount }, item.itemCount) }}
                  </span>
                </div>
              </div>
            </div>

            <!-- Loading skeleton -->
            <div
              v-if="loading"
              class="flex flex-col gap-2.5"
            >
              <USkeleton class="h-14 w-full rounded-xl" />
              <USkeleton class="h-14 w-full rounded-xl" />
              <USkeleton class="h-14 w-full rounded-xl" />
            </div>

            <!-- VOCAB: Cards preview with Show answers toggle -->
            <div
              v-else-if="item.kind === 'vocab' && vocabDetail"
              class="flex flex-col gap-3"
            >
              <div class="flex items-center justify-between gap-2">
                <h3 class="font-extrabold text-sm text-highlighted">
                  {{ t('discover.wordsHeading', { n: vocabDetail.cards.length }) }}
                </h3>
                <UButton
                  :label="showAnswers ? t('discover.hideAnswers') : t('discover.showAnswers')"
                  :icon="showAnswers ? 'i-lucide-eye-off' : 'i-lucide-eye'"
                  color="neutral"
                  variant="ghost"
                  size="xs"
                  @click="showAnswers = !showAnswers"
                />
              </div>

              <div class="flex flex-col gap-2">
                <div
                  v-for="(c, idx) in vocabDetail.cards"
                  :key="c.id"
                  class="rounded-xl border border-default bg-elevated/35 p-3.5 flex items-start justify-between gap-3"
                >
                  <div class="min-w-0 flex-1">
                    <div class="flex items-center gap-2">
                      <span class="font-mono text-xs font-bold text-muted w-5">{{ idx + 1 }}</span>
                      <span class="font-extrabold text-highlighted">{{ c.term }}</span>
                      <span
                        v-if="c.ipa"
                        class="text-xs text-muted"
                      >{{ c.ipa }}</span>
                      <UButton
                        icon="i-lucide-volume-2"
                        color="neutral"
                        variant="ghost"
                        size="xs"
                        @click="speakWord(c.term)"
                      />
                    </div>
                    <div
                      v-if="showAnswers"
                      class="ps-7 mt-1.5 flex flex-col gap-0.5 text-sm"
                    >
                      <p class="font-semibold text-primary">
                        {{ translationOf(c) }}
                      </p>
                      <p class="text-xs text-toned">
                        {{ c.definition }}
                      </p>
                      <p
                        v-if="c.example"
                        class="text-xs text-muted italic"
                      >
                        “{{ c.example }}”
                      </p>
                    </div>
                  </div>
                  <UBadge
                    v-if="c.partOfSpeech"
                    :label="c.partOfSpeech"
                    color="neutral"
                    variant="subtle"
                    size="xs"
                    class="shrink-0"
                  />
                </div>
              </div>
            </div>

            <!-- DICTATION: how it is played -->
            <div
              v-else-if="item.kind === 'dictation' && dictationDetail"
              class="flex flex-col gap-3"
              data-testid="discover-dictation-detail"
            >
              <h3 class="font-extrabold text-sm text-highlighted">
                {{ t('dictation.howItWorks') }}
              </h3>
              <p class="text-sm text-toned">
                {{ item.mode === 'GAPS' ? t('dictation.howGaps') : t('dictation.howFull') }}
              </p>
              <dl class="grid sm:grid-cols-3 gap-2.5">
                <div class="rounded-xl border border-default bg-elevated/35 p-3.5">
                  <dt class="text-xs text-muted">
                    {{ t('dictation.recording') }}
                  </dt>
                  <dd class="font-bold text-sm text-highlighted mt-0.5">
                    {{ sourceLabel }}
                  </dd>
                </div>
                <div class="rounded-xl border border-default bg-elevated/35 p-3.5">
                  <dt class="text-xs text-muted">
                    {{ t('dictation.segmentsLabel') }}
                  </dt>
                  <dd class="font-bold text-sm text-highlighted mt-0.5 tabular-nums">
                    {{ dictationDetail.segments.length }}
                  </dd>
                </div>
                <div class="rounded-xl border border-default bg-elevated/35 p-3.5">
                  <dt class="text-xs text-muted">
                    {{ t('dictation.playsPerPart') }}
                  </dt>
                  <dd class="font-bold text-sm text-highlighted mt-0.5 tabular-nums">
                    {{ dictationDetail.maxPlays || '∞' }}
                  </dd>
                </div>
              </dl>
              <p
                v-if="dictationDetail.best != null"
                class="text-sm font-bold text-toned"
              >
                {{ t('dictation.best', { n: dictationDetail.best }) }}
              </p>
            </div>

            <!-- GRAMMAR: Games preview -->
            <div
              v-else-if="item.kind === 'grammar' && grammarDetail"
              class="flex flex-col gap-3"
            >
              <h3 class="font-extrabold text-sm text-highlighted">
                {{ t('discover.gamesHeading', { n: grammarDetail.games.length }) }}
              </h3>
              <div class="grid sm:grid-cols-2 gap-2.5">
                <div
                  v-for="g in grammarDetail.games"
                  :key="g.id"
                  class="rounded-xl border border-default bg-elevated/35 p-3.5 flex items-center gap-3"
                >
                  <span class="grid place-items-center size-10 rounded-lg bg-primary/10 text-primary shrink-0">
                    <UIcon
                      :name="grammarGameIcon(g.type)"
                      class="size-5"
                    />
                  </span>
                  <div class="min-w-0">
                    <p class="font-bold text-sm text-highlighted truncate">
                      {{ g.title }}
                    </p>
                    <p class="text-xs text-muted">
                      {{ t('grammar.questionCount', { n: g.questions.length }, g.questions.length) }}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <!-- Right sticky Kahoot Action Sidebar -->
          <aside class="border-t lg:border-t-0 lg:border-s border-default bg-elevated/30 p-5 flex flex-col gap-5">
            <!-- Homework: any teacher may set a public deck or topic to their groups -->
            <UButton
              v-if="isTeacherOrAdmin"
              :label="t('authoring.assign.homework')"
              icon="i-lucide-send"
              trailing-icon="i-lucide-chevron-right"
              size="lg"
              block
              data-testid="discover-assign"
              @click="assignOpen = true"
            />
            <!-- Session actions -->
            <div
              v-if="item.kind === 'vocab'"
              class="flex flex-col gap-2"
            >
              <p class="text-xs font-extrabold uppercase tracking-wider text-muted">
                {{ t('discover.sessionGroup') }}
              </p>

              <UButton
                v-if="isTeacherOrAdmin"
                :label="t('discover.hostLive')"
                icon="i-lucide-radio"
                trailing-icon="i-lucide-chevron-right"
                color="neutral"
                variant="outline"
                size="lg"
                block
                :disabled="item.itemCount < 4"
                data-testid="discover-host-live"
                @click="liveOpen = true"
              />
              <UButton
                v-else
                :label="t('discover.joinLivePin')"
                icon="i-lucide-gamepad-2"
                trailing-icon="i-lucide-chevron-right"
                color="neutral"
                variant="outline"
                size="lg"
                block
                to="/play"
                @click="open = false"
              />

              <UButton
                v-if="isTeacherOrAdmin"
                :label="t('discover.duplicateDeck')"
                icon="i-lucide-copy"
                trailing-icon="i-lucide-chevron-right"
                color="neutral"
                variant="outline"
                size="md"
                block
                :loading="cloning"
                @click="cloneDeck"
              />
              <UButton
                v-if="vocabDetail?.editable"
                :label="t('discover.openInStudio')"
                icon="i-lucide-pencil"
                trailing-icon="i-lucide-chevron-right"
                color="neutral"
                variant="ghost"
                size="md"
                block
                :to="editorPath('DECK', item.id)"
                @click="open = false"
              />
            </div>

            <!-- Self-study actions -->
            <div class="flex flex-col gap-2">
              <p class="text-xs font-extrabold uppercase tracking-wider text-muted">
                {{ t('discover.selfStudyGroup') }}
              </p>

              <template v-if="item.kind === 'vocab'">
                <UButton
                  :label="t('discover.playSolo')"
                  icon="i-lucide-play"
                  trailing-icon="i-lucide-chevron-right"
                  :color="isTeacherOrAdmin ? 'neutral' : 'primary'"
                  :variant="isTeacherOrAdmin ? 'soft' : 'solid'"
                  size="lg"
                  block
                  :to="`/discover/vocab/${item.id}/play?mode=classic`"
                  data-testid="discover-play-solo"
                  @click="open = false"
                />
                <UButton
                  :label="t('discover.flashcards')"
                  icon="i-lucide-layers"
                  trailing-icon="i-lucide-chevron-right"
                  color="neutral"
                  variant="outline"
                  size="md"
                  block
                  :to="`/discover/vocab/${item.id}/play?mode=flashcards`"
                  data-testid="discover-play-flashcards"
                  @click="open = false"
                />
              </template>

              <template v-else-if="item.kind === 'dictation'">
                <UButton
                  :label="t('dictation.begin')"
                  icon="i-lucide-play"
                  trailing-icon="i-lucide-chevron-right"
                  color="primary"
                  size="lg"
                  block
                  :to="`/discover/dictation/${item.id}`"
                  data-testid="discover-play-dictation"
                  @click="open = false"
                />
                <UButton
                  v-if="dictationDetail?.editable"
                  :label="t('discover.openInStudio')"
                  icon="i-lucide-pencil"
                  trailing-icon="i-lucide-chevron-right"
                  color="neutral"
                  variant="ghost"
                  size="md"
                  block
                  :to="editorPath('DICTATION', item.id)"
                  @click="open = false"
                />
              </template>

              <template v-else-if="item.slug">
                <UButton
                  :label="t('discover.learnAndPlay')"
                  icon="i-lucide-compass"
                  trailing-icon="i-lucide-chevron-right"
                  color="primary"
                  size="lg"
                  block
                  :to="`/grammar/${item.slug}`"
                  @click="open = false"
                />
                <UButton
                  :label="t('grammar.downloadPdf')"
                  icon="i-lucide-file-down"
                  trailing-icon="i-lucide-chevron-right"
                  color="neutral"
                  variant="outline"
                  size="md"
                  block
                  :loading="downloadingPdf"
                  @click="downloadGrammarPdf"
                />
              </template>
            </div>

            <p class="text-[11px] text-muted mt-auto pt-3 border-t border-default">
              {{ t('discover.visibilityPublic') }} · {{ new Date(item.updatedAt).toLocaleDateString() }}
            </p>
          </aside>
        </div>
      </div>
    </template>
  </UModal>

  <AuthoringAssignModal
    v-if="item && isTeacherOrAdmin"
    :id="item.id"
    v-model:open="assignOpen"
    :kind="assignKind"
    :title="item.title"
    :blocked="assignBlocked"
  />

  <!-- Host Live directly from Discover! -->
  <VocabLiveHostModal
    v-if="item?.kind === 'vocab'"
    v-model:open="liveOpen"
    :deck-id="item.id"
    :deck-title="item.title"
    :card-count="item.itemCount"
  />
</template>
