<script setup lang="ts">
import { uploadFile } from '~/services/http'

/**
 * The Daily Topic: one question a day for everyone. Record an answer (20 seconds to 2 minutes), keep
 * it private or share it, and ask for an AI practice estimate if you like. Shared answers from other
 * students are below, each with room for a kind note.
 */
interface Note { id: string, from: string, reviewerId: string, strength: string, tip: string | null }
interface Ai { overall: number, fluency: number, vocabulary: number, grammar: number, pronunciation: number, summary: string, strengths: string[], improvements: string[], transcript: string }
interface DailyState {
  day: string
  topic: { id: string, title: string, prompt: string, followUps: string[], category: string, level: string } | null
  aiAvailable: boolean
  guidelines: boolean
  streak: number
  limits: { min: number, max: number }
  mine: { id: string, audioUrl: string, durationSeconds: number, shared: boolean, hidden: boolean, aiStatus: string, ai: Ai | null, notes: Note[] } | null
  entries: { id: string, userId: string, name: string, level: string, audioUrl: string, durationSeconds: number, notes: number, myNote: { strength: string, tip: string | null } | null }[]
}

const { t } = useI18n()
useSeoMeta({ title: () => t('arena.dailyTopic') })
const toast = useToast()
const arena = useArena()
const { confirm } = useDialogs()
const { data, refresh } = await useFetch<DailyState>('/api/speaking/daily')

const rec = useRecorder()
const share = ref(false)
const wantAi = ref(false)
const saving = ref(false)
const redo = ref(false)
const recording = computed(() => !data.value?.mine || redo.value)

watch(() => rec.elapsed.value, (s) => {
  if (rec.recording.value && data.value && s >= data.value.limits.max) rec.stop()
})
const tooShort = computed(() => !!rec.blob.value && rec.elapsed.value < (data.value?.limits.min ?? 20))
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

async function submit() {
  if (!rec.blob.value || !(await arena.ensureGuidelines(data.value?.guidelines))) return
  saving.value = true
  try {
    const up = await uploadFile(new File([rec.blob.value], `daily-${data.value?.day}.webm`, { type: rec.blob.value.type || 'audio/webm' }), { purpose: 'recording' })
    const res = await $fetch<{ xp: number }>('/api/speaking/daily', { method: 'POST', body: { audioUrl: up.url, durationSeconds: rec.elapsed.value, shared: share.value, ai: wantAi.value } })
    toast.add({ title: t('arena.answerSaved'), description: res.xp ? `+${res.xp} XP` : undefined, color: 'success', icon: 'i-lucide-check' })
    rec.reset()
    redo.value = false
    await refresh()
  } catch (e: any) {
    if (await arena.handle(e, t('arena.saveFailed'))) return submit()
  } finally {
    saving.value = false
  }
}

async function setShared(v: boolean) {
  if (!data.value?.mine) return
  await $fetch(`/api/speaking/daily/${data.value.mine.id}`, { method: 'PATCH', body: { shared: v } })
  await refresh()
}
async function remove() {
  if (!data.value?.mine || !(await confirm({ title: t('arena.deleteAnswer'), description: t('arena.deleteAnswerText') }))) return
  await $fetch(`/api/speaking/daily/${data.value.mine.id}`, { method: 'DELETE' })
  await refresh()
}

// The AI estimate arrives a little later.
let poll: ReturnType<typeof setInterval> | null = null
watch(() => data.value?.mine?.aiStatus, (s) => {
  if (poll) clearInterval(poll)
  poll = s === 'PENDING' ? setInterval(() => refresh(), 4000) : null
}, { immediate: true })
onBeforeUnmount(() => poll && clearInterval(poll))

const drafts = reactive<Record<string, { strength: string, tip: string, open: boolean, sending: boolean }>>({})
const draft = (id: string) => (drafts[id] ??= { strength: '', tip: '', open: false, sending: false })
async function sendNote(id: string) {
  const d = draft(id)
  if (!d.strength.trim()) return
  d.sending = true
  try {
    const res = await $fetch<{ xp: number }>(`/api/speaking/daily/${id}/notes`, { method: 'POST', body: { strength: d.strength, tip: d.tip || undefined } })
    toast.add({ title: t('arena.noteSent'), description: res.xp ? `+${res.xp} XP` : undefined, color: 'success', icon: 'i-lucide-heart' })
    d.open = false
    await refresh()
  } catch (e: any) {
    await arena.handle(e, t('arena.actionFailed'))
  } finally {
    d.sending = false
  }
}
const scores = computed(() => {
  const a = data.value?.mine?.ai
  return a ? [['fluency', a.fluency], ['vocabulary', a.vocabulary], ['grammar', a.grammar], ['pronunciation', a.pronunciation]] as const : []
})
</script>

