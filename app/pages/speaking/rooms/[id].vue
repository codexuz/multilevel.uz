<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'

/**
 * A Live Speaking room: the voices (browser to browser, composables/useRoomVoice.ts), the topic card
 * and its questions, whose turn it is, raised hands, and the host's controls. After it ends: how long
 * the student spoke, the XP, and a short note for each partner.
 */
interface Member { id: string, name: string, initials: string, level: string, role: string, inRoom: boolean, present: boolean, activeSeconds: number }
interface RoomTalk { order?: string[], speaker?: string | null, turnEndsAt?: string | null, hands?: string[], question?: number, muted?: string[] }
interface Room {
  id: string
  kind: string
  title: string
  category: string
  level: string
  format: string
  maxMembers: number
  durationMinutes: number
  turnSeconds: number
  isPrivate: boolean
  inviteCode: string | null
  status: string
  locked: boolean
  startedAt: string | null
  endsAt: string | null
  endedAt: string | null
  hostId: string | null
  topic: { title: string, prompt: string, followUps: string[], words: string[], imageUrl: string | null } | null
  talk: RoomTalk
  members: Member[]
  now: string
}
interface Summary {
  room: Room
  mySeconds: number
  xp: number
  given: { targetId: string, rating: number, strength: string | null, tip: string | null }[]
  received: { rating: number, strength: string | null, tip: string | null }[]
}

const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const toast = useToast()
const arena = useArena()
const { me } = useMe()
const id = String(route.params.id)
const code = typeof route.query.code === 'string' ? route.query.code : undefined

const { data, error, refresh } = await useFetch<{ room: Room, summary: Summary | null }>(`/api/speaking/rooms/${id}`, { query: { code } })
const room = ref<Room | null>(data.value?.room ?? null)
const summary = ref<Summary | null>(data.value?.summary ?? null)
watch(data, (d) => {
  room.value = d?.room ?? null
  summary.value = d?.summary ?? null
})
useSeoMeta({ title: () => room.value?.title ?? t('arena.title') })

const myId = computed(() => me.value?.id ?? '')
const mine = computed(() => room.value?.members.find(m => m.id === myId.value))
const live = computed(() => !!room.value && ['OPEN', 'ACTIVE'].includes(room.value.status))
const inside = computed(() => live.value && !!mine.value?.inRoom)
const isHost = computed(() => room.value?.hostId === myId.value)
const leads = computed(() => isHost.value || room.value?.kind === 'MATCH')
const here = computed(() => (room.value?.members ?? []).filter(m => m.inRoom))
const others = computed(() => (room.value?.members ?? []).filter(m => m.id !== myId.value))
const talk = computed<RoomTalk>(() => room.value?.talk ?? {})

// ---------- Clock ----------
const now = ref(Date.now())
let skew = 0
watch(() => room.value?.now, n => n && (skew = new Date(n).getTime() - Date.now()), { immediate: true })
let clock: ReturnType<typeof setInterval> | null = null
const secondsTo = (iso?: string | null) => (iso ? Math.max(0, Math.ceil((new Date(iso).getTime() - now.value - skew) / 1000)) : 0)
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
const timeLeft = computed(() => secondsTo(room.value?.endsAt))
const turnLeft = computed(() => secondsTo(talk.value.turnEndsAt))

// ---------- Voice and the room's live connection ----------
const voice = useRoomVoice(id, me.value?.id ?? '')
const { micOn, micError, needsTap } = voice
const connected = ref(false)
let source: EventSource | null = null

async function connect() {
  if (connected.value || !myId.value) return
  connected.value = true
  await voice.start()
  source = new EventSource(`/api/speaking/rooms/${id}/stream`)
  source.onmessage = async (e) => {
    const m = JSON.parse(e.data)
    if (m.type === 'room' && m.room) {
      room.value = { ...m.room, inviteCode: room.value?.inviteCode ?? m.room.inviteCode }
      voice.sync(m.room.members.filter((x: Member) => x.present).map((x: Member) => x.id))
    } else if (m.type === 'signal') {
      voice.onSignal(m.from, m.data)
    } else if (m.type === 'ended') {
      disconnect()
      await refresh()
    } else if (m.type === 'removed' || m.type === 'banned') {
      disconnect()
      toast.add({ title: m.type === 'removed' ? t('arena.removedYou') : t('arena.bannedTitle'), color: 'warning', icon: 'i-lucide-door-closed' })
      router.push('/speaking')
    }
  }
}
function disconnect() {
  source?.close()
  source = null
  voice.stop()
  connected.value = false
}

