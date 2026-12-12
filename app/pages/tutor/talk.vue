<script setup lang="ts">
import type { TalkFeedback, TalkLine } from '#shared/utils/talk'

/**
 * Daily speaking with Mee: a full-screen voice call (as voice modes in AI chats are), five minutes a
 * day on the day's topic. Before: the topic and the minutes left. During: Mee in a glow that moves
 * with whoever is talking, the clock, captions, mute and hang up. After: what was said and Mee's
 * notes on it (composables/useTalkCall.ts, server/routes/_ws/talk.ts).
 */
definePageMeta({ layout: false })

const { t, locale } = useI18n()
const toast = useToast()
useSeoMeta({ title: () => t('talk.title'), robots: 'noindex' })

interface Today { enabled: boolean, topic: string, limit: number, used: number, left: number, recent: { id: string, topic: string, startedAt: string, seconds: number, hasFeedback: boolean }[] }
const { data: today, refresh } = await useFetch<Today>('/api/me/talk')

const call = useTalkCall()
const captions = ref(true)
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.max(0, s) % 60).padStart(2, '0')}`
const leftToday = computed(() => today.value?.left ?? 0)
const lastOf = (role: TalkLine['role']) => [...call.lines.value].reverse().find(l => l.role === role)?.text ?? ''
const status = computed(() => (call.muted.value && call.live.value ? t('talk.muted') : t(`talk.state.${call.state.value}`)))
const errorText = computed(() => (call.error.value ? t(`talk.error.${call.error.value}`) : ''))
/** The orb grows with the voice; the ring shows the minutes going. */
const orbScale = computed(() => 1 + call.level.value * 0.35)
const share = computed(() => (call.left.value ? call.remaining.value / call.left.value : 1))
const RING = 2 * Math.PI * 46

// ---- after the call: what was said and Mee's notes ----
const feedback = ref<TalkFeedback | null>(null)
const feedbackState = ref<'idle' | 'loading' | 'none' | 'failed'>('idle')
async function loadFeedback(id: string) {
  feedbackState.value = 'loading'
  try {
    const r = await $fetch<{ feedback: TalkFeedback | null }>(`/api/me/talk/${id}/feedback`, { method: 'POST', body: { locale: locale.value } })
    feedback.value = r.feedback
    feedbackState.value = r.feedback ? 'idle' : 'none'
  } catch (e) {
    feedbackState.value = 'failed'
    toast.add({ title: t('talk.notesFailed'), description: errorMessage(e), color: 'error' })
  }
}
watch(() => call.state.value, async (s) => {
  if (s !== 'ended') return
  await refresh()
  feedback.value = null
  if (call.sessionId.value && call.seconds.value >= TALK_MIN_FEEDBACK_SECONDS) await loadFeedback(call.sessionId.value)
  else feedbackState.value = 'none'
})

function begin() {
  feedback.value = null
  feedbackState.value = 'idle'
  void call.start()
}
</script>

<template>
  <div
    class="talk min-h-dvh flex flex-col text-white"
    data-testid="talk-page"
  >
    <!-- Top bar -->
    <header class="flex items-center gap-3 px-4 sm:px-6 h-16 shrink-0">
      <UButton
        v-if="!call.live.value && call.state.value !== 'connecting'"
        to="/tutor"
        icon="i-lucide-arrow-left"
        color="neutral"
        variant="ghost"
        class="text-white hover:bg-white/10"
        :aria-label="t('tutor.title')"
      />
      <span class="font-bold">{{ t('talk.title') }}</span>
      <span
        v-if="call.live.value"
        class="ms-auto inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1.5 text-sm font-bold tabular-nums"
        :class="call.remaining.value <= 30 ? 'text-amber-300' : ''"
        data-testid="talk-clock"
      >
        <span class="size-2 rounded-full bg-red-500 animate-pulse" />{{ clock(call.remaining.value) }}
      </span>
      <span
        v-else-if="call.state.value === 'idle' && today?.enabled"
        class="ms-auto text-sm text-white/70 tabular-nums"
      >{{ t('talk.leftToday', { time: clock(leftToday) }) }}</span>
    </header>

    <!-- Before the call -->
    <main
      v-if="call.state.value === 'idle' || call.state.value === 'error'"
      class="flex-1 flex flex-col items-center justify-center gap-6 px-6 pb-16 text-center"
    >
      <MeeMascot
        :mood="leftToday > 0 ? 'wave' : 'sleep'"
        :size="132"
      />
      <template v-if="!today?.enabled">
        <h1 class="text-2xl sm:text-3xl font-extrabold">
          {{ t('talk.unavailable') }}
        </h1>
        <p class="text-white/70 max-w-sm">
          {{ t('talk.unavailableText') }}
        </p>
      </template>
      <template v-else-if="leftToday <= 0">
        <h1 class="text-2xl sm:text-3xl font-extrabold">
          {{ t('talk.doneToday') }}
        </h1>
        <p class="text-white/70 max-w-sm">
          {{ t('talk.doneTodayText') }}
        </p>
      </template>
      <template v-else>
        <div class="flex flex-col gap-2 max-w-md">
          <p class="text-xs font-bold uppercase tracking-wider text-white/60">
            {{ t('talk.topicToday') }}
          </p>
          <h1 class="text-2xl sm:text-3xl font-extrabold text-balance">
            {{ today.topic }}
          </h1>
          <p class="text-white/70">
            {{ t('talk.lead') }}
          </p>
        </div>
        <UAlert
          v-if="call.state.value === 'error'"
          color="error"
          variant="subtle"
          icon="i-lucide-circle-alert"
          :title="errorText"
          class="max-w-md text-start"
        />
        <button
          type="button"
          class="talk-start group relative grid place-items-center size-24 rounded-full bg-white text-primary shadow-xl transition-transform hover:scale-105 active:scale-95 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-white/40"
          :aria-label="t('talk.start')"
          data-testid="talk-start"
          @click="begin"
        >
          <UIcon
            name="i-lucide-mic"
            class="size-10"
          />
        </button>
        <p class="text-sm text-white/60">
          {{ t('talk.startHint', { time: clock(leftToday) }) }}
        </p>
      </template>
    </main>

    <!-- The call -->
    <main
      v-else-if="call.live.value || call.state.value === 'connecting'"
      class="flex-1 flex flex-col items-center justify-between gap-6 px-6 pb-8"
    >
      <p class="text-sm text-white/70 text-center max-w-md text-balance">
        {{ call.topic.value || today?.topic }}
      </p>

      <div class="relative grid place-items-center size-72 sm:size-80">
        <!-- The minutes going, round the orb -->
        <svg
          class="absolute inset-0 -rotate-90"
          viewBox="0 0 100 100"
          aria-hidden="true"
        >
          <circle
            cx="50"
            cy="50"
            r="46"
            fill="none"
            stroke="rgb(255 255 255 / .12)"
            stroke-width="1.5"
          />
          <circle
            cx="50"
            cy="50"
            r="46"
            fill="none"
            stroke="rgb(255 255 255 / .7)"
            stroke-width="1.5"
            stroke-linecap="round"
            :stroke-dasharray="RING"
            :stroke-dashoffset="RING * (1 - share)"
            class="transition-[stroke-dashoffset] duration-300"
          />
        </svg>
        <div
          class="talk-orb absolute size-48 sm:size-56 rounded-full"
          :class="`talk-orb--${call.state.value}`"
          :style="{ transform: `scale(${orbScale})` }"
        />
        <MeeMascot
          :mood="call.state.value === 'thinking' ? 'think' : call.state.value === 'speaking' ? 'happy' : 'read'"
          :size="120"
          class="relative"
        />
      </div>

      <div class="flex flex-col items-center gap-3 w-full max-w-xl min-h-32">
        <p
          class="text-sm font-bold text-white/80"
          aria-live="polite"
        >
          {{ status }}
        </p>
        <div
          v-if="captions"
          class="flex flex-col gap-1.5 text-center"
          data-testid="talk-captions"
        >
          <p
            v-if="lastOf('assistant')"
            class="text-lg sm:text-xl font-semibold text-balance line-clamp-3"
          >
            {{ lastOf('assistant') }}
          </p>
          <p
            v-if="lastOf('user')"
            class="text-sm text-white/60 text-balance line-clamp-2"
          >
            {{ t('talk.you') }}: {{ lastOf('user') }}
          </p>
        </div>
      </div>

      <div class="flex items-center gap-5">
        <UButton
          :icon="captions ? 'i-lucide-captions' : 'i-lucide-captions-off'"
          color="neutral"
          variant="ghost"
          size="xl"
          class="talk-ctl"
          :aria-label="t('talk.captions')"
          :aria-pressed="captions"
          @click="captions = !captions"
        />
        <UButton
          :icon="call.muted.value ? 'i-lucide-mic-off' : 'i-lucide-mic'"
          color="neutral"
          variant="ghost"
          size="xl"
          class="talk-ctl"
          :class="call.muted.value ? 'bg-white! text-neutral-900!' : ''"
          :aria-label="call.muted.value ? t('talk.unmute') : t('talk.mute')"
          :aria-pressed="call.muted.value"
          :disabled="!call.live.value"
          @click="call.muted.value = !call.muted.value"
        />
        <UButton
          icon="i-lucide-phone-off"
          color="error"
          size="xl"
          class="talk-ctl talk-ctl--end"
          :aria-label="t('talk.end')"
          data-testid="talk-end"
          @click="call.stop()"
        />
      </div>
    </main>

    <!-- After the call -->
    <main
      v-else
      class="flex-1 w-full max-w-2xl mx-auto flex flex-col gap-5 px-4 sm:px-6 pb-10"
      data-testid="talk-ended"
    >
      <div class="flex items-center gap-4">
        <MeeMascot
          mood="cheer"
          :size="72"
        />
        <div class="min-w-0">
          <h1 class="text-2xl font-extrabold">
            {{ t('talk.endedTitle') }}
          </h1>
          <p class="text-white/70 text-sm">
            {{ t('talk.endedText', { time: clock(call.seconds.value) }) }}
          </p>
        </div>
      </div>

      <!-- Mee's notes -->
      <section class="rounded-2xl bg-white text-default p-5 flex flex-col gap-4">
        <div
          v-if="feedbackState === 'loading'"
          class="flex items-center gap-3 text-muted"
        >
          <UIcon
            name="i-lucide-loader-circle"
            class="size-5 animate-spin"
          />{{ t('talk.notesLoading') }}
        </div>
        <p
          v-else-if="feedbackState === 'none'"
          class="text-muted"
        >
          {{ t('talk.notesNone') }}
        </p>
        <div
          v-else-if="feedbackState === 'failed'"
          class="flex flex-wrap items-center gap-3"
        >
          <span class="text-muted">{{ t('talk.notesFailed') }}</span>
          <UButton
            :label="t('common.tryAgain')"
            size="sm"
            variant="soft"
            @click="call.sessionId.value && loadFeedback(call.sessionId.value)"
          />
        </div>
        <template v-else-if="feedback">
          <div class="flex items-start justify-between gap-3">
            <h2 class="font-extrabold text-highlighted">
              {{ t('talk.notes') }}
            </h2>
            <UBadge
              v-if="feedback.level"
              :label="t('talk.level', { level: feedback.level })"
              color="primary"
              variant="soft"
            />
          </div>
          <p class="text-toned">
            {{ feedback.summary }}
          </p>
          <div
            v-if="feedback.strengths.length"
            class="flex flex-col gap-1.5"
          >
            <h3 class="text-sm font-bold text-highlighted">
              {{ t('talk.strengths') }}
            </h3>
            <ul class="flex flex-col gap-1 text-sm text-toned">
              <li
                v-for="s in feedback.strengths"
                :key="s"
                class="flex gap-2"
              >
                <UIcon
                  name="i-lucide-check"
                  class="size-4 mt-0.5 shrink-0 text-success"
                />{{ s }}
              </li>
            </ul>
          </div>
          <div
            v-if="feedback.fixes.length"
            class="flex flex-col gap-2"
          >
            <h3 class="text-sm font-bold text-highlighted">
              {{ t('talk.fixes') }}
            </h3>
            <div
              v-for="(f, i) in feedback.fixes"
              :key="i"
              class="rounded-xl bg-elevated p-3 flex flex-col gap-1 text-sm"
            >
              <p class="text-muted line-through decoration-error/60">
                {{ f.said }}
              </p>
              <p class="font-bold text-success">
                {{ f.better }}
              </p>
              <p class="text-xs text-muted">
                {{ f.why }}
              </p>
            </div>
          </div>
          <div
            v-if="feedback.phrases.length"
            class="flex flex-col gap-2"
          >
            <h3 class="text-sm font-bold text-highlighted">
              {{ t('talk.phrases') }}
            </h3>
            <div class="flex flex-wrap gap-1.5">
              <UBadge
                v-for="p in feedback.phrases"
                :key="p"
                :label="p"
                color="neutral"
                variant="subtle"
              />
            </div>
          </div>
        </template>
      </section>

      <!-- What was said -->
      <section
        v-if="call.lines.value.length"
        class="flex flex-col gap-2"
      >
        <h2 class="text-sm font-bold text-white/70">
          {{ t('talk.transcript') }}
        </h2>
        <div
          v-for="(l, i) in call.lines.value"
          :key="i"
          class="max-w-[85%] rounded-2xl px-3.5 py-2 text-sm"
          :class="l.role === 'user' ? 'self-end bg-white text-neutral-900' : 'self-start bg-white/10'"
        >
          {{ l.text }}
        </div>
      </section>

      <div class="grid grid-cols-2 gap-3 mt-2">
        <UButton
          to="/tutor"
          :label="t('talk.backToChat')"
          icon="i-lucide-message-circle"
          color="neutral"
          variant="outline"
          size="lg"
          class="justify-center bg-transparent text-white ring-white/30 hover:bg-white/10"
        />
        <UButton
          v-if="leftToday > 0"
          :label="t('talk.again', { time: clock(leftToday) })"
          icon="i-lucide-mic"
          size="lg"
          class="justify-center"
          @click="begin"
        />
      </div>
    </main>
  </div>
</template>

<style scoped>
.talk {
  background:
    radial-gradient(60rem 40rem at 50% 40%, color-mix(in oklab, var(--ui-primary) 45%, transparent), transparent 70%),
    #0b0b1a;
}
.talk-orb {
  background: radial-gradient(circle, color-mix(in oklab, var(--ui-primary) 85%, white) 0%, color-mix(in oklab, var(--ui-primary) 40%, transparent) 55%, transparent 72%);
  filter: blur(6px);
  transition: transform 90ms linear;
}
.talk-orb--connecting { animation: talk-breathe 1.6s ease-in-out infinite; }
.talk-orb--thinking { animation: talk-breathe 1.1s ease-in-out infinite; }
@keyframes talk-breathe {
  50% { opacity: .55; }
}
.talk-ctl { width: 3.5rem; height: 3.5rem; border-radius: 9999px; justify-content: center; background: rgb(255 255 255 / .12); color: white; }
.talk-ctl:hover { background: rgb(255 255 255 / .2); }
.talk-ctl--end { width: 4.5rem; background: var(--ui-error); }
.talk-ctl--end:hover { background: color-mix(in oklab, var(--ui-error) 85%, black); }
@media (prefers-reduced-motion: reduce) {
  .talk-orb, .talk-orb--connecting, .talk-orb--thinking { animation: none; transition: none; }
}
</style>
