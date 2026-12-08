<script setup lang="ts">
/**
 * Quick Match: choose a topic, how long and whether only similar levels, then wait; when a partner is
 * found both have a few seconds to accept, and the room for two opens.
 */
interface Status {
  state: 'IDLE' | 'SEARCHING' | 'PROPOSED' | 'MATCHED'
  roomId?: string
  since?: string
  waiting?: number
  matchId?: string
  expiresAt?: string
  now?: string
  topic?: string
  durationMinutes?: number
  partner?: { name: string, level: string }
  accepted?: boolean
  similarLevel?: boolean
}
const props = defineProps<{ resume?: Status | null }>()
const emit = defineEmits<{ close: [roomId: string | null] }>()
const { t } = useI18n()
const toast = useToast()

const settings = reactive({ topic: 'RANDOM' as string, durationMinutes: 10 as number, similarLevel: true })
const status = ref<Status>(props.resume ?? { state: 'IDLE' })
const busy = ref(false)
const now = ref(Date.now())
let skew = 0
let poll: ReturnType<typeof setTimeout> | null = null
let tick: ReturnType<typeof setInterval> | null = null

function apply(s: Status) {
  status.value = s
  if (s.now) skew = new Date(s.now).getTime() - Date.now()
  if (s.state === 'MATCHED' && s.roomId) {
    stopPolling()
    emit('close', s.roomId)
  }
}
function schedule() {
  stopPolling()
  if (status.value.state === 'SEARCHING' || status.value.state === 'PROPOSED') {
    poll = setTimeout(async () => {
      try {
        apply(await $fetch<Status>('/api/speaking/match'))
      } catch {}
      schedule()
    }, status.value.state === 'PROPOSED' ? 1200 : 2000)
  }
}
function stopPolling() {
  if (poll) clearTimeout(poll)
  poll = null
}
onMounted(() => {
  tick = setInterval(() => (now.value = Date.now()), 250)
  schedule()
})
onBeforeUnmount(() => {
  stopPolling()
  if (tick) clearInterval(tick)
})

async function find() {
  busy.value = true
  try {
    apply(await $fetch<Status>('/api/speaking/match', { method: 'POST', body: settings }))
    schedule()
  } catch (e: any) {
    toast.add({ title: t('arena.matchFailed'), description: e?.data?.message, color: 'error' })
  } finally {
    busy.value = false
  }
}
async function accept() {
  if (!status.value.matchId) return
  busy.value = true
  try {
    apply(await $fetch<Status>(`/api/speaking/match/${status.value.matchId}/accept`, { method: 'POST' }))
  } catch (e: any) {
    toast.add({ title: e?.data?.message || t('arena.matchExpired'), color: 'warning' })
    apply(await $fetch<Status>('/api/speaking/match'))
  } finally {
    busy.value = false
    schedule()
  }
}
async function decline() {
  if (status.value.matchId) await $fetch(`/api/speaking/match/${status.value.matchId}/decline`, { method: 'POST' }).catch(() => {})
  status.value = { state: 'IDLE' }
  stopPolling()
}
async function cancel() {
  stopPolling()
  if (status.value.state !== 'IDLE') await $fetch('/api/speaking/match', { method: 'DELETE' }).catch(() => {})
  emit('close', null)
}

const waited = computed(() => status.value.since ? Math.max(0, Math.floor((now.value + skew - new Date(status.value.since).getTime()) / 1000)) : 0)
const left = computed(() => status.value.expiresAt ? Math.max(0, Math.ceil((new Date(status.value.expiresAt).getTime() - now.value - skew) / 1000)) : 0)
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
const topics = computed(() => MATCH_TOPIC_IDS.map(id => ({ value: id, label: t(`arena.mt.${id}`) })))
</script>

