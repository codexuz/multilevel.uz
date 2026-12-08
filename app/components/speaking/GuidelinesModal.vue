<script setup lang="ts">
/** The community guidelines, accepted once before a student talks to anyone. */
const emit = defineEmits<{ close: [accepted: boolean] }>()
const { t } = useI18n()
const saving = ref(false)
const rules = computed(() => [
  { icon: 'i-lucide-heart-handshake', text: t('arena.rule1') },
  { icon: 'i-lucide-languages', text: t('arena.rule2') },
  { icon: 'i-lucide-shield-check', text: t('arena.rule3') },
  { icon: 'i-lucide-user-lock', text: t('arena.rule4') },
  { icon: 'i-lucide-flag', text: t('arena.rule5') }
])
async function accept() {
  saving.value = true
  try {
    await $fetch('/api/speaking/guidelines', { method: 'POST' })
    emit('close', true)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <UModal
    :title="t('arena.guidelinesTitle')"
    :description="t('arena.guidelinesText')"
    :ui="{ content: 'max-w-lg', footer: 'justify-end' }"
    @update:open="(v: boolean) => !v && emit('close', false)"
  >
    <template #body>
      <ul class="flex flex-col gap-3">
        <li
          v-for="r in rules"
          :key="r.icon"
          class="flex gap-3 items-start"
        >
          <span class="size-8 rounded-lg bg-primary/10 text-primary grid place-items-center shrink-0">
            <UIcon
              :name="r.icon"
              class="size-4"
            />
          </span>
          <span class="text-sm text-default pt-1.5">{{ r.text }}</span>
        </li>
      </ul>
    </template>
    <template #footer>
      <UButton
        :label="t('common.cancel')"
        color="neutral"
        variant="ghost"
        @click="emit('close', false)"
      />
      <UButton
        :label="t('arena.agree')"
        icon="i-lucide-check"
        :loading="saving"
        data-testid="arena-agree"
        @click="accept"
      />
    </template>
  </UModal>
</template>