<template>
  <AppPage
    :title="t('arena.dailyTopic')"
    icon="i-lucide-calendar-heart"
    back="/speaking"
    wide
  >
    <div
      v-if="data"
      class="w-full max-w-6xl grid lg:grid-cols-5 gap-5 items-start"
    >
      <div class="lg:col-span-3 flex flex-col gap-5">
        <!-- Topic -->
        <div class="rounded-2xl p-6 sm:p-7 bg-gradient-to-br from-warning-500 to-warning-700 text-white flex flex-col gap-3">
          <div class="flex items-center justify-between gap-3">
            <p class="text-sm font-semibold text-white/85 flex items-center gap-1.5">
              <UIcon
                name="i-lucide-calendar-days"
                class="size-4"
              />
              {{ localeDate(`${data.day}T12:00:00`, intlLocale(), { weekday: 'long', day: 'numeric', month: 'long' }) }}
            </p>
            <span class="rounded-full bg-white/15 px-3 py-1 text-sm font-semibold flex items-center gap-1">🔥 {{ t('arena.days', { n: data.streak }, data.streak) }}</span>
          </div>
          <p class="text-sm text-white/80">
            {{ data.topic?.title }}
          </p>
          <p class="text-2xl sm:text-3xl font-bold leading-snug">
            {{ data.topic?.prompt }}
          </p>
          <ul
            v-if="data.topic?.followUps.length"
            class="text-white/90 text-sm list-disc ps-5 flex flex-col gap-0.5"
          >
            <li
              v-for="q in data.topic.followUps"
              :key="q"
            >
              {{ q }}
            </li>
          </ul>
        </div>

        <!-- Record -->
        <UCard
          v-if="recording"
          :ui="{ body: 'p-5 sm:p-6 flex flex-col gap-5' }"
          data-testid="daily-recorder"
        >
          <div>
            <h2 class="font-semibold text-highlighted">
              {{ t('arena.recordTitle') }}
            </h2>
            <p class="text-sm text-muted">
              {{ t('arena.recordText', { min: data.limits.min, max: data.limits.max }) }}
            </p>
          </div>
          <div class="flex items-center gap-4">
            <UButton
              :icon="rec.recording.value ? 'i-lucide-square' : 'i-lucide-mic'"
              :color="rec.recording.value ? 'error' : 'primary'"
              size="xl"
              class="rounded-full size-16 justify-center"
              :aria-label="rec.recording.value ? t('arena.stop') : t('arena.record')"
              data-testid="daily-record"
              @click="rec.recording.value ? rec.stop() : rec.start()"
            />
            <div class="flex-1 h-14 flex items-center gap-[2px] overflow-hidden">
              <span
                v-for="(l, i) in rec.levels.value.slice(-90)"
                :key="i"
                class="w-1 rounded-full bg-primary/70"
                :style="{ height: `${Math.max(6, l * 100)}%` }"
              />
              <span
                v-if="!rec.levels.value.length"
                class="text-sm text-dimmed"
              >{{ t('arena.pressToRecord') }}</span>
            </div>
            <span
              class="text-lg font-bold tabular-nums"
              :class="rec.recording.value ? 'text-error' : 'text-highlighted'"
            >{{ mmss(rec.elapsed.value) }} / {{ mmss(data.limits.max) }}</span>
          </div>
          <UAlert
            v-if="rec.error.value"
            color="error"
            variant="subtle"
            icon="i-lucide-mic-off"
            :title="t('arena.noMic')"
            :description="rec.error.value"
          />
          <template v-if="rec.url.value && !rec.recording.value">
            <AudioPlayer :src="rec.url.value" />
            <p
              v-if="tooShort"
              class="text-sm text-warning"
            >
              {{ t('arena.tooShort', { min: data.limits.min }) }}
            </p>
            <div class="grid sm:grid-cols-2 gap-3">
              <div class="flex items-center justify-between gap-3 rounded-xl ring ring-default px-3 py-2.5">
                <span class="text-sm">
                  <span class="block font-medium text-highlighted">{{ t('arena.shareIt') }}</span>
                  <span class="block text-xs text-muted">{{ t('arena.shareItText') }}</span>
                </span>
                <USwitch
                  v-model="share"
                  data-testid="daily-share"
                />
              </div>
              <div
                v-if="data.aiAvailable"
                class="flex items-center justify-between gap-3 rounded-xl ring ring-default px-3 py-2.5"
              >
                <span class="text-sm">
                  <span class="block font-medium text-highlighted">{{ t('arena.aiEstimate') }}</span>
                  <span class="block text-xs text-muted">{{ t('arena.aiEstimateText') }}</span>
                </span>
                <USwitch
                  v-model="wantAi"
                  data-testid="daily-ai"
                />
              </div>
            </div>
            <div class="flex gap-2 justify-end">
              <UButton
                :label="t('arena.recordAgain')"
                icon="i-lucide-rotate-ccw"
                color="neutral"
                variant="ghost"
                @click="rec.reset()"
              />
              <UButton
                v-if="redo"
                :label="t('common.cancel')"
                color="neutral"
                variant="outline"
                @click="rec.reset(); redo = false"
              />
              <UButton
                :label="t('arena.submitAnswer')"
                icon="i-lucide-send"
                :loading="saving"
                :disabled="tooShort"
                data-testid="daily-submit"
                @click="submit"
              />
            </div>
          </template>
        </UCard>

        <!-- My answer -->
        <UCard
          v-else-if="data.mine"
          :ui="{ body: 'p-5 sm:p-6 flex flex-col gap-4' }"
          data-testid="daily-mine"
        >
          <div class="flex items-center justify-between gap-3">
            <h2 class="font-semibold text-highlighted flex items-center gap-2">
              <UIcon
                name="i-lucide-circle-check"
                class="size-5 text-success"
              />
              {{ t('arena.yourAnswer') }}
            </h2>
            <div class="flex gap-1">
              <UButton
                :label="t('arena.recordAgain')"
                icon="i-lucide-rotate-ccw"
                color="neutral"
                variant="ghost"
                size="sm"
                @click="redo = true"
              />
              <UButton
                icon="i-lucide-trash-2"
                color="error"
                variant="ghost"
                size="sm"
                :aria-label="t('arena.deleteAnswer')"
                @click="remove"
              />
            </div>
          </div>
          <AudioPlayer :src="data.mine.audioUrl" />
          <div class="flex items-center justify-between gap-3 rounded-xl ring ring-default px-3 py-2.5">
            <span class="text-sm">
              <span class="block font-medium text-highlighted">{{ data.mine.shared ? t('arena.sharedNow') : t('arena.privateNow') }}</span>
              <span class="block text-xs text-muted">{{ data.mine.hidden ? t('arena.hiddenByMod') : data.mine.shared ? t('arena.sharedNowText') : t('arena.privateNowText') }}</span>
            </span>
            <USwitch
              :model-value="data.mine.shared"
              :disabled="data.mine.hidden"
              @update:model-value="setShared"
            />
          </div>

          <!-- AI estimate -->
          <div
            v-if="data.mine.aiStatus === 'PENDING'"
            class="flex items-center gap-2 text-sm text-muted"
          >
            <UIcon
              name="i-lucide-loader-circle"
              class="size-4 animate-spin"
            />
            {{ t('arena.aiWorking') }}
          </div>
          <div
            v-else-if="data.mine.ai"
            class="rounded-xl bg-elevated/50 p-4 flex flex-col gap-3"
            data-testid="daily-ai-result"
          >
            <div class="flex items-center gap-3">
              <span
                v-if="data.mine.ai.overall > 0"
                class="size-12 rounded-xl bg-primary/10 text-primary grid place-items-center text-xl font-bold"
              >{{ data.mine.ai.overall }}</span>
              <span
                v-else
                class="size-12 rounded-xl bg-warning/10 text-warning grid place-items-center"
              ><UIcon
                name="i-lucide-mic-off"
                class="size-6"
              /></span>
              <div>
                <p class="font-semibold text-highlighted">
                  {{ t('arena.aiBand') }}
                </p>
                <p class="text-xs text-muted">
                  {{ t('arena.aiDisclaimer') }}
                </p>
              </div>
            </div>
            <div
              v-if="data.mine.ai.overall > 0"
              class="grid grid-cols-2 sm:grid-cols-4 gap-2"
            >
              <div
                v-for="[k, v] in scores"
                :key="k"
                class="rounded-lg bg-default ring ring-default px-3 py-2"
              >
                <p class="text-xs text-muted">
                  {{ t(`arena.crit.${k}`) }}
                </p>
                <p class="font-bold text-highlighted">
                  {{ v }}
                </p>
              </div>
            </div>
            <p class="text-sm">
              {{ data.mine.ai.summary }}
            </p>
            <ul
              v-if="data.mine.ai.improvements.length"
              class="text-sm text-muted flex flex-col gap-1"
            >
              <li
                v-for="x in data.mine.ai.improvements"
                :key="x"
              >
                💡 {{ x }}
              </li>
            </ul>
          </div>
          <p
            v-else-if="data.mine.aiStatus === 'FAILED'"
            class="text-sm text-warning"
          >
            {{ t('arena.aiFailed') }}
          </p>

          <div class="flex flex-col gap-2">
            <p class="font-semibold text-highlighted text-sm">
              {{ t('arena.notesForYou', { n: data.mine.notes.length }, data.mine.notes.length) }}
            </p>
            <p
              v-if="!data.mine.notes.length"
              class="text-sm text-muted"
            >
              {{ data.mine.shared ? t('arena.noNotesYet') : t('arena.shareForNotes') }}
            </p>
            <div
              v-for="n in data.mine.notes"
              :key="n.id"
              class="rounded-xl bg-elevated/50 p-3 flex gap-3"
            >
              <SpeakingAvatar
                :name="n.from"
                size="sm"
              />
              <div class="flex-1 min-w-0">
                <p class="text-sm font-medium text-highlighted">
                  {{ n.from }}
                </p>
                <p class="text-sm">
                  👍 {{ n.strength }}
                </p>
                <p
                  v-if="n.tip"
                  class="text-sm text-muted"
                >
                  💡 {{ n.tip }}
                </p>
              </div>
              <UButton
                icon="i-lucide-flag"
                color="neutral"
                variant="ghost"
                size="xs"
                :aria-label="t('arena.report')"
                @click="arena.report({ id: n.reviewerId, name: n.from }, { entryId: null, roomId: null })"
              />
            </div>
          </div>
        </UCard>
      </div>

      <!-- Community -->
      <UCard
        class="lg:col-span-2"
        :ui="{ body: 'p-4 sm:p-5 flex flex-col gap-3' }"
      >
        <h2 class="font-semibold text-highlighted flex items-center gap-2">
          <UIcon
            name="i-lucide-users"
            class="size-4 text-primary"
          />
          {{ t('arena.community') }}
          <UBadge
            :label="String(data.entries.length)"
            color="neutral"
            variant="subtle"
            size="sm"
          />
        </h2>
        <p
          v-if="!data.entries.length"
          class="text-sm text-muted"
        >
          {{ t('arena.noShared') }}
        </p>
        <div
          v-for="e in data.entries"
          :key="e.id"
          class="rounded-xl ring ring-default p-3 flex flex-col gap-2.5"
          :data-testid="`daily-entry-${e.id}`"
        >
          <div class="flex items-center gap-2.5">
            <SpeakingAvatar
              :name="e.name"
              size="sm"
            />
            <span class="flex-1 min-w-0">
              <span class="block text-sm font-semibold text-highlighted truncate">{{ e.name }}</span>
              <span class="block text-xs text-muted">{{ e.level }} · {{ mmss(e.durationSeconds) }} · {{ t('arena.notesCount', { n: e.notes }, e.notes) }}</span>
            </span>
            <UDropdownMenu
              :items="[[{ label: t('arena.report'), icon: 'i-lucide-flag', onSelect: () => arena.report({ id: e.userId, name: e.name }, { entryId: e.id }).then((ok) => { if (ok) refresh() }) }, { label: t('arena.block'), icon: 'i-lucide-user-x', onSelect: () => arena.block({ id: e.userId, name: e.name }).then(() => refresh()) }]]"
            >
              <UButton
                icon="i-lucide-ellipsis"
                color="neutral"
                variant="ghost"
                size="xs"
                :aria-label="t('arena.more')"
              />
            </UDropdownMenu>
          </div>
          <AudioPlayer
            :src="e.audioUrl"
            compact
          />
          <p
            v-if="e.myNote && !draft(e.id).open"
            class="text-xs text-success flex items-center gap-1"
          >
            <UIcon
              name="i-lucide-check"
              class="size-3.5"
            />
            {{ t('arena.youWrote', { text: e.myNote.strength }) }}
          </p>
          <template v-if="draft(e.id).open">
            <UInput
              v-model="draft(e.id).strength"
              :placeholder="t('arena.strengthPh')"
              :maxlength="FEEDBACK_MAX"
              icon="i-lucide-thumbs-up"
              size="sm"
            />
            <UInput
              v-model="draft(e.id).tip"
              :placeholder="t('arena.tipPh')"
              :maxlength="FEEDBACK_MAX"
              icon="i-lucide-lightbulb"
              size="sm"
            />
            <div class="flex justify-end gap-1">
              <UButton
                :label="t('common.cancel')"
                color="neutral"
                variant="ghost"
                size="xs"
                @click="draft(e.id).open = false"
              />
              <UButton
                :label="t('arena.sendNote')"
                icon="i-lucide-send"
                size="xs"
                :loading="draft(e.id).sending"
                :disabled="!draft(e.id).strength.trim()"
                @click="sendNote(e.id)"
              />
            </div>
          </template>
          <UButton
            v-else
            :label="e.myNote ? t('arena.editNote') : t('arena.leaveNote')"
            icon="i-lucide-message-square-heart"
            color="neutral"
            variant="soft"
            size="xs"
            class="self-start"
            @click="Object.assign(draft(e.id), { open: true, strength: e.myNote?.strength ?? '', tip: e.myNote?.tip ?? '' })"
          />
        </div>
      </UCard>
    </div>
  </AppPage>
</template>
