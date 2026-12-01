<script setup lang="ts">
// A published test as a tile (SmallTalk2Me's course cards): its level, whether it is free, its
// title, what is in it, and an illustration. The whole tile links to the test's page, which search
// engines index.
const props = defineProps<{ test: { slug: string, title: string, description?: string | null, mode?: string, access?: string, category?: string | null, source?: string | null, exam?: string, module?: string, pinnedAt?: string | null, audioStatus?: 'PLAYABLE' | 'PARTIAL' | 'MISSING' | 'NONE', audioPlayable?: boolean, sections: { skill: string, questions?: number, items?: number, durationSeconds?: number | null }[] } }>()

const skills = computed(() => props.test.sections.filter(s => (s.items ?? 1) > 0))
const questions = computed(() => skills.value.reduce((n, s) => n + (s.questions ?? 0), 0))
const { t } = useI18n()
const minutes = computed(() => Math.round(skills.value.reduce((n, s) => n + (s.durationSeconds ?? 0), 0) / 60))
const audioBadge = computed(() => {
  const st = props.test.audioStatus
  if (!st || st === 'NONE') return null
  if (st === 'PLAYABLE') return { icon: 'i-lucide-volume-2', label: t('tests.audioReady'), cls: 'bg-emerald-400/25 text-emerald-50 ring-1 ring-emerald-200/40' }
  if (st === 'PARTIAL') return { icon: 'i-lucide-volume-1', label: t('tests.audioPartial'), cls: 'bg-amber-400/25 text-amber-50 ring-1 ring-amber-200/40' }
  return { icon: 'i-lucide-volume-x', label: t('tests.audioUnavailable'), cls: 'bg-rose-500/30 text-rose-50 ring-1 ring-rose-200/40' }
})
</script>

<template>
  <div class="relative">
    <NuxtLink
      :to="`/tests/${test.slug}`"
      class="group relative flex flex-col gap-2 min-h-44 overflow-hidden rounded-xl bg-gradient-to-br p-4 text-white transition-transform duration-200 hover:-translate-y-0.5 focus-visible:outline-3 focus-visible:outline-primary/40"
      :class="tileGradient(test.slug)"
    >
      <div class="flex items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-wide">
        <span class="flex flex-wrap items-center gap-1">
          <span
            v-if="test.pinnedAt"
            class="inline-flex items-center gap-0.5 rounded-sm bg-amber-300/95 px-1.5 py-0.5 text-amber-950"
            data-testid="pinned-badge"
          >
            <UIcon
              name="i-lucide-pin"
              class="size-3"
            />
            {{ t('tests.pinned') }}
          </span>
          <span class="rounded-sm bg-white/25 px-1.5 py-0.5">{{ examLabel(test.exam, test.module) }}</span>
          <span
            v-if="test.mode === 'MOCK'"
            class="rounded-sm bg-white/15 px-1.5 py-0.5"
          >{{ t('tests.mockExam') }}</span>
          <span
            v-if="audioBadge"
            class="inline-flex items-center gap-1 rounded-sm px-1.5 py-0.5"
            :class="audioBadge.cls"
            data-testid="test-audio-badge"
          >
            <UIcon
              :name="audioBadge.icon"
              class="size-3"
            />
            {{ audioBadge.label }}
          </span>
        </span>
        <span
          v-if="test.access === 'PREMIUM'"
          class="flex items-center gap-1"
        ><UIcon
          name="i-lucide-sparkles"
          class="size-3"
        /> Premium</span>
        <span
          v-else
          class="text-white/80"
        >{{ t('common.free') }}</span>
      </div>
      <h3 class="relative z-1 max-w-[80%] text-lg font-semibold leading-snug line-clamp-2">
        {{ test.title }}
      </h3>
      <p
        v-if="test.description"
        class="relative z-1 max-w-[72%] text-xs text-white/80 line-clamp-2"
      >
        {{ test.description }}
      </p>
      <div class="relative z-1 mt-auto flex flex-wrap items-center gap-x-1.5 gap-y-0.5 max-w-[70%] text-[11px] text-white/85">
        <span>{{ skills.map(s => skillLabel(s.skill)).join(' · ') }}</span>
        <span v-if="questions">· {{ t('common.questions', { n: questions }, questions) }}</span>
        <span v-if="minutes">· {{ t('common.minutes', { n: minutes }) }}</span>
      </div>
      <img
        :src="tileArt(test.slug)"
        alt=""
        class="pointer-events-none absolute -bottom-2 -right-2 size-20 sm:size-24 drop-shadow-xl transition-transform duration-300 group-hover:scale-105 group-hover:-rotate-3"
      >
    </NuxtLink>
  </div>
</template>
