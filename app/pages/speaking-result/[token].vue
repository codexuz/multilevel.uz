<script setup lang="ts">
import type { SpeakingPart } from '~/types/ielts'

// The public frame for everyone: inside the app's own panels (a signed-in teacher or student) the page would not scroll.
definePageMeta({ layout: 'public' })

/**
 * A Speaking mock exam's result, for the candidate: opened from the link their teacher sent, with no
 * sign-in (the token is the key). The teacher's mark and feedback, then (when the teacher included
 * it) the AI examiner's detailed feedback, then their own answers to listen to, part by part.
 */
interface Result {
  candidateName: string
  testTitle: string
  teacher: string | null
  date: string
  score: number | null
  feedback: string | null
  speaking: (SpeakingPart & { imageUrl?: string | null })[]
  responses: { partId: string, position: number, audioUrl: string }[]
  ai: Record<string, any> | null
}
const { t } = useI18n()
const route = useRoute()
const { data: r, error } = await useFetch<Result>(`/api/speaking-result/${route.params.token}`)
if (error.value || !r.value) throw createError({ statusCode: 404, statusMessage: t('speakingMock.resultNotFound'), fatal: true })
useSeoMeta({ title: () => t('speakingMock.resultTitle', { name: r.value!.candidateName }), robots: 'noindex' })

const date = (d: string) => localeDate(d, intlLocale(), { day: 'numeric', month: 'long', year: 'numeric' })
const level = computed(() => (r.value?.score != null ? cefrOf(r.value.score) : null))
const partTitle = (p: { partNumber: number, title?: string | null }) => {
  const label = speakingPartLabel(p.partNumber, 'MULTILEVEL')
  return p.title?.startsWith(label) ? p.title : p.title ? `${label} · ${p.title}` : label
}
</script>

<template>
  <div
    v-if="r"
    class="w-full max-w-3xl mx-auto py-6 sm:py-10 px-4 flex flex-col gap-5"
    data-testid="speaking-result"
  >
    <!-- Who, what, and the mark -->
    <section class="rounded-2xl ring ring-default bg-default p-5 sm:p-7 flex flex-col gap-5">
      <div class="flex flex-col sm:flex-row sm:items-start gap-5">
        <div class="flex-1 min-w-0">
          <p class="text-sm text-muted">
            {{ t('speakingMock.resultEyebrow') }}<template v-if="r.teacher">
              · {{ r.teacher }}
            </template>
          </p>
          <h1 class="text-2xl sm:text-3xl font-bold text-highlighted mt-1 text-balance">
            {{ r.candidateName }}
          </h1>
          <p class="mt-1.5 text-sm text-toned">
            {{ r.testTitle }} · <span class="tabular-nums">{{ date(r.date) }}</span>
          </p>
        </div>
        <div
          v-if="r.score != null"
          class="shrink-0 rounded-xl bg-gradient-to-br from-[#5870f5] to-[#8b9cff] text-white px-5 py-4 sm:min-w-40"
          data-testid="result-score"
        >
          <p class="text-xs font-medium text-white/80">
            {{ t('speakingMock.resultScore') }}
          </p>
          <p class="text-4xl font-bold tabular-nums leading-tight">
            {{ r.score }}<span class="text-lg font-semibold text-white/80"> / 75</span>
          </p>
          <p class="text-sm font-medium">
            {{ level === 'A2' ? t('common.belowB1') : `CEFR ${level}` }}
          </p>
        </div>
        <div
          v-else
          class="shrink-0 rounded-xl bg-elevated px-5 py-4 text-sm text-muted sm:max-w-52"
        >
          {{ t('speakingMock.resultNotMarked') }}
        </div>
      </div>

      <div
        v-if="r.feedback"
        class="rounded-xl bg-elevated/60 px-4 py-3.5"
      >
        <p class="text-xs font-semibold text-muted mb-1.5 flex items-center gap-1.5">
          <UIcon
            name="i-lucide-message-square-quote"
            class="size-3.5"
          />{{ t('speakingMock.resultFromTeacher') }}
        </p>
        <p class="text-sm text-toned whitespace-pre-line text-pretty">
          {{ r.feedback }}
        </p>
      </div>
    </section>

    <!-- The AI examiner's detailed feedback (the teacher's mark is the result, so its own score is left out then) -->
    <AiWritingFeedback
      v-if="r.ai"
      skill="SPEAKING"
      exam="MULTILEVEL"
      :data="r.ai as any"
      :hide-score="r.score != null"
    />

    <!-- Their answers -->
    <section
      v-if="r.speaking.length"
      class="flex flex-col gap-3"
    >
      <h2 class="font-semibold text-highlighted px-1">
        {{ t('speakingMock.resultAnswers') }}
      </h2>
      <UCard
        v-for="p in r.speaking"
        :key="p.id"
        :ui="{ header: 'px-4 py-3 sm:px-5', body: 'p-4 sm:p-5' }"
      >
        <template #header>
          <h3 class="font-semibold text-highlighted">
            {{ partTitle(p) }}
          </h3>
        </template>
        <SpeakingAnswers
          :part="p"
          :recordings="r.responses"
          :empty-text="t('speakingMock.notRecorded')"
        />
      </UCard>
    </section>
  </div>
</template>
