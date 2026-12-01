<script setup lang="ts">
// One part to practise on its own: its skill and number, title, what it asks, the test it comes
// from, and the way in. Premium parts are marked; their test's page offers Premium or opening it with credits.
const props = defineProps<{
  part: {
    id: string
    skill: string
    exam?: string
    number: number | null
    title: string | null
    questions: number
    types: string[]
    minWords: number | null
    noAudio?: boolean
    audioAvailable?: boolean
    audioBroken?: boolean
    wholeSectionPlayable?: boolean
    test: { id?: string, slug: string, title: string, access: string }
  }
}>()
const { canOpen } = useMe()
const { t } = useI18n()

const locked = computed(() => !canOpen(props.part.test, props.part.id))
const to = computed(() => locked.value
  ? `/tests/${props.part.test.slug}`
  : `/tests/${props.part.test.slug}/${props.part.skill.toLowerCase()}?part=${props.part.number}`)
const label = computed(() => `${skillLabel(props.part.skill)} · ${partName(props.part.skill, props.part.number, props.part.exam)}`)
const title = computed(() => (props.part.title ?? '').replace(/^(Task|Part) [\d.]+\s*[—-]\s*/, '') || label.value)
const asks = computed(() => props.part.questions
  ? `${t('common.questions', { n: props.part.questions }, props.part.questions)}${props.part.types.length ? ` · ${props.part.types.map(questionTypeLabel).join(', ')}` : ''}`
  : props.part.minWords ? t('tests.atLeastWords', { n: props.part.minWords }) : props.part.skill === 'SPEAKING' ? t('tests.recordAnswers') : '')

const unplayable = computed(() => props.part.noAudio || props.part.audioBroken)
</script>

<template>
  <!-- A Listening part with missing or broken audio: clearly marked so students never open dead audio -->
  <div
    v-if="unplayable"
    class="flex gap-4 rounded-xl ring ring-default bg-elevated/40 p-4"
    data-testid="part-card-no-audio"
  >
    <div class="size-12 shrink-0 rounded-xl bg-elevated grid place-items-center opacity-60">
      <img
        :src="SKILL_ART[part.skill]"
        alt=""
        class="size-7"
      >
    </div>
    <div class="min-w-0 flex-1 flex flex-col gap-1">
      <div class="flex items-center justify-between gap-2">
        <p class="text-xs font-semibold text-muted">
          {{ label }}
        </p>
        <UBadge
          :label="part.audioBroken ? t('tests.audioUnavailable') : t('tests.wholeTestOnly')"
          :icon="part.audioBroken ? 'i-lucide-volume-x' : 'i-lucide-headphone-off'"
          :color="part.audioBroken ? 'error' : 'warning'"
          variant="soft"
          size="xs"
          data-testid="part-audio-badge"
        />
      </div>
      <p class="font-semibold text-toned leading-snug line-clamp-2">
        {{ title }}
      </p>
      <p
        class="text-xs flex items-start gap-1"
        :class="part.audioBroken || !part.wholeSectionPlayable ? 'text-error' : 'text-warning'"
      >
        <UIcon
          :name="part.audioBroken || !part.wholeSectionPlayable ? 'i-lucide-volume-x' : 'i-lucide-headphone-off'"
          class="size-3.5 mt-px shrink-0"
        />
        {{ part.audioBroken || !part.wholeSectionPlayable ? t('tests.audioBrokenHint') : t('tests.noAudioHint') }}
      </p>
      <div class="mt-1.5 flex items-center justify-between gap-2">
        <p class="text-xs text-dimmed truncate">
          {{ t('tests.from', { title: part.test.title }) }}
        </p>
        <UButton
          v-if="!part.audioBroken && part.wholeSectionPlayable"
          :to="locked ? `/tests/${part.test.slug}` : `/tests/${part.test.slug}/listening`"
          :label="t('tests.wholeTest')"
          trailing-icon="i-lucide-arrow-right"
          size="xs"
          color="neutral"
          variant="outline"
        />
      </div>
    </div>
  </div>
  <NuxtLink
    v-else
    :to="to"
    class="group flex gap-4 rounded-xl ring ring-default bg-default p-4 transition-colors hover:ring-primary/40 hover:bg-primary/[0.02] focus-visible:outline-3 focus-visible:outline-primary/40"
  >
    <div class="size-12 shrink-0 rounded-xl bg-elevated grid place-items-center">
      <img
        :src="SKILL_ART[part.skill]"
        alt=""
        class="size-7"
      >
    </div>
    <div class="min-w-0 flex-1 flex flex-col gap-1">
      <div class="flex items-center justify-between gap-2">
        <p class="text-xs font-semibold text-primary">{{ label }}</p>
        <div class="flex items-center gap-1 shrink-0">
          <UBadge
            v-if="part.skill === 'LISTENING' && part.audioAvailable"
            :label="t('tests.audioReady')"
            icon="i-lucide-volume-2"
            color="success"
            variant="soft"
            size="xs"
            data-testid="part-audio-badge"
          />
          <UBadge
            v-if="part.test.access === 'PREMIUM'"
            label="Premium"
            icon="i-lucide-sparkles"
            color="primary"
            variant="soft"
            size="xs"
          />
        </div>
      </div>
      <p class="font-semibold text-highlighted leading-snug line-clamp-2">{{ title }}</p>
      <p
        v-if="asks"
        class="text-xs text-muted line-clamp-2"
      >{{ asks }}</p>
      <div class="mt-1.5 flex items-center justify-between gap-2">
        <p class="text-xs text-dimmed truncate">{{ t('tests.from', { title: part.test.title }) }}</p>
        <span class="shrink-0 text-sm font-semibold text-primary flex items-center gap-1 group-hover:gap-1.5 transition-all">
          {{ locked ? t('tests.unlock') : t('tests.practise') }}<UIcon
            name="i-lucide-arrow-right"
            class="size-4"
          />
        </span>
      </div>
    </div>
  </NuxtLink>
</template>
