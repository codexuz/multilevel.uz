<script setup lang="ts">
const props = withDefaults(defineProps<{
  /** Render trigger styled for IELTS computer-delivered top bar (.ix-icon). */
  ix?: boolean
  partLabel?: string | null
  questionNumber?: number | string | null
}>(), { ix: false, partLabel: null, questionNumber: null })

const { t } = useI18n()
const toast = useToast()
const route = useRoute()
const ctx = inject(EXAM_REPORT_CONTEXT, null)
const info = computed(() => ctx?.value ?? null)

const open = ref(false)
const category = ref('wrong_answer')
const questionInput = ref('')
const message = ref('')
const sending = ref(false)

const categories = computed(() => [
  { value: 'wrong_answer', label: t('examReport.catWrongAnswer'), icon: 'i-lucide-circle-x' },
  { value: 'audio', label: t('examReport.catAudio'), icon: 'i-lucide-volume-x' },
  { value: 'typo', label: t('examReport.catTypo'), icon: 'i-lucide-type' },
  { value: 'image', label: t('examReport.catImage'), icon: 'i-lucide-image-off' },
  { value: 'other', label: t('examReport.catOther'), icon: 'i-lucide-help-circle' }
])

function openModal() {
  category.value = info.value?.skill === 'LISTENING' ? 'audio' : 'wrong_answer'
  questionInput.value = props.questionNumber != null ? String(props.questionNumber) : ''
  message.value = ''
  open.value = true
}

async function submitReport() {
  const c = info.value
  if (!c?.slug) return
  const text = message.value.trim()
  if (text.length < 5) {
    toast.add({ title: t('examReport.tooShort'), color: 'warning' })
    return
  }
  sending.value = true
  try {
    await $fetch(`/api/tests/${c.slug}/report`, {
      method: 'POST',
      body: {
        skill: c.skill,
        partLabel: props.partLabel || null,
        questionNumber: questionInput.value.trim() || null,
        category: category.value,
        message: text,
        pageUrl: route.fullPath
      }
    })
    open.value = false
    toast.add({
      title: t('examReport.sentTitle'),
      description: t('examReport.sentText'),
      color: 'success'
    })
  } catch (e) {
    toast.add({
      title: t('examReport.failed'),
      description: errorMessage(e),
      color: 'error'
    })
  } finally {
    sending.value = false
  }
}
</script>

<template>
  <template v-if="info?.slug">
    <button
      v-if="ix"
      type="button"
      class="ix-icon"
      :aria-label="t('examReport.button')"
      :title="t('examReport.button')"
      data-testid="exam-report-btn"
      @click="openModal"
    >
      <UIcon name="i-lucide-flag" />
    </button>
    <UTooltip
      v-else
      :text="t('examReport.button')"
    >
      <UButton
        icon="i-lucide-flag"
        color="neutral"
        variant="ghost"
        :aria-label="t('examReport.button')"
        data-testid="exam-report-btn"
        @click="openModal"
      />
    </UTooltip>

    <UModal
      v-model:open="open"
      :title="t('examReport.modalTitle')"
      :description="info.title ? `${info.title} · ${skillLabel(info.skill)}${partLabel ? ` · ${partLabel}` : ''}` : undefined"
      :ui="{ content: 'max-w-md', footer: 'justify-end' }"
    >
      <template #body>
        <form
          id="exam-report-form"
          class="flex flex-col gap-4"
          @submit.prevent="submitReport"
        >
          <UFormField :label="t('examReport.categoryLabel')">
            <div class="flex flex-wrap gap-1.5">
              <UButton
                v-for="cat in categories"
                :key="cat.value"
                :label="cat.label"
                :icon="cat.icon"
                size="xs"
                :color="category === cat.value ? 'primary' : 'neutral'"
                :variant="category === cat.value ? 'soft' : 'outline'"
                @click="category = cat.value"
              />
            </div>
          </UFormField>

          <UFormField :label="t('examReport.questionLabel')">
            <UInput
              v-model="questionInput"
              :placeholder="t('examReport.questionPlaceholder')"
              :maxlength="24"
              class="w-full"
            />
          </UFormField>

          <UFormField
            :label="t('examReport.messageLabel')"
            required
          >
            <UTextarea
              v-model="message"
              :rows="4"
              :maxlength="2000"
              :placeholder="t('examReport.messagePlaceholder')"
              class="w-full"
              data-testid="exam-report-message"
            />
          </UFormField>
        </form>
      </template>
      <template #footer>
        <UButton
          :label="t('common.cancel')"
          color="neutral"
          variant="ghost"
          @click="open = false"
        />
        <UButton
          type="submit"
          form="exam-report-form"
          :label="t('examReport.send')"
          icon="i-lucide-send"
          color="primary"
          :loading="sending"
          data-testid="exam-report-submit"
        />
      </template>
    </UModal>
  </template>
</template>
