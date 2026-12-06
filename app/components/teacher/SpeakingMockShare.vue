<script setup lang="ts">
/**
 * Sharing a Speaking mock exam's result with the candidate: a link that opens without sign-in, sent
 * by Telegram (or the phone's own share sheet) or copied. The teacher chooses whether it shows the
 * AI's detailed feedback, and can stop sharing (the link then no longer opens).
 */
const props = defineProps<{
  mockId: string
  candidateName: string
  /** The link's key when it is shared already. */
  token: string | null
  shareAi: boolean
  /** Whether the AI has marked it (so there is detailed feedback to include). */
  aiDone: boolean
  score: number | null
}>()
const emit = defineEmits<{ changed: [] }>()
const open = defineModel<boolean>('open', { default: false })
const { t } = useI18n()
const toast = useToast()

const includeAi = ref(props.shareAi)
watch(() => props.shareAi, v => (includeAi.value = v))
const busy = ref(false)

const url = computed(() => (props.token && import.meta.client ? `${window.location.origin}/speaking-result/${props.token}` : ''))
const message = computed(() => props.score != null
  ? t('speakingMock.shareMessageScore', { name: props.candidateName, score: props.score, level: cefrOf(props.score) ?? '' })
  : t('speakingMock.shareMessage', { name: props.candidateName }))
const telegram = computed(() => `https://t.me/share/url?url=${encodeURIComponent(url.value)}&text=${encodeURIComponent(message.value)}`)
const canNativeShare = ref(false)
onMounted(() => (canNativeShare.value = typeof navigator !== 'undefined' && 'share' in navigator))

async function share(ai = includeAi.value) {
  busy.value = true
  try {
    await $fetch(`/api/teacher/speaking-mocks/${props.mockId}/share`, { method: 'POST', body: { ai } })
    emit('changed')
  } catch (e) {
    toast.add({ title: t('common.notSaved'), description: errorMessage(e), color: 'error' })
  } finally {
    busy.value = false
  }
}
// Changing what the link shows applies at once to a link already sent.
watch(includeAi, (v) => {
  if (props.token && v !== props.shareAi) share(v)
})

async function stop() {
  busy.value = true
  try {
    await $fetch(`/api/teacher/speaking-mocks/${props.mockId}/share`, { method: 'DELETE' })
    emit('changed')
    toast.add({ title: t('speakingMock.shareStopped'), color: 'success' })
  } catch (e) {
    toast.add({ title: t('common.notSaved'), description: errorMessage(e), color: 'error' })
  } finally {
    busy.value = false
  }
}

async function copy() {
  try {
    await navigator.clipboard.writeText(url.value)
    toast.add({ title: t('speakingMock.linkCopied'), color: 'success' })
  } catch {
    toast.add({ title: t('speakingMock.copyFailed'), color: 'warning' })
  }
}
async function nativeShare() {
  try {
    await navigator.share({ title: t('speakingMock.resultTitle', { name: props.candidateName }), text: message.value, url: url.value })
  } catch { /* closed */ }
}
</script>

<template>
  <UModal
    v-model:open="open"
    :title="t('speakingMock.shareTitle')"
    :description="t('speakingMock.shareText', { name: candidateName })"
  >
    <template #body>
      <div class="flex flex-col gap-4">
        <USwitch
          v-if="aiDone"
          v-model="includeAi"
          :label="t('speakingMock.shareIncludeAi')"
          :description="t('speakingMock.shareIncludeAiHelp')"
          :disabled="busy"
          data-testid="share-ai"
        />

        <template v-if="token">
          <UFormField :label="t('speakingMock.shareLink')">
            <div class="flex gap-2">
              <UInput
                :model-value="url"
                readonly
                class="flex-1 min-w-0"
                :ui="{ base: 'font-mono text-xs' }"
                data-testid="share-url"
                @focus="($event.target as HTMLInputElement).select()"
              />
              <UButton
                icon="i-lucide-copy"
                color="neutral"
                variant="outline"
                :aria-label="t('speakingMock.copyLink')"
                data-testid="share-copy"
                @click="copy"
              />
            </div>
          </UFormField>
          <div class="grid sm:grid-cols-2 gap-2">
            <UButton
              :to="telegram"
              target="_blank"
              rel="noopener"
              :label="t('speakingMock.sendTelegram')"
              icon="i-simple-icons-telegram"
              class="justify-center bg-[#229ED9] hover:bg-[#1c8dc2] text-white"
              data-testid="share-telegram"
            />
            <UButton
              v-if="canNativeShare"
              :label="t('speakingMock.shareOther')"
              icon="i-lucide-share-2"
              color="neutral"
              variant="outline"
              class="justify-center"
              @click="nativeShare"
            />
            <UButton
              v-else
              :to="url"
              target="_blank"
              :label="t('speakingMock.openLink')"
              icon="i-lucide-external-link"
              color="neutral"
              variant="outline"
              class="justify-center"
            />
          </div>
          <p
            v-if="score == null"
            class="flex items-start gap-2 text-xs text-muted"
          >
            <UIcon
              name="i-lucide-info"
              class="size-4 shrink-0 text-warning"
            />{{ t('speakingMock.shareNotMarked') }}
          </p>
        </template>
        <p
          v-else
          class="text-sm text-muted"
        >
          {{ t('speakingMock.shareHow') }}
        </p>
      </div>
    </template>
    <template #footer>
      <div class="flex w-full items-center justify-between gap-2">
        <UButton
          v-if="token"
          :label="t('speakingMock.stopSharing')"
          icon="i-lucide-link-2-off"
          color="error"
          variant="ghost"
          :loading="busy"
          data-testid="share-stop"
          @click="stop"
        />
        <span v-else />
        <UButton
          v-if="!token"
          :label="t('speakingMock.createLink')"
          icon="i-lucide-link"
          :loading="busy"
          data-testid="share-create"
          @click="share()"
        />
        <UButton
          v-else
          :label="t('common.done')"
          color="neutral"
          variant="outline"
          @click="open = false"
        />
      </div>
    </template>
  </UModal>
</template>
