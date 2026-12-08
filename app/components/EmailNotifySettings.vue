<script setup lang="ts">
/**
 * Notification emails: the same messages as the Telegram bot (new homework, marks, lessons), sent
 * when Telegram cannot reach the student. Only for accounts with an email (Google sign-in), and
 * only shown when the site has an email service set up.
 */
const { t } = useI18n()
const toast = useToast()
const { me, refresh: refreshMe } = useMe()
const saving = ref(false)

async function setEmailNotify(on: boolean) {
  saving.value = true
  try {
    await $fetch('/api/me/notifications', { method: 'PATCH', body: { email: on } })
    await refreshMe()
  } catch {
    toast.add({ title: t('common.notSaved'), description: t('test.tryAgain'), color: 'error' })
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <UCard
    v-if="me?.emailAvailable"
    data-testid="email-notify"
  >
    <div class="flex items-start gap-4">
      <UIcon
        name="i-lucide-mail"
        class="size-6 shrink-0 mt-0.5 text-primary"
      />
      <div class="flex-1 min-w-0">
        <p class="font-medium">
          {{ t('emailNotify.title') }}
        </p>
        <p class="text-sm text-muted text-pretty">
          {{ me.email ? t('emailNotify.text') : t('emailNotify.noEmail') }}
        </p>
        <p
          v-if="me.email"
          class="text-sm mt-1 truncate"
        >
          {{ me.email }}
        </p>
      </div>
      <USwitch
        :model-value="!!me.email && me.emailNotify"
        :disabled="!me.email"
        :loading="saving"
        :aria-label="t('emailNotify.title')"
        data-testid="email-notify-toggle"
        @update:model-value="setEmailNotify"
      />
    </div>
  </UCard>
</template>
