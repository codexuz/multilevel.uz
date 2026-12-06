<script setup lang="ts">
import type { SpeakingPart } from '~/types/ielts'
import type { SpeakingRecording } from '~/components/exam/SpeakingExam.vue'
import type { SpeakingStep } from '~~/shared/utils/speaking'
import { uploadFile } from '~/services/http'

/**
 * Running a Speaking mock exam on the teacher's device, for the candidate in the room: the test's
 * Multilevel Speaking with no skipping. Each answer is uploaded and kept under the candidate's name as
 * soon as it is recorded, so an exam cut off part-way can carry on from the next turn.
 */
definePageMeta({ layout: 'exam', middleware: 'teacher' })
const { t, locale } = useI18n()
const toast = useToast()
const route = useRoute()
const id = String(route.params.id)

interface MockView {
  mock: { id: string, candidateName: string, testTitle: string, status: 'IN_PROGRESS' | 'DONE', testId: string | null }
  responses: { partId: string, position: number }[]
  speaking: (SpeakingPart & { imageUrl?: string | null })[]
}
const { data, error } = await useFetch<MockView>(`/api/teacher/speaking-mocks/${id}`)
if (data.value?.mock.status === 'DONE') await navigateTo(`/teacher/speaking-mock/${id}`, { replace: true })
useSeoMeta({ title: () => (data.value ? `${data.value.mock.candidateName} · ${t('speakingMock.title')}` : t('speakingMock.title')), robots: 'noindex' })

const steps = computed(() => speakingSteps(data.value?.speaking ?? []))
const kept = computed(() => (data.value?.responses ?? []).map(r => `${r.partId}:${r.position}`))
/** Where to carry on: the first turn not kept yet. */
const startAt = computed(() => {
  const done = new Set(kept.value)
  const i = steps.value.findIndex(s => !done.has(`${s.partId}:${s.position}`))
  return i === -1 ? steps.value.length : i
})
const resuming = computed(() => kept.value.length > 0 && startAt.value < steps.value.length)

/** Upload, then keep it under the candidate: tried twice before giving up. */
async function keep(blob: Blob, step: SpeakingStep): Promise<string> {
  let lastError: unknown
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const up = await uploadFile(new File([blob], `mock-${step.partId}-${step.position}.webm`, { type: blob.type || 'audio/webm' }), { purpose: 'recording' })
      await $fetch(`/api/teacher/speaking-mocks/${id}/responses`, {
        method: 'POST',
        body: { partId: step.partId, position: step.position, audioRef: up.url, durationSeconds: Math.round(steps.value.find(s => s.partId === step.partId && s.position === step.position)?.speakSeconds ?? 0) }
      })
      return up.url
    } catch (e) {
      lastError = e
    }
  }
  throw lastError
}

const finishing = ref(false)
const done = ref(false)
async function finish(recordings: SpeakingRecording[]) {
  finishing.value = true
  const results = await Promise.all(recordings.map(async (r) => {
    const ok = await (r.audioRef ?? Promise.resolve(null))
    if (ok) {
      // Now the true length is known: keep it with the answer.
      await $fetch(`/api/teacher/speaking-mocks/${id}/responses`, { method: 'POST', body: { partId: r.partId, position: r.position, audioRef: ok, durationSeconds: r.durationSeconds } }).catch(() => {})
      return true
    }
    // One more go for an answer whose upload failed.
    const step = steps.value.find(s => s.partId === r.partId && s.position === r.position)
    return step ? keep(r.blob, step).then(() => true, () => false) : false
  }))
  const lost = results.filter(x => !x).length
  await $fetch(`/api/teacher/speaking-mocks/${id}/finish`, { method: 'POST', body: { locale: locale.value } }).catch(() => {})
  done.value = true
  if (lost) toast.add({ title: t('speakingMock.someLost', { n: lost }, lost), color: 'warning', duration: 10000 })
  await navigateTo(`/teacher/speaking-mock/${id}`, { replace: true })
}

// Closing the tab mid-exam asks first (the answers so far are kept either way).
function onBeforeUnload(e: BeforeUnloadEvent) {
  if (done.value) return
  e.preventDefault()
}
onMounted(() => window.addEventListener('beforeunload', onBeforeUnload))
onBeforeUnmount(() => window.removeEventListener('beforeunload', onBeforeUnload))
</script>

<template>
  <div class="h-full min-h-0 flex flex-col">
    <UEmpty
      v-if="error || !data"
      icon="i-lucide-circle-alert"
      :title="t('speakingMock.notFound')"
      :description="errorMessage(error)"
      :actions="[{ label: t('speakingMock.backToList'), to: '/teacher/speaking-mock', color: 'neutral', variant: 'outline' }]"
      class="m-auto"
    />
    <UEmpty
      v-else-if="!data.speaking.length"
      icon="i-lucide-file-x"
      :title="t('speakingMock.testGone')"
      :description="t('speakingMock.testGoneText')"
      :actions="[{ label: t('speakingMock.openResult'), to: `/teacher/speaking-mock/${id}`, color: 'neutral', variant: 'outline' }]"
      class="m-auto"
    />
    <div
      v-else-if="finishing"
      class="m-auto flex flex-col items-center gap-3 text-center px-6"
      role="status"
    >
      <UIcon
        name="i-lucide-loader-circle"
        class="size-8 animate-spin text-primary"
      />
      <p class="font-semibold text-highlighted">
        {{ t('speakingMock.saving') }}
      </p>
      <p class="text-sm text-muted">
        {{ t('speakingMock.savingText') }}
      </p>
    </div>
    <template v-else>
      <UAlert
        v-if="resuming"
        icon="i-lucide-history"
        color="info"
        variant="subtle"
        :title="t('speakingMock.resuming', { n: kept.length, total: steps.length })"
        class="rounded-none border-b border-default"
      />
      <ExamSpeakingExam
        class="flex-1 min-h-0"
        :parts="data.speaking"
        leave-to="/teacher/speaking-mock"
        :upload="keep"
        :candidate="data.mock.candidateName"
        :start-at="startAt"
        :kept="kept"
        strict
        @submit="finish"
      />
    </template>
  </div>
</template>
