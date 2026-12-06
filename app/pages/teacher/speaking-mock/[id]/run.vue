<script setup lang="ts">
import type { SpeakingPart } from '~/types/ielts'
import type { SpeakingStep } from '~~/shared/utils/speaking'

/**
 * Running a Speaking mock exam on the teacher's device, for the candidate in the room: the test's
 * Multilevel Speaking with no skipping. No answer is lost: each is kept on this device the moment it
 * is recorded (mock-outbox.ts), sent with retries, and taken off the device only once the server has
 * it. An exam cut off part-way carries on from the next turn; answers that could not be sent yet go
 * when the connection is back, here or the next time Speaking mock is opened.
 */
definePageMeta({ layout: 'exam', middleware: 'teacher' })
const { t, locale } = useI18n()
const { me } = useMe()
const route = useRoute()
const id = String(route.params.id)

interface MockView {
  mock: { id: string, candidateName: string, testTitle: string, status: 'IN_PROGRESS' | 'DONE', testId: string | null }
  responses: { partId: string, position: number }[]
  speaking: (SpeakingPart & { imageUrl?: string | null })[]
}
const { data, error, refresh } = await useFetch<MockView>(`/api/teacher/speaking-mocks/${id}`)
if (data.value?.mock.status === 'DONE') await navigateTo(`/teacher/speaking-mock/${id}`, { replace: true })
useSeoMeta({ title: () => (data.value ? `${data.value.mock.candidateName} · ${t('speakingMock.title')}` : t('speakingMock.title')), robots: 'noindex' })

const steps = computed(() => speakingSteps(data.value?.speaking ?? []))
/** Answers still on this device (recorded, not yet on the server): they count as done. */
const onDevice = ref<string[]>([])
const kept = computed(() => [...new Set([...(data.value?.responses ?? []).map(r => `${r.partId}:${r.position}`), ...onDevice.value])])
/** Where to carry on: the first turn not kept yet. */
const startAt = computed(() => {
  const done = new Set(kept.value)
  const i = steps.value.findIndex(s => !done.has(`${s.partId}:${s.position}`))
  return i === -1 ? steps.value.length : i
})
const resuming = computed(() => kept.value.length > 0 && startAt.value < steps.value.length)

const teacherId = () => me.value?.id ?? ''
async function readDevice() {
  onDevice.value = (await outboxList(teacherId(), id)).map(a => `${a.partId}:${a.position}`)
}
// Answers left from before (a reload, a lost connection) go first; then the exam carries on after them.
onMounted(async () => {
  await readDevice()
  if (onDevice.value.length) {
    const { saved } = await flushMockOutbox(teacherId(), id)
    if (saved) await refresh()
    await readDevice()
  }
})

/** Keeps an answer: on this device first, then sent (retried for about a minute; after that it waits on the device). */
async function keep(blob: Blob, step: SpeakingStep, seconds: number): Promise<string> {
  const answer: MockAnswer = {
    key: `${id}:${step.partId}:${step.position}`, teacherId: teacherId(), mockId: id, partId: step.partId, position: step.position,
    durationSeconds: Math.round(seconds), blob, at: Date.now()
  }
  await outboxPut(answer)
  await deliverWithRetry(answer)
  return answer.key
}

// ─── The end: every answer sent, or waiting safely on the device ───
const finishing = ref(false)
const stuck = ref(false)
const left = ref(0)
const total = ref(0)
const done = ref(false)
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

async function finish(recordings: { audioRef?: Promise<string | null> }[]) {
  finishing.value = true
  total.value = recordings.length
  // Each answer's own sending first (it may still be retrying).
  await Promise.all(recordings.map(r => r.audioRef ?? null))
  await settle()
}

/** Sends what is left, a few times; if the connection is still down, says so and lets the teacher choose. */
async function settle() {
  stuck.value = false
  for (const wait of [3000, 6000, 10000, 0]) {
    left.value = (await flushMockOutbox(teacherId(), id)).left
    if (!left.value) return complete()
    if (wait) await sleep(wait)
  }
  stuck.value = true
}

/** The exam is over: to the answers (any still on the device go from there when they can). */
async function complete() {
  await $fetch(`/api/teacher/speaking-mocks/${id}/finish`, { method: 'POST', body: { locale: locale.value } }).catch(() => {})
  done.value = true
  await navigateTo(`/teacher/speaking-mock/${id}`, { replace: true })
}

const onOnline = () => {
  if (stuck.value) settle()
}
// Closing the tab mid-exam asks first (the answers so far are kept either way).
function onLeavePage(e: BeforeUnloadEvent) {
  if (done.value) return
  e.preventDefault()
}
onMounted(() => {
  window.addEventListener('beforeunload', onLeavePage)
  window.addEventListener('online', onOnline)
})
onBeforeUnmount(() => {
  window.removeEventListener('beforeunload', onLeavePage)
  window.removeEventListener('online', onOnline)
})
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
      class="m-auto flex flex-col items-center gap-3 text-center px-6 max-w-md"
      role="status"
      data-testid="mock-saving"
    >
      <template v-if="!stuck">
        <UIcon
          name="i-lucide-loader-circle"
          class="size-8 animate-spin text-primary"
        />
        <p class="font-semibold text-highlighted">
          {{ t('speakingMock.saving') }}
        </p>
        <p class="text-sm text-muted">
          {{ left ? t('speakingMock.savingLeft', { n: left }, left) : t('speakingMock.savingText') }}
        </p>
      </template>
      <template v-else>
        <div class="size-12 rounded-full bg-warning/10 text-warning grid place-items-center">
          <UIcon
            name="i-lucide-wifi-off"
            class="size-6"
          />
        </div>
        <p class="font-semibold text-highlighted">
          {{ t('speakingMock.waitingTitle', { n: left }, left) }}
        </p>
        <p class="text-sm text-muted text-pretty">
          {{ t('speakingMock.waitingText') }}
        </p>
        <div class="flex flex-wrap justify-center gap-2 mt-1">
          <UButton
            :label="t('common.tryAgain')"
            icon="i-lucide-refresh-cw"
            data-testid="mock-saving-retry"
            @click="settle"
          />
          <UButton
            :label="t('speakingMock.continueAnyway')"
            color="neutral"
            variant="outline"
            data-testid="mock-saving-continue"
            @click="complete"
          />
        </div>
      </template>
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
