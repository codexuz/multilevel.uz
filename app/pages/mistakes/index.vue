<script setup lang="ts">
import type { MistakeGroup, MistakeTab } from '#shared/utils/mistakes'

/**
 * The mistakes notebook: every Listening and Reading question answered wrong, and the ones saved,
 * to retry until they are right. Opens on what is still to put right.
 */
const { t } = useI18n()
useSeoMeta({ title: () => t('mistakes.title'), robots: 'noindex' })

const { data, status, refresh } = await useFetch<{ groups: MistakeGroup[], counts: Record<MistakeTab, number> }>('/api/me/mistakes', { lazy: true })

const tab = ref<MistakeTab>('OPEN')
const skill = ref<'ALL' | 'LISTENING' | 'READING'>('ALL')
const tabs = computed(() => [
  { label: t('mistakes.tabs.open'), value: 'OPEN', badge: data.value?.counts.OPEN || undefined },
  { label: t('mistakes.tabs.saved'), value: 'SAVED', badge: data.value?.counts.SAVED || undefined },
  { label: t('mistakes.tabs.mastered'), value: 'MASTERED', badge: data.value?.counts.MASTERED || undefined }
])
const skills = computed(() => [
  { label: t('mistakes.allSkills'), value: 'ALL' },
  { label: skillLabel('LISTENING'), value: 'LISTENING' },
  { label: skillLabel('READING'), value: 'READING' }
])

const shown = computed(() => (data.value?.groups ?? [])
  .filter(g => inTab(g, tab.value))
  .filter(g => skill.value === 'ALL' || g.skill === skill.value))
const openQuestions = computed(() => (data.value?.groups ?? []).reduce((n, g) => n + g.open.length, 0))
const firstOpen = computed(() => (data.value?.groups ?? []).find(g => g.status === 'OPEN' && (skill.value === 'ALL' || g.skill === skill.value)))

const toast = useToast()
const busy = ref<string | null>(null)
async function toggleSave(g: MistakeGroup) {
  busy.value = g.groupId
  try {
    await $fetch(`/api/me/mistakes/${g.groupId}/save`, { method: 'POST', body: { saved: !g.saved } })
    g.saved = !g.saved
    if (data.value) data.value.counts = mistakeCounts(data.value.groups)
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
  } finally {
    busy.value = null
  }
}

const where = (g: MistakeGroup) => [g.exam === 'IELTS' ? 'IELTS' : null, skillLabel(g.skill), partName(g.skill, g.partNumber, g.exam)].filter(Boolean).join(' · ')
const range = (nums: number[]) => nums.length > 1 ? `${nums[0]}–${nums[nums.length - 1]}` : String(nums[0] ?? '')
</script>