onMounted(() => {
  origin.value = location.origin
  clock = setInterval(() => (now.value = Date.now()), 500)
  if (inside.value) connect()
})
onBeforeUnmount(() => {
  disconnect()
  if (clock) clearInterval(clock)
})

// In turns, the mic follows the turn: on when it is yours, off when it passes (they can still turn it on).
watch(() => talk.value.speaker, (speaker, was) => {
  if (!connected.value || room.value?.format !== 'TURNS') return
  if (speaker === myId.value) toggleMic(true)
  else if (was === myId.value) toggleMic(false)
})

const joining = ref(false)
async function join() {
  if (!(await arena.ensureGuidelines())) return
  joining.value = true
  try {
    await $fetch(`/api/speaking/rooms/${id}/join`, { method: 'POST', body: { code } })
    await refresh()
    await connect()
  } catch (e: any) {
    if (await arena.handle(e, t('arena.joinFailed'))) return join()
  } finally {
    joining.value = false
  }
}

async function leave() {
  disconnect()
  await $fetch(`/api/speaking/rooms/${id}/leave`, { method: 'POST' }).catch(() => {})
  router.push('/speaking')
}

async function act(body: Record<string, unknown>) {
  try {
    await $fetch(`/api/speaking/rooms/${id}/action`, { method: 'POST', body })
  } catch (e: any) {
    toast.add({ title: e?.data?.message || t('arena.actionFailed'), color: 'error' })
  }
}
function toggleMic(on = !micOn.value) {
  voice.setMic(on)
  act({ action: 'mute', muted: !micOn.value })
}

// ---------- What the page shows ----------
const questions = computed(() => [room.value?.topic?.prompt ?? '', ...(room.value?.topic?.followUps ?? [])].filter(Boolean))
const qIndex = computed(() => Math.min(talk.value.question ?? 0, Math.max(0, questions.value.length - 1)))
const handUp = computed(() => (talk.value.hands ?? []).includes(myId.value))
const myTurn = computed(() => talk.value.speaker === myId.value)
const speakerName = computed(() => room.value?.members.find(m => m.id === talk.value.speaker)?.name)
const hands = computed(() => (talk.value.hands ?? []).map(h => room.value?.members.find(m => m.id === h)).filter(Boolean) as Member[])
const levelOf = (uid: string) => voice.levels[uid] ?? 0
const isMuted = (uid: string) => (uid === myId.value ? !micOn.value : (talk.value.muted ?? []).includes(uid))
const peerState = (uid: string) => voice.states[uid]
const origin = ref('')
const inviteLink = computed(() => (origin.value && room.value ? `${origin.value}/speaking/rooms/${id}${room.value.isPrivate && room.value.inviteCode ? `?code=${room.value.inviteCode}` : ''}` : ''))
async function copyInvite() {
  await navigator.clipboard.writeText(inviteLink.value).catch(() => {})
  toast.add({ title: t('arena.linkCopied'), icon: 'i-lucide-link' })
}

function memberMenu(m: Member): DropdownMenuItem[][] {
  const host: DropdownMenuItem[] = isHost.value && room.value?.kind === 'ROOM'
    ? [
        ...((talk.value.hands ?? []).includes(m.id) ? [{ label: t('arena.lowerHand'), icon: 'i-lucide-hand', onSelect: () => act({ action: 'lower', userId: m.id }) }] : []),
        { label: t('arena.remove'), icon: 'i-lucide-user-minus', color: 'error' as const, onSelect: () => act({ action: 'remove', userId: m.id }) }
      ]
    : []
  return [host, [
    { label: t('arena.report'), icon: 'i-lucide-flag', onSelect: () => arena.report(m, { roomId: id }) },
    { label: t('arena.block'), icon: 'i-lucide-user-x', onSelect: () => arena.block(m) }
  ]].filter(g => g.length)
}
const hostMenu = computed<DropdownMenuItem[][]>(() => [
  room.value?.kind === 'ROOM' ? [{ label: room.value?.locked ? t('arena.unlock') : t('arena.lock'), icon: room.value?.locked ? 'i-lucide-lock-open' : 'i-lucide-lock', onSelect: () => act({ action: 'lock', locked: !room.value?.locked }) }] : [],
  room.value?.format === 'TURNS' ? [{ label: t('arena.skipTurn'), icon: 'i-lucide-skip-forward', onSelect: () => act({ action: 'skip' }) }] : [],
  [{ label: t('arena.endRoom'), icon: 'i-lucide-circle-stop', color: 'error' as const, onSelect: () => act({ action: 'end' }) }]
].filter(g => g.length))

