<script setup lang="ts">
/**
 * Browser native push notifications (FCM Web Push) control card in Settings.
 * Requests browser permission inside a real user click gesture, registers the active service worker
 * token with the server, and lets users send a test notification or turn push off on this device.
 */
const { t } = useI18n()
const toast = useToast()
const fcm = useFcm()

type Status = 'checking' | 'unsupported' | 'insecure' | 'not_configured' | 'denied' | 'off' | 'on'
const status = ref<Status>('checking')
const busy = ref(false)
const testing = ref(false)

onMounted(async () => {
  if (!('Notification' in window) || !('serviceWorker' in navigator)) {
    status.value = 'unsupported'
    return
  }
  if (!window.isSecureContext) {
    status.value = 'insecure'
    return
  }
  const cfg = await fcm.getConfig()
  if (!cfg) {
    status.value = 'not_configured'
    return
  }
  if (Notification.permission === 'denied') {
    status.value = 'denied'
    return
  }
  if (Notification.permission === 'granted') {
    const res = await fcm.syncIfGranted()
    status.value = res.ok ? 'on' : 'off'
    return
  }
  status.value = 'off'
})

async function toggle(on: boolean) {
  busy.value = true
  try {
    if (on) {
      const res = await fcm.enable()
      if (res.ok) {
        status.value = 'on'
        toast.add({ title: t('pushNotify.enabledToast'), color: 'success' })
      } else if (res.reason === 'denied') {
        status.value = Notification.permission === 'denied' ? 'denied' : 'off'
        toast.add({ title: t('pushNotify.blockedTitle'), description: t('pushNotify.blockedText'), color: 'warning' })
      } else if (res.reason === 'not_configured') {
        status.value = 'not_configured'
        toast.add({ title: t('pushNotify.notConfigured'), color: 'warning' })
      } else {
        toast.add({ title: t('pushNotify.failed'), description: res.detail || undefined, color: 'error' })
      }
    } else {
      await fcm.disable()
      status.value = 'off'
      toast.add({ title: t('pushNotify.disabledToast'), color: 'neutral' })
    }
  } finally {
    busy.value = false
  }
}

async function sendTest() {
  testing.value = true
  try {
    const res = await $fetch<{ configured: boolean, problem?: string, tokens: number, sent: number, failed: number }>('/api/me/fcm-test', { method: 'POST' })
    if (!res.configured) {
      toast.add({ title: t('pushNotify.serverNotConfigured'), description: res.problem, color: 'warning', duration: 12000 })
    } else if (res.sent > 0) {
      toast.add({ title: t('pushNotify.testSent'), color: 'success' })
    } else {
      toast.add({ title: t('pushNotify.testFailed'), color: 'error' })
    }
  } catch (e) {
    toast.add({ title: t('pushNotify.testFailed'), description: errorMessage(e), color: 'error' })
  } finally {
    testing.value = false
  }
}
</script>

<template>
  <UCard>
    <div class="flex items-start gap-4">
      <UIcon
        name="i-lucide-bell-ring"
        class="size-6 shrink-0 mt-0.5 text-primary"
      />
      <div class="flex-1 min-w-0">
        <p class="font-medium">
          {{ t('pushNotify.title') }}
        </p>
        <p class="text-sm text-muted text-pretty">
          <template v-if="status === 'denied'">
            {{ t('pushNotify.blockedText') }}
          </template>
          <template v-else-if="status === 'unsupported'">
            {{ t('pushNotify.unsupported') }}
          </template>
          <template v-else-if="status === 'insecure'">
            {{ t('pushNotify.httpsRequired') }}
          </template>
          <template v-else-if="status === 'not_configured'">
            {{ t('pushNotify.notConfigured') }}
          </template>
          <template v-else>
            {{ t('pushNotify.description') }}
          </template>
        </p>
        <div
          v-if="status === 'on'"
          class="mt-2"
        >
          <UButton
            type="button"
            :label="t('pushNotify.sendTest')"
            icon="i-lucide-send"
            size="xs"
            color="neutral"
            variant="outline"
            :loading="testing"
            data-testid="push-send-test"
            @click="sendTest"
          />
        </div>
      </div>
      <USwitch
        :model-value="status === 'on'"
        :disabled="status === 'checking' || status === 'unsupported' || status === 'insecure' || status === 'not_configured' || status === 'denied'"
        :loading="busy || status === 'checking'"
        :aria-label="t('pushNotify.title')"
        data-testid="push-notify-toggle"
        @update:model-value="toggle"
      />
    </div>
  </UCard>
</template>