<template>
  <UModal
    :title="t('arena.quickMatch')"
    :dismissible="false"
    :ui="{ content: 'max-w-md' }"
    @update:open="(v: boolean) => !v && cancel()"
  >
    <template #body>
      <!-- Settings -->
      <div
        v-if="status.state === 'IDLE'"
        class="flex flex-col gap-5"
      >
        <p class="text-sm text-muted">
          {{ t('arena.quickMatchText') }}
        </p>
        <UFormField :label="t('arena.talkAbout')">
          <div class="grid grid-cols-2 gap-2">
            <button
              v-for="o in topics"
              :key="o.value"
              type="button"
              class="rounded-xl ring px-3 py-2.5 text-sm text-left transition-colors"
              :class="settings.topic === o.value ? 'ring-primary bg-primary/10 font-semibold text-highlighted' : 'ring-default hover:bg-elevated/60'"
              @click="settings.topic = o.value"
            >
              {{ o.label }}
            </button>
          </div>
        </UFormField>
        <UFormField :label="t('arena.howLong')">
          <UFieldGroup class="w-full">
            <UButton
              v-for="n in MATCH_MINUTES"
              :key="n"
              :label="t('arena.min', { n })"
              :color="settings.durationMinutes === n ? 'primary' : 'neutral'"
              :variant="settings.durationMinutes === n ? 'solid' : 'outline'"
              class="flex-1 justify-center"
              @click="settings.durationMinutes = n"
            />
          </UFieldGroup>
        </UFormField>
        <div class="flex items-center justify-between gap-3 rounded-xl ring ring-default px-3 py-2.5">
          <span class="text-sm">
            <span class="block font-medium text-highlighted">{{ t('arena.similarLevel') }}</span>
            <span class="block text-xs text-muted">{{ t('arena.similarLevelText') }}</span>
          </span>
          <USwitch v-model="settings.similarLevel" />
        </div>
        <UButton
          :label="t('arena.findPartner')"
          icon="i-lucide-search"
          size="lg"
          block
          :loading="busy"
          data-testid="arena-find"
          @click="find"
        />
      </div>

      <!-- Searching -->
      <div
        v-else-if="status.state === 'SEARCHING'"
        class="flex flex-col items-center text-center gap-4 py-4"
        data-testid="arena-searching"
      >
        <div class="relative size-24 grid place-items-center">
          <span class="absolute inset-0 rounded-full bg-primary/20 animate-ping" />
          <span class="relative size-20 rounded-full bg-primary/15 grid place-items-center">
            <UIcon
              name="i-lucide-radar"
              class="size-9 text-primary"
            />
          </span>
        </div>
        <div>
          <p class="text-lg font-bold text-highlighted">
            {{ t('arena.searching') }}
          </p>
          <p class="text-sm text-muted tabular-nums">
            {{ mmss(waited) }} · {{ t('arena.waitingNow', { n: status.waiting ?? 1 }, status.waiting ?? 1) }}
          </p>
        </div>
        <p
          v-if="waited >= WIDEN_AFTER_SECONDS && status.similarLevel"
          class="text-xs text-muted max-w-xs"
        >
          {{ t('arena.widening') }}
        </p>
        <UButton
          :label="t('arena.stopSearching')"
          color="neutral"
          variant="outline"
          @click="cancel"
        />
      </div>

      <!-- Partner found -->
      <div
        v-else-if="status.state === 'PROPOSED'"
        class="flex flex-col items-center text-center gap-4 py-2"
        data-testid="arena-proposed"
      >
        <p class="text-sm font-semibold text-success flex items-center gap-1.5">
          <UIcon
            name="i-lucide-party-popper"
            class="size-4"
          />
          {{ t('arena.partnerFound') }}
        </p>
        <SpeakingAvatar
          :name="status.partner?.name ?? ''"
          size="xl"
        />
        <div>
          <p class="text-xl font-bold text-highlighted">
            {{ status.partner?.name }}
          </p>
          <p class="text-sm text-muted">
            {{ status.partner?.level }} · {{ t(`arena.mt.${status.topic}`) }} · {{ t('arena.min', { n: status.durationMinutes ?? 0 }) }}
          </p>
        </div>
        <UProgress
          :model-value="Math.min(100, (left / MATCH_ACCEPT_SECONDS) * 100)"
          size="sm"
          class="w-full"
        />
        <p class="text-xs text-muted tabular-nums">
          {{ status.accepted ? t('arena.waitingPartner', { s: left }) : t('arena.acceptIn', { s: left }) }}
        </p>
        <div class="flex gap-2 w-full">
          <UButton
            :label="t('arena.skip')"
            color="neutral"
            variant="outline"
            class="flex-1 justify-center"
            :disabled="busy"
            @click="decline"
          />
          <UButton
            :label="status.accepted ? t('arena.accepted') : t('arena.accept')"
            icon="i-lucide-check"
            class="flex-1 justify-center"
            :disabled="status.accepted"
            :loading="busy"
            data-testid="arena-accept"
            @click="accept"
          />
        </div>
      </div>
    </template>
  </UModal>
</template>