// ---------- After the room ----------
const notes = reactive<Record<string, { rating: number, strength: string, tip: string, sent: boolean, sending: boolean }>>({})
watch(summary, (s) => {
  for (const m of others.value) {
    const g = s?.given.find(x => x.targetId === m.id)
    notes[m.id] ??= { rating: g?.rating ?? 0, strength: g?.strength ?? '', tip: g?.tip ?? '', sent: !!g, sending: false }
  }
}, { immediate: true })
const partners = computed(() => others.value.filter(m => m.activeSeconds > 0 || summary.value?.given.some(g => g.targetId === m.id)))
async function sendNote(m: Member) {
  const n = notes[m.id]!
  if (!n.rating) return toast.add({ title: t('arena.chooseStars'), color: 'warning' })
  n.sending = true
  try {
    const res = await $fetch<{ xp: number }>(`/api/speaking/rooms/${id}/feedback`, { method: 'POST', body: { targetId: m.id, rating: n.rating, strength: n.strength || undefined, tip: n.tip || undefined } })
    n.sent = true
    toast.add({ title: t('arena.noteSent'), description: res.xp ? `+${res.xp} XP` : undefined, color: 'success', icon: 'i-lucide-heart' })
  } catch (e: any) {
    toast.add({ title: e?.data?.message || t('arena.actionFailed'), color: 'error' })
  } finally {
    n.sending = false
  }
}
</script>

