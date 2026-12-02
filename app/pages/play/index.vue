<script setup lang="ts">
definePageMeta({ layout: 'game' })

const { t } = useI18n()
const { me } = useMe()
useSeoMeta({
  title: () => t('vocabLive.joinPageTitle'),
  robots: 'noindex'
})

const pinInput = ref('')
const checking = ref(false)
const err = ref('')

const cleanPin = computed(() => pinInput.value.replace(/\D/g, '').slice(0, 6))

async function enterPin() {
  err.value = ''
  if (cleanPin.value.length !== 6) {
    err.value = t('vocabLive.enterSixDigits')
    return
  }
  checking.value = true
  try {
    await $fetch(`/api/vocab/live/${cleanPin.value}`)
    await navigateTo(`/play/${cleanPin.value}`)
  } catch (e) {
    err.value = errorMessage(e) || t('vocabLive.roomNotFound')
  } finally {
    checking.value = false
  }
}
</script>

<template>
  <div class="min-h-dvh flex flex-col items-center justify-center p-4 bg-default">
    <div class="w-full max-w-md flex flex-col gap-6">
      <div class="text-center flex flex-col items-center gap-3">
        <span class="grid place-items-center size-16 rounded-2xl bg-primary/10 text-primary shadow-sm">
          <UIcon
            name="i-lucide-gamepad-2"
            class="size-9"
          />
        </span>
        <h1 class="text-3xl font-black text-highlighted tracking-tight">
          {{ t('vocabLive.joinPageTitle') }}
        </h1>
        <p class="text-sm text-muted max-w-xs">
          {{ t('vocabLive.joinPageSub') }}
        </p>
      </div>

      <UCard class="shadow-sm">
        <form
          class="flex flex-col gap-4"
          @submit.prevent="enterPin"
        >
          <UFormField
            :label="t('vocabLive.gamePin')"
            :error="err || undefined"
          >
            <UInput
              v-model="pinInput"
              inputmode="numeric"
              maxlength="7"
              size="xl"
              :placeholder="'482 910'"
              autofocus
              class="w-full"
              :ui="{ base: 'text-center font-mono text-3xl font-black tracking-widest' }"
              data-testid="live-pin-input"
            />
          </UFormField>

          <UButton
            type="submit"
            :label="t('vocabLive.enterRoom')"
            icon="i-lucide-arrow-right"
            trailing
            size="xl"
            block
            :loading="checking"
            :disabled="cleanPin.length !== 6"
            data-testid="live-pin-submit"
          />
        </form>
      </UCard>

      <div class="flex items-center justify-between text-xs text-muted px-1">
        <span v-if="me?.name">
          {{ t('vocabLive.signedInAs', { name: me.name }) }}
        </span>
        <span v-else>
          {{ t('vocabLive.guestHint') }}
        </span>
        <UButton
          :label="t('common.back')"
          variant="link"
          color="neutral"
          size="xs"
          :to="me ? '/dashboard' : '/'"
        />
      </div>
    </div>
  </div>
</template>
