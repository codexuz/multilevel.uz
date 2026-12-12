<script setup lang="ts">
import type { TutorPractice } from '~/composables/useTutorChat'

/**
 * Mee on a practice paper (practice mode only, never in a timed exam or at a mock seat): a floating
 * button that opens the tutor beside the paper. Every message carries the paper and the learner's
 * answers so far, so "check my answer to 14" or "what does this paragraph mean?" just works.
 */
const props = defineProps<{
  slug: string
  skill: 'LISTENING' | 'READING' | 'WRITING' | 'SPEAKING'
  title: string
  partNumber?: number | null
  answers?: Record<string, string> | null
  essays?: Record<string, string> | null
}>()
const { t } = useI18n()
const open = ref(false)

const practice = (): TutorPractice => ({ slug: props.slug, skill: props.skill, partNumber: props.partNumber ?? null, answers: props.answers ?? null, essays: props.essays ?? null })
const label = computed(() => `${props.title} · ${skillLabel(props.skill)}${props.partNumber ? ` ${partName(props.skill, props.partNumber)}` : ''}`)
const chat = useTutorChat({ practice, contextLabel: () => label.value })
watch(open, (v) => {
  if (v && !chat.usage.value) chat.refreshHome()
})

const STARTERS: Record<string, string[]> = {
  READING: ['explain', 'hint', 'check', 'words'],
  LISTENING: ['explain', 'hint', 'check', 'words'],
  WRITING: ['plan', 'draft', 'phrases', 'model'],
  SPEAKING: ['ideas', 'phrases', 'model', 'fluency']
}
const starters = computed(() => (STARTERS[props.skill] ?? []).map(key => ({ key, label: t(`tutorWidget.starters.${key}`), prompt: t(`tutorWidget.prompts.${key}`) })))
const fullPage = computed(() => chat.chatId.value ? `/tutor?chat=${chat.chatId.value}` : '/tutor')
</script>

<template>
  <div>
    <button
      type="button"
      class="tutor-fab fixed end-4 bottom-24 sm:end-6 sm:bottom-24 z-40 group flex items-center gap-2 rounded-full bg-default ring ring-default shadow-lg ps-1 pe-1 sm:pe-4 py-1 hover:ring-primary/50 hover:shadow-xl transition focus-visible:outline-2 focus-visible:outline-primary"
      :aria-label="t('tutorWidget.open')"
      @click="open = true"
    >
      <span class="size-11 rounded-full bg-primary/10 grid place-items-center overflow-hidden">
        <MeeMascot
          mood="wave"
          :size="44"
          still
        />
      </span>
      <span class="max-sm:hidden text-sm font-semibold text-highlighted">{{ t('tutorWidget.open') }}</span>
    </button>

    <USlideover
      v-model:open="open"
      side="right"
      :overlay="false"
      :modal="false"
      :ui="{ content: 'w-full sm:max-w-md', header: 'py-3 min-h-14', body: 'p-0 sm:p-0 flex' }"
    >
      <template #header>
        <div class="flex items-center gap-2.5 w-full min-w-0">
          <MeeMascot
            mood="happy"
            :size="32"
            still
          />
          <div class="flex-1 min-w-0">
            <p class="font-semibold text-highlighted leading-tight">
              Mee
            </p>
            <p class="text-xs text-muted truncate">
              {{ t('tutorWidget.sub') }}
            </p>
          </div>
          <UButton
            icon="i-lucide-square-pen"
            color="neutral"
            variant="ghost"
            size="sm"
            :aria-label="t('tutor.newChat')"
            @click="chat.openChat(null)"
          />
          <UButton
            :to="fullPage"
            target="_blank"
            icon="i-lucide-maximize-2"
            color="neutral"
            variant="ghost"
            size="sm"
            :aria-label="t('tutorWidget.fullPage')"
          />
          <UButton
            icon="i-lucide-x"
            color="neutral"
            variant="ghost"
            size="sm"
            :aria-label="t('common.close')"
            @click="open = false"
          />
        </div>
      </template>
      <template #body>
        <TutorChat
          :chat="chat"
          :hello="t('tutorWidget.hello')"
          :lead="t('tutorWidget.lead')"
          mood="point"
          :starters="starters"
          :context-label="label"
          compact
        />
      </template>
    </USlideover>
  </div>
</template>

<style scoped>
@media (prefers-reduced-motion: no-preference) {
  .tutor-fab { animation: tutor-fab-in .5s cubic-bezier(.2, .9, .3, 1.2) both .6s; }
}
@keyframes tutor-fab-in { from { opacity: 0; transform: translateY(12px) scale(.9); } }
</style>
