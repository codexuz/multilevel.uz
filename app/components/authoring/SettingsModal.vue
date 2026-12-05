<script setup lang="ts">
import type { ContentKind, Visibility } from '#shared/utils/authoring'

/** What both kinds share in their settings; a deck adds its category and topic in the #extra slot. */
export interface ContentSettings {
  title: string
  description: string
  level: string | null
  visibility: Visibility
  coverUrl: string | null
  backgroundUrl: string | null
}

/**
 * A deck's or topic's settings, in two parts: Basic information (title, description, level, the cover
 * and the canvas background) and Sharing (Private or Public). The changes are kept on Done.
 */
const open = defineModel<boolean>('open', { default: false })
const tab = defineModel<'basic' | 'sharing'>('tab', { default: 'basic' })
const props = defineProps<{
  kind: ContentKind
  value: ContentSettings
  saving?: boolean
  /** Grammar topics always have a level; a deck may be for any level. */
  levelRequired?: boolean
  /** Shown on the Sharing tab, e.g. what making a featured topic private does. */
  sharingNote?: string | null
}>()
const emit = defineEmits<{ save: [value: ContentSettings] }>()
const { t } = useI18n()

const draft = reactive<ContentSettings>({ ...props.value })
watch(open, (o) => {
  if (o) Object.assign(draft, props.value)
})
const levelItems = computed(() => [
  ...(props.levelRequired ? [] : [{ label: t('authoring.anyLevel'), value: 'any' }]),
  ...CEFR_LEVELS.map(l => ({ label: l, value: l as string }))
])
const level = computed({
  get: () => draft.level ?? 'any',
  set: v => (draft.level = v === 'any' ? null : v)
})
const tabs = computed(() => [
  { value: 'basic' as const, label: t('authoring.settings.basic'), icon: 'i-lucide-file-text' },
  { value: 'sharing' as const, label: t('authoring.settings.sharing'), icon: 'i-lucide-share-2' }
])
const valid = computed(() => draft.title.trim().length > 0)
defineExpose({ draft })
</script>

<template>
  <UModal
    v-model:open="open"
    :title="kind === 'DECK' ? t('authoring.settings.deckTitle') : t('authoring.settings.topicTitle')"
    :ui="{ content: 'sm:max-w-3xl' }"
  >
    <template #body>
      <div class="grid sm:grid-cols-[11rem_1fr] gap-5">
        <nav
          class="flex sm:flex-col gap-1 border-b sm:border-b-0 sm:border-e border-default pb-3 sm:pb-0 sm:pe-3"
          :aria-label="t('authoring.studio.settings')"
        >
          <button
            v-for="x in tabs"
            :key="x.value"
            type="button"
            class="flex items-center gap-2 px-3 py-2 rounded-lg text-start text-sm font-bold cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-primary"
            :class="tab === x.value ? 'bg-primary/10 text-primary' : 'text-muted hover:text-highlighted hover:bg-elevated'"
            :aria-current="tab === x.value ? 'true' : undefined"
            @click="tab = x.value"
          >
            <UIcon
              :name="x.icon"
              class="size-4"
            />
            {{ x.label }}
          </button>
        </nav>

        <form
          v-if="tab === 'basic'"
          id="content-settings"
          class="flex flex-col gap-4 min-w-0"
          @submit.prevent="valid && emit('save', { ...draft })"
        >
          <UFormField
            :label="t('authoring.title')"
            required
            :hint="`${draft.title.length}/${TITLE_MAX}`"
          >
            <UInput
              v-model="draft.title"
              :maxlength="TITLE_MAX"
              class="w-full"
              data-testid="settings-title"
            />
          </UFormField>
          <UFormField
            :label="t('authoring.description')"
            :hint="`${draft.description.length}/${DESCRIPTION_MAX}`"
          >
            <UTextarea
              v-model="draft.description"
              :maxlength="DESCRIPTION_MAX"
              :rows="3"
              autoresize
              :placeholder="kind === 'DECK' ? t('authoring.settings.deckDescription') : t('authoring.settings.topicDescription')"
              class="w-full"
            />
          </UFormField>
          <div class="grid sm:grid-cols-2 gap-3">
            <UFormField :label="t('authoring.level')">
              <USelect
                v-model="level"
                :items="levelItems"
                class="w-full"
              />
            </UFormField>
            <slot
              name="extra"
              :draft="draft"
            />
          </div>
          <div class="grid sm:grid-cols-2 gap-4">
            <AuthoringImageSlot
              v-model="draft.coverUrl"
              :label="t('authoring.settings.cover')"
              :suggest="draft.title"
            />
            <AuthoringImageSlot
              v-model="draft.backgroundUrl"
              :label="t('authoring.settings.background')"
              :suggest="draft.title"
            />
          </div>
        </form>

        <div
          v-else
          class="flex flex-col gap-4 min-w-0"
        >
          <p class="text-sm text-toned">
            {{ t('authoring.settings.sharingText') }}
          </p>
          <AuthoringVisibilityChoice v-model="draft.visibility" />
          <UAlert
            v-if="sharingNote"
            color="info"
            variant="soft"
            icon="i-lucide-info"
            :description="sharingNote"
          />
          <ul class="text-sm text-muted flex flex-col gap-1.5">
            <li class="flex gap-2">
              <UIcon
                name="i-lucide-send"
                class="size-4 mt-0.5 shrink-0"
              />{{ t('authoring.settings.homeworkAlways') }}
            </li>
            <li class="flex gap-2">
              <UIcon
                name="i-lucide-log-in"
                class="size-4 mt-0.5 shrink-0"
              />{{ t('authoring.settings.signedInOnly') }}
            </li>
          </ul>
        </div>
      </div>
    </template>
    <template #footer>
      <div class="flex justify-end gap-2 w-full">
        <UButton
          :label="t('common.cancel')"
          color="neutral"
          variant="ghost"
          @click="open = false"
        />
        <UButton
          :label="t('authoring.settings.done')"
          :loading="saving"
          :disabled="!valid"
          data-testid="settings-done"
          @click="emit('save', { ...draft })"
        />
      </div>
    </template>
  </UModal>
</template>