<template>
  <AppPage
    :title="t('mistakes.title')"
    icon="i-lucide-notebook-pen"
  >
    <div class="flex flex-col gap-5 max-w-3xl w-full">
      <section class="relative flex items-center gap-4 sm:gap-6 rounded-2xl bg-brand-50 dark:bg-brand-950/40 ring ring-brand-200/70 dark:ring-brand-800/50 px-4 sm:px-6 py-4 sm:py-5 overflow-hidden">
        <MeeMascot
          :mood="status === 'pending' && !data ? 'happy' : openQuestions ? 'read' : 'cheer'"
          :size="96"
          eager
          class="shrink-0 -my-2 max-sm:size-20!"
        />
        <div class="min-w-0 flex-1">
          <h1 class="text-xl sm:text-2xl font-bold text-highlighted text-balance">
            {{ openQuestions ? t('mistakes.heading', { n: openQuestions }, openQuestions) : t('mistakes.headingClear') }}
          </h1>
          <p class="text-sm text-toned mt-1 max-w-prose">
            {{ openQuestions ? t('mistakes.lead') : t('mistakes.leadClear') }}
          </p>
          <UButton
            v-if="firstOpen"
            :to="`/mistakes/${firstOpen.groupId}`"
            icon="i-lucide-rotate-ccw"
            :label="t('mistakes.start')"
            class="mt-3"
          />
        </div>
      </section>

      <div class="flex flex-wrap items-center justify-between gap-3">
        <UTabs
          v-model="tab"
          :items="tabs"
          :content="false"
          size="sm"
          class="w-full sm:w-auto"
        />
        <USelect
          v-model="skill"
          :items="skills"
          size="sm"
          class="w-40 max-sm:w-full"
          :aria-label="t('mistakes.skill')"
        />
      </div>

      <div
        v-if="status === 'pending' && !data"
        class="grid gap-2"
      >
        <USkeleton
          v-for="i in 4"
          :key="i"
          class="h-24 rounded-xl"
        />
      </div>

      <ul
        v-else-if="shown.length"
        class="rounded-xl ring ring-default divide-y divide-default overflow-hidden"
      >
        <li
          v-for="g in shown"
          :key="g.groupId"
          class="flex gap-3 sm:gap-4 px-4 py-3.5 hover:bg-muted/60 transition-colors"
        >
          <div class="size-11 shrink-0 rounded-xl bg-elevated grid place-items-center max-sm:hidden">
            <img
              :src="SKILL_ART[g.skill]"
              alt=""
              class="size-7"
            >
          </div>
          <NuxtLink
            :to="`/mistakes/${g.groupId}`"
            class="min-w-0 flex-1 group"
          >
            <p class="font-medium text-highlighted truncate group-hover:text-primary transition-colors">
              {{ g.test?.title || t('mistakes.removedTest') }}
            </p>
            <p class="text-xs text-muted truncate">
              {{ where(g) }} · {{ t('mistakes.questions', { range: range(g.numbers) }) }}<span v-if="g.at"> · {{ relativeTime(g.at) }}</span>
            </p>
            <div
              v-if="g.open.length || g.mastered.length"
              class="flex flex-wrap gap-1.5 mt-2"
            >
              <span
                v-for="n in g.open"
                :key="`o${n}`"
                class="inline-flex items-center gap-1 rounded-md bg-error/10 text-error px-1.5 py-0.5 text-xs font-medium tabular-nums max-w-56"
              >
                <span>{{ n }}</span>
                <span
                  v-if="g.answers[n]"
                  class="truncate font-normal line-through decoration-error/60"
                >{{ g.answers[n] }}</span>
              </span>
              <span
                v-for="n in g.mastered"
                :key="`m${n}`"
                class="inline-flex items-center gap-1 rounded-md bg-success/10 text-success px-1.5 py-0.5 text-xs font-medium tabular-nums"
              >
                <UIcon
                  name="i-lucide-check"
                  class="size-3"
                />{{ n }}
              </span>
            </div>
          </NuxtLink>
          <div class="flex items-start gap-1 shrink-0">
            <UButton
              :icon="g.saved ? 'i-lucide-bookmark-check' : 'i-lucide-bookmark'"
              :color="g.saved ? 'primary' : 'neutral'"
              variant="ghost"
              size="sm"
              square
              :loading="busy === g.groupId"
              :aria-label="g.saved ? t('mistakes.unsave') : t('mistakes.save')"
              :aria-pressed="g.saved"
              @click="toggleSave(g)"
            />
            <UButton
              :to="`/mistakes/${g.groupId}`"
              :label="g.status === 'OPEN' ? t('mistakes.retry') : t('mistakes.practise')"
              :variant="g.status === 'OPEN' ? 'soft' : 'ghost'"
              :color="g.status === 'OPEN' ? 'primary' : 'neutral'"
              size="sm"
            />
          </div>
        </li>
      </ul>

      <div
        v-else
        class="flex flex-col items-center text-center gap-2 rounded-xl ring ring-default px-6 py-10"
      >
        <MeeMascot
          :mood="tab === 'MASTERED' ? 'think' : tab === 'SAVED' ? 'point' : 'cheer'"
          :size="112"
        />
        <p class="font-semibold text-highlighted mt-1">
          {{ t(`mistakes.empty.${tab.toLowerCase()}`) }}
        </p>
        <p class="text-sm text-muted max-w-sm">
          {{ t(`mistakes.empty.${tab.toLowerCase()}Text`) }}
        </p>
        <UButton
          v-if="tab !== 'SAVED'"
          to="/tests"
          :label="t('mistakes.browse')"
          variant="soft"
          class="mt-2"
        />
      </div>

      <p
        v-if="data?.groups.length"
        class="text-xs text-dimmed"
      >
        {{ t('mistakes.footnote') }}
        <UButton
          variant="link"
          size="xs"
          :padded="false"
          class="p-0"
          :label="t('mistakes.refresh')"
          @click="refresh()"
        />
      </p>
    </div>
  </AppPage>
</template>