<template>
  <AppPage
    :title="room?.title ?? t('arena.title')"
    icon="i-lucide-audio-lines"
    back="/speaking"
    wide
  >
    <!-- Not found / private -->
    <div
      v-if="!room"
      class="max-w-md mx-auto w-full text-center py-16 flex flex-col items-center gap-3"
    >
      <UIcon
        name="i-lucide-door-closed"
        class="size-10 text-dimmed"
      />
      <p class="text-lg font-semibold text-highlighted">
        {{ error?.data?.message || t('arena.roomGone') }}
      </p>
      <UButton
        to="/speaking"
        :label="t('arena.backToLobby')"
        icon="i-lucide-arrow-left"
      />
    </div>

    <!-- Ended: summary -->
    <div
      v-else-if="!live"
      class="w-full max-w-4xl mx-auto flex flex-col gap-5"
      data-testid="arena-summary"
    >
      <div class="rounded-2xl p-6 sm:p-8 bg-gradient-to-br from-success-500 to-success-700 text-white flex flex-col sm:flex-row sm:items-center gap-5">
        <span class="size-16 rounded-2xl bg-white/15 grid place-items-center shrink-0">
          <UIcon
            name="i-lucide-party-popper"
            class="size-8"
          />
        </span>
        <div class="flex-1">
          <p class="text-2xl font-bold">
            {{ t('arena.wellDone') }}
          </p>
          <p class="text-white/85">
            {{ room.title }} · {{ t(`arena.cat.${room.category}`) }}
          </p>
        </div>
        <div class="flex gap-6">
          <div>
            <p class="text-xs text-white/70">
              {{ t('arena.youSpoke') }}
            </p>
            <p class="text-2xl font-bold tabular-nums">
              {{ mmss(summary?.mySeconds ?? 0) }}
            </p>
          </div>
          <div>
            <p class="text-xs text-white/70">
              XP
            </p>
            <p class="text-2xl font-bold tabular-nums">
              +{{ summary?.xp ?? 0 }}
            </p>
          </div>
        </div>
      </div>

      <UCard
        v-if="partners.length"
        :ui="{ body: 'p-4 sm:p-5 flex flex-col gap-4' }"
      >
        <div>
          <h2 class="font-semibold text-highlighted">
            {{ t('arena.helpPartners') }}
          </h2>
          <p class="text-sm text-muted">
            {{ t('arena.helpPartnersText') }}
          </p>
        </div>
        <div
          v-for="m in partners"
          :key="m.id"
          class="rounded-xl ring ring-default p-4 flex flex-col gap-3"
          :data-testid="`arena-note-${m.id}`"
        >
          <div class="flex items-center gap-3">
            <SpeakingAvatar
              :name="m.name"
              :initials="m.initials"
            />
            <div class="flex-1 min-w-0">
              <p class="font-semibold text-highlighted">
                {{ m.name }}
              </p>
              <p class="text-xs text-muted">
                {{ m.level }}
              </p>
            </div>
            <div class="flex">
              <UButton
                v-for="s in 5"
                :key="s"
                :icon="s <= (notes[m.id]?.rating ?? 0) ? 'i-lucide-star' : 'i-lucide-star'"
                :color="s <= (notes[m.id]?.rating ?? 0) ? 'warning' : 'neutral'"
                :variant="s <= (notes[m.id]?.rating ?? 0) ? 'soft' : 'ghost'"
                size="sm"
                :aria-label="`${s}`"
                :data-testid="`arena-star-${s}`"
                @click="notes[m.id]!.rating = s"
              />
            </div>
            <UDropdownMenu :items="memberMenu(m).slice(-1)">
              <UButton
                icon="i-lucide-ellipsis"
                color="neutral"
                variant="ghost"
                size="sm"
                :aria-label="t('arena.more')"
              />
            </UDropdownMenu>
          </div>
          <div class="grid sm:grid-cols-2 gap-3">
            <UInput
              v-model="notes[m.id]!.strength"
              :placeholder="t('arena.strengthPh')"
              :maxlength="FEEDBACK_MAX"
              icon="i-lucide-thumbs-up"
            />
            <UInput
              v-model="notes[m.id]!.tip"
              :placeholder="t('arena.tipPh')"
              :maxlength="FEEDBACK_MAX"
              icon="i-lucide-lightbulb"
            />
          </div>
          <div class="flex justify-end">
            <UButton
              :label="notes[m.id]?.sent ? t('arena.updateNote') : t('arena.sendNote')"
              :icon="notes[m.id]?.sent ? 'i-lucide-check' : 'i-lucide-send'"
              :variant="notes[m.id]?.sent ? 'soft' : 'solid'"
              :loading="notes[m.id]?.sending"
              size="sm"
              data-testid="arena-send-note"
              @click="sendNote(m)"
            />
          </div>
        </div>
      </UCard>

      <UCard :ui="{ body: 'p-4 sm:p-5 flex flex-col gap-3' }">
        <div class="flex items-center justify-between gap-2">
          <h2 class="font-semibold text-highlighted">
            {{ t('arena.whatTheySaid') }}
          </h2>
          <UButton
            icon="i-lucide-refresh-cw"
            color="neutral"
            variant="ghost"
            size="xs"
            :aria-label="t('arena.refresh')"
            @click="refresh()"
          />
        </div>
        <p
          v-if="!summary?.received.length"
          class="text-sm text-muted"
        >
          {{ t('arena.noNotesYet') }}
        </p>
        <div
          v-for="(r, i) in summary?.received"
          :key="i"
          class="rounded-xl bg-elevated/50 p-3 flex flex-col gap-1"
        >
          <p class="text-warning text-sm">
            {{ '★'.repeat(r.rating) }}<span class="text-dimmed">{{ '★'.repeat(5 - r.rating) }}</span>
          </p>
          <p
            v-if="r.strength"
            class="text-sm"
          >
            👍 {{ r.strength }}
          </p>
          <p
            v-if="r.tip"
            class="text-sm text-muted"
          >
            💡 {{ r.tip }}
          </p>
        </div>
      </UCard>

      <div class="flex flex-wrap gap-2 justify-center">
        <UButton
          to="/speaking"
          :label="t('arena.backToLobby')"
          icon="i-lucide-arrow-left"
          color="neutral"
          variant="outline"
          size="lg"
        />
      </div>
    </div>

    <!-- Not in it yet: a look, and Join -->
    <div
      v-else-if="!inside"
      class="w-full max-w-xl mx-auto flex flex-col gap-5 py-6"
    >
      <UCard :ui="{ body: 'p-6 flex flex-col gap-4 items-center text-center' }">
        <span class="size-14 rounded-2xl bg-primary/10 text-primary grid place-items-center">
          <UIcon
            :name="categoryIcon(room.category)"
            class="size-7"
          />
        </span>
        <div>
          <p class="text-2xl font-bold text-highlighted">
            {{ room.title }}
          </p>
          <p class="text-muted">
            {{ t(`arena.cat.${room.category}`) }} · {{ room.level }} · {{ t('arena.min', { n: room.durationMinutes }, room.durationMinutes) }} · {{ room.format === 'TURNS' ? t('arena.formatTURNS') : t('arena.formatFREE') }}
          </p>
        </div>
        <p
          v-if="room.topic"
          class="text-lg font-medium text-default"
        >
          “{{ room.topic.prompt }}”
        </p>
        <div class="flex -space-x-2">
          <SpeakingAvatar
            v-for="m in here"
            :key="m.id"
            :name="m.name"
            :initials="m.initials"
            size="sm"
            class="ring-2 ring-(--ui-bg)"
          />
        </div>
        <p class="text-sm text-muted">
          {{ t('arena.inside', { n: here.length, max: room.maxMembers }, here.length) }}
        </p>
        <UButton
          :label="t('arena.joinRoom')"
          icon="i-lucide-headphones"
          size="xl"
          :loading="joining"
          :disabled="room.locked || here.length >= room.maxMembers"
          data-testid="arena-join"
          @click="join"
        />
        <p class="text-xs text-dimmed">
          {{ t('arena.micNote') }}
        </p>
      </UCard>
    </div>

    <!-- In the room -->
    <div
      v-else
      class="w-full max-w-7xl flex flex-col gap-5 pb-28"
      data-testid="arena-room"
    >
      <div class="flex flex-wrap items-center gap-3">
        <UBadge
          :label="t(`arena.cat.${room.category}`)"
          :icon="categoryIcon(room.category)"
          color="primary"
          variant="subtle"
        />
        <UBadge
          :label="room.level"
          color="neutral"
          variant="outline"
        />
        <UBadge
          v-if="room.kind === 'MATCH'"
          :label="t('arena.quickMatch')"
          icon="i-lucide-zap"
          color="warning"
          variant="subtle"
        />
        <UBadge
          v-if="room.locked"
          :label="t('arena.locked')"
          icon="i-lucide-lock"
          color="neutral"
          variant="subtle"
        />
        <div class="ms-auto flex items-center gap-2">
          <span
            v-if="room.status === 'ACTIVE'"
            class="flex items-center gap-2 rounded-full px-3 py-1 text-sm font-semibold tabular-nums"
            :class="timeLeft < 60 ? 'bg-error/10 text-error' : 'bg-elevated text-highlighted'"
            data-testid="arena-time-left"
          >
            <UIcon
              name="i-lucide-timer"
              class="size-4"
            />
            {{ mmss(timeLeft) }}
          </span>
          <span
            v-else
            class="flex items-center gap-2 rounded-full bg-success/10 text-success px-3 py-1 text-sm font-semibold"
          >
            <UIcon
              name="i-lucide-hourglass"
              class="size-4"
            />
            {{ t('arena.waitingForOthers') }}
          </span>
        </div>
      </div>

      <UAlert
        v-if="micError"
        color="warning"
        variant="subtle"
        icon="i-lucide-mic-off"
        :title="t('arena.noMic')"
        :description="t('arena.noMicText')"
      />
      <UAlert
        v-if="needsTap"
        color="info"
        variant="subtle"
        icon="i-lucide-volume-2"
        :title="t('arena.tapForSound')"
        :actions="[{ label: t('arena.enableSound'), onClick: () => voice.unlock() }]"
      />

      <div class="grid lg:grid-cols-3 gap-5 items-start">
        <div class="lg:col-span-2 flex flex-col gap-5">
          <!-- Topic card -->
          <div
            class="rounded-2xl p-5 sm:p-7 bg-gradient-to-br from-primary-500 to-primary-700 text-white flex flex-col gap-4"
            data-testid="arena-topic"
          >
            <div class="flex items-center justify-between gap-3">
              <p class="text-sm font-semibold text-white/80 flex items-center gap-1.5">
                <UIcon
                  name="i-lucide-message-circle-question"
                  class="size-4"
                />
                {{ room.topic?.title }} · {{ t('arena.questionOf', { n: qIndex + 1, total: questions.length }) }}
              </p>
              <div
                v-if="leads && questions.length > 1"
                class="flex gap-1"
              >
                <UButton
                  icon="i-lucide-chevron-left"
                  color="neutral"
                  variant="soft"
                  size="sm"
                  class="bg-white/15 text-white hover:bg-white/25"
                  :aria-label="t('arena.prevQuestion')"
                  @click="act({ action: 'question', delta: -1 })"
                />
                <UButton
                  :label="t('arena.nextQuestion')"
                  trailing-icon="i-lucide-chevron-right"
                  color="neutral"
                  variant="soft"
                  size="sm"
                  class="bg-white/15 text-white hover:bg-white/25"
                  data-testid="arena-next-question"
                  @click="act({ action: 'question', delta: 1 })"
                />
              </div>
            </div>
            <p class="text-2xl sm:text-3xl font-bold leading-snug">
              {{ questions[qIndex] }}
            </p>
            <div
              v-if="room.topic?.words.length"
              class="flex flex-wrap gap-2"
            >
              <span
                v-for="w in room.topic.words"
                :key="w"
                class="rounded-full bg-white/15 px-3 py-1 text-sm font-medium"
              >{{ w }}</span>
            </div>
          </div>

          <!-- People -->
          <div class="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div
              v-for="m in here"
              :key="m.id"
              class="relative rounded-2xl ring p-4 flex flex-col items-center gap-2 text-center transition-colors"
              :class="talk.speaker === m.id ? 'ring-success bg-success/5' : 'ring-default bg-default'"
              :data-testid="`arena-member-${m.id}`"
              :data-peer="m.id === myId ? 'me' : peerState(m.id)"
            >
              <UDropdownMenu
                v-if="m.id !== myId"
                :items="memberMenu(m)"
                class="absolute top-2 end-2"
              >
                <UButton
                  icon="i-lucide-ellipsis"
                  color="neutral"
                  variant="ghost"
                  size="xs"
                  :aria-label="t('arena.more')"
                />
              </UDropdownMenu>
              <div class="relative">
                <SpeakingAvatar
                  :name="m.name"
                  :initials="m.initials"
                  :level="isMuted(m.id) ? 0 : levelOf(m.id)"
                  size="lg"
                  :dim="!m.present"
                />
                <span
                  v-if="(talk.hands ?? []).includes(m.id)"
                  class="absolute -top-1 -end-1 size-6 rounded-full bg-warning text-white grid place-items-center text-xs"
                >✋</span>
                <span
                  v-if="isMuted(m.id)"
                  data-testid="arena-muted"
                  class="absolute -bottom-1 -end-1 size-6 rounded-full bg-error text-white grid place-items-center"
                >
                  <UIcon
                    name="i-lucide-mic-off"
                    class="size-3.5"
                  />
                </span>
              </div>
              <p class="font-semibold text-highlighted text-sm flex items-center gap-1">
                <UIcon
                  v-if="m.role === 'HOST'"
                  name="i-lucide-crown"
                  class="size-3.5 text-warning"
                />
                {{ m.name }}<span
                  v-if="m.id === myId"
                  class="text-primary"
                >&nbsp;({{ t('arena.you') }})</span>
              </p>
              <p class="text-xs text-muted">
                {{ m.level }}
                <template v-if="!m.present">
                  · {{ t('arena.reconnecting') }}
                </template>
                <template v-else-if="m.id !== myId && peerState(m.id) === 'connecting'">
                  · {{ t('arena.connecting') }}
                </template>
                <template v-else-if="m.id !== myId && peerState(m.id) === 'failed'">
                  · {{ t('arena.noAudio') }}
                </template>
              </p>
              <UBadge
                v-if="talk.speaker === m.id"
                :label="t('arena.speakingNow')"
                color="success"
                variant="solid"
                size="sm"
              />
            </div>
            <div
              v-for="i in Math.max(0, room.maxMembers - here.length)"
              :key="`empty-${i}`"
              class="rounded-2xl border-2 border-dashed border-default p-4 flex flex-col items-center justify-center gap-2 text-dimmed min-h-36"
            >
              <UIcon
                name="i-lucide-user-plus"
                class="size-6"
              />
              <span class="text-xs">{{ t('arena.freeSeat') }}</span>
            </div>
          </div>
        </div>

        <div class="flex flex-col gap-5">
          <!-- Turn -->
          <UCard
            v-if="room.format === 'TURNS' && room.status === 'ACTIVE'"
            :ui="{ body: 'p-4 sm:p-5 flex flex-col gap-3' }"
          >
            <p class="text-sm text-muted">
              {{ t('arena.nowSpeaking') }}
            </p>
            <p class="text-xl font-bold text-highlighted">
              {{ myTurn ? t('arena.yourTurn') : speakerName }}
            </p>
            <UProgress
              :model-value="Math.min(100, (turnLeft / room.turnSeconds) * 100)"
              :color="turnLeft < 15 ? 'error' : 'success'"
              size="sm"
            />
            <p class="text-sm tabular-nums text-muted">
              {{ mmss(turnLeft) }}
            </p>
            <UButton
              v-if="myTurn"
              :label="t('arena.passTurn')"
              icon="i-lucide-forward"
              variant="soft"
              @click="act({ action: 'pass' })"
            />
          </UCard>

          <UCard
            v-if="hands.length"
            :ui="{ body: 'p-4 sm:p-5 flex flex-col gap-2' }"
          >
            <p class="font-semibold text-highlighted">
              {{ room.format === 'TURNS' ? t('arena.nextUp') : t('arena.handsUp') }}
            </p>
            <div
              v-for="m in hands"
              :key="m.id"
              class="flex items-center gap-2 text-sm"
            >
              ✋ <span class="flex-1">{{ m.name }}</span>
              <UButton
                v-if="isHost || m.id === myId"
                icon="i-lucide-x"
                color="neutral"
                variant="ghost"
                size="xs"
                :aria-label="t('arena.lowerHand')"
                @click="m.id === myId ? act({ action: 'hand' }) : act({ action: 'lower', userId: m.id })"
              />
            </div>
          </UCard>

          <UCard :ui="{ body: 'p-4 sm:p-5 flex flex-col gap-3' }">
            <p class="font-semibold text-highlighted flex items-center gap-2">
              <UIcon
                name="i-lucide-link"
                class="size-4 text-primary"
              />
              {{ room.isPrivate ? t('arena.inviteFriends') : t('arena.shareRoom') }}
            </p>
            <UFieldGroup>
              <UInput
                :model-value="inviteLink"
                readonly
                class="flex-1"
              />
              <UButton
                icon="i-lucide-copy"
                color="neutral"
                variant="outline"
                :aria-label="t('arena.copy')"
                @click="copyInvite"
              />
            </UFieldGroup>
          </UCard>

          <UCard :ui="{ body: 'p-4 sm:p-5 flex flex-col gap-2' }">
            <p class="font-semibold text-highlighted flex items-center gap-2">
              <UIcon
                name="i-lucide-lightbulb"
                class="size-4 text-warning"
              />
              {{ t('arena.tipsTitle') }}
            </p>
            <ul class="text-sm text-muted list-disc ps-5 flex flex-col gap-1">
              <li>{{ t('arena.tip1') }}</li>
              <li>{{ t('arena.tip2') }}</li>
              <li>{{ t('arena.tip3') }}</li>
            </ul>
          </UCard>
        </div>
      </div>

      <!-- Controls -->
      <div class="fixed bottom-20 lg:bottom-6 inset-x-0 z-30 flex justify-center pointer-events-none px-4">
        <div class="pointer-events-auto flex items-center gap-2 rounded-2xl bg-default/95 backdrop-blur ring ring-default shadow-xl px-3 py-2.5">
          <UButton
            :icon="micOn ? 'i-lucide-mic' : 'i-lucide-mic-off'"
            :color="micOn ? 'primary' : 'error'"
            :variant="micOn ? 'soft' : 'solid'"
            size="xl"
            :label="micOn ? t('arena.mute') : t('arena.unmute')"
            :disabled="!!micError"
            data-testid="arena-mic"
            @click="toggleMic()"
          />
          <UButton
            v-if="!(room.format === 'TURNS' && myTurn)"
            icon="i-lucide-hand"
            :color="handUp ? 'warning' : 'neutral'"
            :variant="handUp ? 'solid' : 'soft'"
            size="xl"
            :label="handUp ? t('arena.lowerMyHand') : room.format === 'TURNS' ? t('arena.askToSpeak') : t('arena.raiseHand')"
            data-testid="arena-hand"
            @click="act({ action: 'hand' })"
          />
          <UDropdownMenu
            v-if="leads"
            :items="hostMenu"
          >
            <UButton
              icon="i-lucide-settings-2"
              color="neutral"
              variant="soft"
              size="xl"
              :aria-label="t('arena.hostControls')"
              data-testid="arena-host-menu"
            />
          </UDropdownMenu>
          <UButton
            icon="i-lucide-phone-off"
            color="error"
            size="xl"
            :label="t('arena.leave')"
            data-testid="arena-leave"
            @click="leave"
          />
        </div>
      </div>
    </div>
  </AppPage>
</template>
