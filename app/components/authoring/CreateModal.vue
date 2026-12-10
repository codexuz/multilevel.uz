<script setup lang="ts">
import type { LibraryKind, Visibility } from '#shared/utils/authoring'
import type { DictationMode } from '#shared/utils/dictation'

/**
 * Making something new, any kind, in one dialog: what it is (a vocabulary deck, a grammar topic or a
 * dictation), its title, level and sharing, and how to start (from blank or with the AI; for a
 * dictation, which kind). It then opens in the studio.
 */
const open = defineModel<boolean>('open', { default: false })
const props = defineProps<{ kind?: LibraryKind | null }>()
const { t } = useI18n()
const toast = useToast()

const kind = ref<LibraryKind | null>(props.kind ?? null)
const form = reactive({ title: '', level: 'B1', visibility: 'PRIVATE' as Visibility, start: 'ai' as 'ai' | 'blank', notes: '', mode: 'FULL' as DictationMode })
watch(open, (o) => {
  if (!o) return
  kind.value = props.kind ?? null
  Object.assign(form, { title: '', level: 'B1', visibility: 'PRIVATE', start: 'ai', notes: '', mode: 'FULL' })
})
const kinds = computed(() => LIBRARY_KINDS.map(k => ({
  value: k,
  icon: CONTENT_META[k].icon,
  tint: CONTENT_META[k].tint,
  label: t(`authoring.kind.${k}`),
  hint: t(`authoring.create.${k}Hint`)
})))
const starts = computed(() => [
  { value: 'ai' as const, icon: 'i-lucide-sparkles', label: t('authoring.create.withAi'), hint: kind.value === 'DECK' ? t('authoring.create.aiDeck') : t('authoring.create.aiTopic') },
  { value: 'blank' as const, icon: 'i-lucide-file-plus-2', label: t('authoring.create.blank'), hint: kind.value === 'DECK' ? t('authoring.create.blankDeck') : t('authoring.create.blankTopic') }
])
const modes = computed(() => [
  { value: 'FULL' as const, icon: 'i-lucide-pen-line', label: t('dictation.modeFull'), hint: t('dictation.modeFullHint') },
  { value: 'GAPS' as const, icon: 'i-lucide-text-cursor-input', label: t('dictation.modeGaps'), hint: t('dictation.modeGapsHint') }
])
const busy = ref(false)
async function create() {
  if (!kind.value || !form.title.trim()) return
  busy.value = true
  try {
    if (kind.value === 'DICTATION') {
      const d = await $fetch<{ id: string }>('/api/teacher/dictations', {
        method: 'POST',
        body: { title: form.title, level: form.level, visibility: form.visibility, mode: form.mode }
      })
      await navigateTo(editorPath('DICTATION', d.id))
    } else if (kind.value === 'DECK') {
      const deck = await $fetch<{ id: string }>('/api/vocab/decks', {
        method: 'POST',
        body: { title: form.title, level: form.level, visibility: form.visibility, topic: form.start === 'ai' ? form.title : null }
      })
      await navigateTo(`/teacher/vocabulary/${deck.id}${form.start === 'ai' ? '?ai=generate' : ''}`)
    } else {
      const body = { title: form.title, level: form.level, visibility: form.visibility, notes: form.notes }
      const topic = form.start === 'ai'
        ? await $fetch<{ id: string }>('/api/teacher/grammar/draft', { method: 'POST', body })
        : await $fetch<{ id: string }>('/api/teacher/grammar', { method: 'POST', body })
      await navigateTo(`/teacher/grammar/${topic.id}`)
    }
    open.value = false
  } catch (e) {
    toast.add({ title: form.start === 'ai' && kind.value === 'GRAMMAR' ? t('grammar.aiDraftFailed') : t('common.notSaved'), description: errorMessage(e), color: 'error' })
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <UModal
    v-model:open="open"
    :title="kind ? t(`authoring.create.title${kind}`) : t('authoring.create.title')"
    :dismissible="!busy"
    :ui="{ content: kind ? 'sm:max-w-xl' : 'sm:max-w-2xl' }"
  >
    <template #body>
      <!-- What to make -->
      <div
        v-if="!kind"
        class="grid sm:grid-cols-3 gap-3"
      >
        <button
          v-for="k in kinds"
          :key="k.value"
          type="button"
          class="flex flex-col items-start gap-3 rounded-lg ring-2 ring-default p-4 text-start transition-colors cursor-pointer hover:ring-primary hover:bg-primary/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          :data-testid="`create-kind-${k.value.toLowerCase()}`"
          @click="kind = k.value"
        >
          <span
            class="grid place-items-center size-11 rounded-lg"
            :class="k.tint"
          >
            <UIcon
              :name="k.icon"
              class="size-6"
            />
          </span>
          <span>
            <span class="block font-extrabold text-highlighted">{{ k.label }}</span>
            <span class="block text-sm text-muted mt-0.5">{{ k.hint }}</span>
          </span>
        </button>
      </div>

      <form
        v-else
        id="create-form"
        class="flex flex-col gap-4"
        @submit.prevent="create"
      >
        <UFormField
          :label="kind === 'DECK' ? t('authoring.create.deckName') : kind === 'DICTATION' ? t('dictation.name') : t('authoring.create.topicName')"
          required
          :hint="`${form.title.length}/${TITLE_MAX}`"
        >
          <UInput
            v-model="form.title"
            :maxlength="TITLE_MAX"
            :placeholder="kind === 'DECK' ? t('authoring.create.deckPlaceholder') : kind === 'DICTATION' ? t('dictation.namePlaceholder') : t('authoring.create.topicPlaceholder')"
            autofocus
            class="w-full"
            data-testid="create-title"
          />
        </UFormField>
        <UFormField :label="t('authoring.level')">
          <div
            class="flex flex-wrap gap-1.5"
            role="radiogroup"
            :aria-label="t('authoring.level')"
          >
            <button
              v-for="l in CEFR_LEVELS"
              :key="l"
              type="button"
              role="radio"
              :aria-checked="form.level === l"
              class="min-w-11 rounded-md px-2.5 py-1.5 text-sm font-bold ring-1 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              :class="form.level === l ? 'bg-primary text-inverted ring-primary' : 'ring-default text-toned hover:ring-accented'"
              @click="form.level = l"
            >
              {{ l }}
            </button>
          </div>
        </UFormField>
        <fieldset
          v-if="kind === 'DICTATION'"
          class="flex flex-col gap-2"
        >
          <legend class="text-sm font-medium text-default mb-2">
            {{ t('dictation.kindQuestion') }}
          </legend>
          <div
            class="grid sm:grid-cols-2 gap-2"
            role="radiogroup"
          >
            <button
              v-for="m in modes"
              :key="m.value"
              type="button"
              role="radio"
              :aria-checked="form.mode === m.value"
              class="flex items-start gap-3 rounded-lg border-2 p-3 text-start transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              :class="form.mode === m.value ? 'border-primary bg-primary/5' : 'border-default hover:border-accented'"
              :data-testid="`create-mode-${m.value.toLowerCase()}`"
              @click="form.mode = m.value"
            >
              <UIcon
                :name="m.icon"
                class="size-4 mt-0.5 shrink-0"
                :class="form.mode === m.value ? 'text-primary' : 'text-muted'"
              />
              <span class="min-w-0">
                <span class="block text-sm font-extrabold text-highlighted">{{ m.label }}</span>
                <span class="block text-xs text-muted mt-0.5">{{ m.hint }}</span>
              </span>
            </button>
          </div>
        </fieldset>
        <fieldset
          v-else
          class="flex flex-col gap-2"
        >
          <legend class="text-sm font-medium text-default mb-2">
            {{ t('authoring.create.start') }}
          </legend>
          <div class="grid sm:grid-cols-2 gap-2">
            <button
              v-for="s in starts"
              :key="s.value"
              type="button"
              role="radio"
              :aria-checked="form.start === s.value"
              class="flex items-start gap-3 rounded-lg border-2 p-3 text-start transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              :class="form.start === s.value ? 'border-primary bg-primary/5' : 'border-default hover:border-accented'"
              :data-testid="`create-start-${s.value}`"
              @click="form.start = s.value"
            >
              <UIcon
                :name="s.icon"
                class="size-4 mt-0.5 shrink-0"
                :class="form.start === s.value ? 'text-primary' : 'text-muted'"
              />
              <span class="min-w-0">
                <span class="block text-sm font-extrabold text-highlighted">{{ s.label }}</span>
                <span class="block text-xs text-muted mt-0.5">{{ s.hint }}</span>
              </span>
            </button>
          </div>
        </fieldset>
        <UFormField
          v-if="kind === 'GRAMMAR' && form.start === 'ai'"
          :label="t('authoring.grammar.aiNotes')"
        >
          <UTextarea
            v-model="form.notes"
            :rows="2"
            autoresize
            :maxlength="1000"
            :placeholder="t('authoring.grammar.aiNotesPlaceholder')"
            class="w-full"
          />
        </UFormField>
        <div class="flex flex-col gap-2">
          <span class="text-sm font-medium text-default">{{ t('authoring.visibility') }}</span>
          <AuthoringVisibilityChoice
            v-model="form.visibility"
            :hints="kind === 'DICTATION' ? { PRIVATE: t('dictation.privateHint'), PUBLIC: t('dictation.publicHint') } : undefined"
          />
        </div>
      </form>
    </template>
    <template #footer>
      <div class="flex items-center gap-2 w-full">
        <UButton
          v-if="kind && !props.kind"
          :label="t('authoring.create.back')"
          icon="i-lucide-arrow-left"
          color="neutral"
          variant="ghost"
          :disabled="busy"
          @click="kind = null"
        />
        <p
          v-if="busy && form.start === 'ai' && kind === 'GRAMMAR'"
          class="text-xs text-muted ms-auto"
          aria-live="polite"
        >
          {{ t('authoring.create.drafting') }}
        </p>
        <UButton
          v-if="kind"
          type="submit"
          form="create-form"
          :class="!(busy && form.start === 'ai' && kind === 'GRAMMAR') && 'ms-auto'"
          :label="t('authoring.create.submit')"
          :icon="form.start === 'ai' && kind !== 'DICTATION' ? 'i-lucide-sparkles' : 'i-lucide-arrow-right'"
          :loading="busy"
          :disabled="!form.title.trim()"
          data-testid="create-submit"
        />
      </div>
    </template>
  </UModal>
</template>
