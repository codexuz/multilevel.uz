<script setup lang="ts">
/** Reports a student to the moderators (and blocks them, unless the student unticks it). */
const props = defineProps<{ userId: string, name: string, roomId?: string | null, entryId?: string | null }>()
const emit = defineEmits<{ close: [sent: boolean] }>()
const { t } = useI18n()
const toast = useToast()
const reason = ref<ReportReason>('RUDE')
const details = ref('')
const alsoBlock = ref(true)
const sending = ref(false)
const reasons = computed(() => REPORT_REASONS.map(r => ({ value: r, label: t(`arena.reason.${r}`) })))
async function send() {
  sending.value = true
  try {
    await $fetch('/api/speaking/reports', { method: 'POST', body: { reportedId: props.userId, reason: reason.value, details: details.value || undefined, roomId: props.roomId ?? null, entryId: props.entryId ?? null, alsoBlock: alsoBlock.value } })
    toast.add({ title: t('arena.reported'), description: t('arena.reportedText'), color: 'success', icon: 'i-lucide-flag' })
    emit('close', true)
  } catch (e: any) {
    toast.add({ title: t('arena.reportFailed'), description: e?.data?.message, color: 'error' })
  } finally {
    sending.value = false
  }
}
</script>

<template>
  <UModal
    :title="t('arena.reportTitle', { name })"
    :description="t('arena.reportText')"
    :ui="{ content: 'max-w-md', footer: 'justify-end' }"
    @update:open="(v: boolean) => !v && emit('close', false)"
  >
    <template #body>
      <div class="flex flex-col gap-4">
        <URadioGroup
          v-model="reason"
          :items="reasons"
          variant="card"
          :ui="{ fieldset: 'grid grid-cols-2 gap-2' }"
        />
        <UTextarea
          v-model="details"
          :placeholder="t('arena.reportDetails')"
          :rows="3"
          :maxlength="1000"
          autoresize
        />
        <UCheckbox
          v-model="alsoBlock"
          :label="t('arena.alsoBlock', { name })"
        />
      </div>
    </template>
    <template #footer>
      <UButton
        :label="t('common.cancel')"
        color="neutral"
        variant="ghost"
        @click="emit('close', false)"
      />
      <UButton
        :label="t('arena.sendReport')"
        color="error"
        icon="i-lucide-flag"
        :loading="sending"
        data-testid="arena-send-report"
        @click="send"
      />
    </template>
  </UModal>
</template>
