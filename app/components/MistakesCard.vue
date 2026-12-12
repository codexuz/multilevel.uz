<script setup lang="ts">
import type { MistakeGroup, MistakeTab } from '#shared/utils/mistakes'

/** The mistakes notebook in brief, on My results: how many questions are still to put right. */
const { t } = useI18n()
const { data } = await useFetch<{ groups: MistakeGroup[], counts: Record<MistakeTab, number> }>('/api/me/mistakes', { lazy: true, server: false, key: 'mistakes-card' })
const open = computed(() => (data.value?.groups ?? []).reduce((n, g) => n + g.open.length, 0))
const first = computed(() => data.value?.groups.find(g => g.status === 'OPEN'))
</script>

<template>
  <section
    v-if="data && data.groups.length"
    class="flex items-center gap-3 sm:gap-4 rounded-xl ring ring-default bg-default px-4 py-3"
  >
    <MeeMascot
      :mood="open ? 'read' : 'cheer'"
      :size="64"
      class="shrink-0 -my-1"
    />
    <div class="min-w-0 flex-1">
      <p class="font-semibold text-highlighted">
        {{ t('mistakes.title') }}
      </p>
      <p class="text-sm text-muted">
        {{ open ? t('mistakes.cardOpen', { n: open }, open) : t('mistakes.cardClear') }}<span v-if="data.counts.SAVED"> · {{ t('mistakes.cardSaved', { n: data.counts.SAVED }, data.counts.SAVED) }}</span>
      </p>
    </div>
    <UButton
      v-if="first"
      :to="`/mistakes/${first.groupId}`"
      :label="t('mistakes.retry')"
      size="sm"
      class="max-sm:hidden"
    />
    <UButton
      to="/mistakes"
      :label="t('mistakes.open')"
      color="neutral"
      variant="soft"
      size="sm"
      trailing-icon="i-lucide-chevron-right"
    />
  </section>
</template>
