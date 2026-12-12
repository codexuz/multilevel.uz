<script setup lang="ts">
/**
 * The landing page's results: learners' result posters and certificates in two rows drifting past
 * in opposite directions (admin/results), and numbers counted live from the site. A number is shown
 * only once it means something; with neither posters nor numbers the section stays away.
 */
interface Story { id: string, name: string, photoUrl: string | null, avatarUrl: string | null, exam: string, before: string | null, after: string, period: string | null, quote: string | null }
interface Results { learners: number, sections: number, gains: { exam: 'IELTS' | 'MULTILEVEL', avg: number, people: number }[], stories: Story[] }

const { t, locale } = useI18n()
const { data } = await useFetch<Results>('/api/public/results', { query: { locale }, key: 'landing-results' })

/** Below these the numbers say more about a new site than about results. */
const stats = computed(() => {
  const d = data.value
  if (!d) return []
  const out: { n: string, l: string }[] = []
  const nf = new Intl.NumberFormat(locale.value === 'uz' ? 'uz-Latn-UZ' : locale.value)
  if (d.learners >= 100) out.push({ n: nf.format(d.learners), l: t('results.learners') })
  if (d.sections >= 300) out.push({ n: nf.format(d.sections), l: t('results.sections') })
  for (const g of d.gains) out.push({ n: g.exam === 'IELTS' ? `+${g.avg.toFixed(1)}` : `+${g.avg}`, l: t(g.exam === 'IELTS' ? 'results.gainIelts' : 'results.gainMultilevel') })
  return out
})

/** One row, or two drifting in opposite directions once there are enough. */
const rows = computed(() => {
  const all = (data.value?.stories ?? []).filter(s => s.photoUrl)
  if (!all.length) return []
  const split = all.length >= 6 ? [all.filter((_, i) => i % 2 === 0), all.filter((_, i) => i % 2 === 1)] : [all]
  // UMarquee repeats a row's content; a short row needs more copies to fill a wide screen.
  return split.map(items => ({ items, repeat: Math.max(2, Math.ceil(10 / items.length)), seconds: Math.max(30, items.length * 7) }))
})
/** Learners' own words, as cards in two rows (the stories that have a quote). */
const quotes = computed(() => {
  const all = (data.value?.stories ?? []).filter(s => s.quote)
  if (!all.length) return []
  const split = all.length >= 6 ? [all.filter((_, i) => i % 2 === 0), all.filter((_, i) => i % 2 === 1)] : [all, [...all].reverse()]
  return split.map(items => ({ items, repeat: Math.max(2, Math.ceil(10 / items.length)), seconds: Math.max(40, items.length * 10) }))
})
const userOf = (s: Story) => ({
  name: s.name,
  description: [s.exam === 'IELTS' ? 'IELTS' : 'Multilevel', s.period].filter(Boolean).join(' · '),
  avatar: { src: s.avatarUrl ?? undefined, alt: s.name, loading: 'lazy' as const }
})
const show = computed(() => rows.value.length > 0 || quotes.value.length > 0 || stats.value.length > 0)

const open = ref<Story | null>(null)
const alt = (s: Story) => `${s.name}, ${s.exam === 'IELTS' ? 'IELTS' : 'Multilevel'}`
</script>

<template>
  <section
    v-if="show"
    class="flex flex-col gap-10"
  >
    <div class="mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row sm:items-end gap-6">
      <div class="flex-1 min-w-0">
        <p class="text-sm font-semibold text-primary">
          {{ t('results.kicker') }}
        </p>
        <h2 class="mt-2 text-3xl sm:text-[2.6rem] leading-tight font-bold text-highlighted text-balance max-w-2xl">
          {{ t('results.title') }}
        </h2>
        <p class="mt-3 text-muted max-w-xl text-pretty">
          {{ t('results.lead') }}
        </p>
      </div>
      <dl
        v-if="stats.length"
        class="grid grid-cols-2 sm:flex gap-x-8 gap-y-4 shrink-0"
      >
        <div
          v-for="s in stats"
          :key="s.l"
        >
          <dt class="sr-only">
            {{ s.l }}
          </dt>
          <dd class="text-3xl font-bold tabular-nums text-highlighted">
            {{ s.n }}
          </dd>
          <dd class="text-xs text-muted max-w-36">
            {{ s.l }}
          </dd>
        </div>
      </dl>
    </div>

    <div
      v-if="rows.length"
      class="flex flex-col gap-4"
    >
      <UMarquee
        v-for="(row, r) in rows"
        :key="r"
        :reverse="r % 2 === 1"
        pause-on-hover
        :repeat="row.repeat"
        :ui="{ root: '[--gap:--spacing(4)] before:w-16 sm:before:w-40 after:w-16 sm:after:w-40', content: 'w-auto py-2' }"
        :style="{ '--duration': `${row.seconds}s` }"
      >
        <button
          v-for="s in row.items"
          :key="s.id"
          type="button"
          class="block shrink-0 w-48 sm:w-60 aspect-[3/4] rounded-2xl overflow-hidden ring ring-default bg-elevated shadow-sm transition duration-300 hover:-translate-y-1 hover:shadow-xl focus-visible:outline-2 focus-visible:outline-primary"
          :aria-label="alt(s)"
          @click="open = s"
        >
          <img
            :src="s.photoUrl!"
            :alt="alt(s)"
            class="size-full object-cover"
            loading="lazy"
            decoding="async"
            draggable="false"
          >
        </button>
      </UMarquee>
    </div>

    <div
      v-if="quotes.length"
      class="flex flex-col gap-4"
    >
      <UMarquee
        v-for="(row, r) in quotes"
        :key="r"
        :reverse="r % 2 === 1"
        pause-on-hover
        :repeat="row.repeat"
        :ui="{ root: '[--gap:--spacing(4)] before:w-16 sm:before:w-40 after:w-16 sm:after:w-40', content: 'w-auto py-1 items-stretch' }"
        :style="{ '--duration': `${row.seconds}s` }"
      >
        <UPageCard
          v-for="s in row.items"
          :key="s.id"
          variant="subtle"
          :description="s.quote!"
          :ui="{ description: 'before:content-[open-quote] after:content-[close-quote] line-clamp-4 text-pretty' }"
          class="w-72 shrink-0"
        >
          <template #footer>
            <UUser
              v-bind="userOf(s)"
              size="lg"
              :ui="{ description: 'line-clamp-1' }"
            />
          </template>
        </UPageCard>
      </UMarquee>
    </div>

    <UModal
      :open="!!open"
      :title="open?.name"
      :ui="{ content: 'max-w-md' }"
      @update:open="v => !v && (open = null)"
    >
      <template #body>
        <div
          v-if="open"
          class="flex flex-col gap-4"
        >
          <img
            v-if="open.photoUrl"
            :src="open.photoUrl"
            :alt="alt(open)"
            class="w-full rounded-xl"
          >
          <p
            v-if="open.quote"
            class="text-toned italic text-pretty"
          >
            “{{ open.quote }}”
          </p>
          <UButton
            to="/tests"
            :label="t('results.cta')"
            trailing-icon="i-lucide-arrow-right"
            block
          />
        </div>
      </template>
    </UModal>
  </section>
</template>
