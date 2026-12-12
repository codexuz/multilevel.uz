<script setup lang="ts">
/**
 * Prediction tests: our team's guesses at the next real exam, made from what recent sittings asked.
 * A premium collection, newest exam month first. Open to look at (and to Google); sitting one needs
 * Premium or the test opened with credits.
 */
definePageMeta({ guestLayout: true })

const { t, locale } = useI18n()
const { me, loggedIn } = useMe()

type Exam = 'IELTS' | 'MULTILEVEL'
interface PredictionTest { id: string, slug: string, title: string, description?: string | null, access: string, exam: string, module: string, mode: string, locked: boolean, sections: { skill: string, questions?: number, items?: number, durationSeconds?: number | null }[] }
interface Month { month: string, upcoming: boolean, tests: PredictionTest[] }

const route = useRoute()
const router = useRouter()
const exam = ref<Exam>(route.query.exam === 'IELTS' || route.query.exam === 'MULTILEVEL' ? route.query.exam : me.value?.exam === 'IELTS' ? 'IELTS' : 'MULTILEVEL')
watch(exam, v => router.replace({ query: { ...route.query, exam: v } }))

const { data, status } = await useFetch<{ premium: boolean, month: string, months: Month[] }>('/api/predictions', { query: { exam } })

const monthName = (m: string) => new Intl.DateTimeFormat(locale.value === 'uz' ? 'uz-Latn-UZ' : locale.value, { month: 'long', year: 'numeric' }).format(new Date(`${m}-15T00:00:00Z`))
const upcoming = computed(() => (data.value?.months ?? []).filter(m => m.upcoming))
const earlier = computed(() => (data.value?.months ?? []).filter(m => !m.upcoming))
const headline = computed(() => upcoming.value.at(-1)?.month ?? data.value?.month ?? '')
const count = computed(() => upcoming.value.reduce((n, m) => n + m.tests.length, 0))

useSeoMeta({
  title: () => t('predictions.seoTitle', { exam: exam.value === 'IELTS' ? 'IELTS' : 'Multilevel', month: headline.value ? monthName(headline.value) : '' }),
  description: () => t('predictions.seoDescription', { exam: exam.value === 'IELTS' ? 'IELTS' : 'Multilevel' })
})

const exams = computed(() => [
  { label: 'Multilevel', value: 'MULTILEVEL' },
  { label: 'IELTS', value: 'IELTS' }
])
</script>

<template>
  <AppPage
    :title="t('predictions.title')"
    icon="i-lucide-crown"
  >
    <div class="flex flex-col gap-8 max-w-5xl w-full">
      <!-- the collection -->
      <section class="relative isolate overflow-hidden rounded-3xl bg-brand-950 text-white px-5 sm:px-8 py-7 sm:py-9">
        <div
          class="absolute -right-24 -top-24 size-80 rounded-full bg-brand-500/30 blur-3xl -z-10"
          aria-hidden="true"
        />
        <div
          class="absolute -left-16 bottom-0 size-56 rounded-full bg-amber-400/15 blur-3xl -z-10"
          aria-hidden="true"
        />
        <div class="flex flex-col-reverse sm:flex-row sm:items-center gap-6">
          <div class="min-w-0 flex-1">
            <span class="inline-flex items-center gap-1.5 rounded-full bg-amber-300 text-amber-950 px-2.5 py-1 text-xs font-bold">
              <UIcon
                name="i-lucide-crown"
                class="size-3.5"
              />
              Premium
            </span>
            <h1 class="mt-3 text-3xl sm:text-4xl font-extrabold tracking-tight text-balance max-sm:pe-16">
              {{ t('predictions.heading', { month: headline ? monthName(headline) : '' }) }}
            </h1>
            <p class="mt-3 text-brand-100 max-w-xl text-pretty">
              {{ t('predictions.lead') }}
            </p>
            <div class="mt-5 flex flex-wrap items-center gap-3">
              <UTabs
                v-model="exam"
                :items="exams"
                :content="false"
                size="sm"
                color="neutral"
                :ui="{ list: 'bg-white/10', trigger: 'text-brand-100 data-[state=active]:text-highlighted' }"
              />
              <template v-if="!data?.premium">
                <UButton
                  :to="loggedIn ? '/tests?view=packs' : `/login?next=${encodeURIComponent(route.fullPath)}`"
                  icon="i-lucide-package"
                  :label="loggedIn ? t('paywall.packs') : t('predictions.signIn')"
                  class="bg-amber-300 text-amber-950 hover:bg-amber-200"
                />
                <UButton
                  v-if="loggedIn"
                  to="/earn"
                  icon="i-lucide-gift"
                  :label="t('paywall.earn')"
                  variant="ghost"
                  class="text-brand-100 hover:bg-white/10 hover:text-white"
                />
              </template>
              <span
                v-else
                class="inline-flex items-center gap-1.5 text-sm text-amber-200 font-medium"
              >
                <UIcon
                  name="i-lucide-lock-keyhole-open"
                  class="size-4"
                />
                {{ t('predictions.allOpen') }}
              </span>
            </div>
          </div>
          <MeeMascot
            mood="point"
            :size="168"
            eager
            class="-scale-x-100 drop-shadow-[0_12px_24px_rgb(0_0_0/0.35)] max-sm:absolute max-sm:-right-2 max-sm:-top-1 max-sm:size-24!"
          />
        </div>
      </section>

      <div
        v-if="status === 'pending' && !data"
        class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
      >
        <USkeleton
          v-for="i in 6"
          :key="i"
          class="h-44 rounded-xl"
        />
      </div>

      <template v-else>
        <section
          v-for="m in upcoming"
          :key="m.month"
          class="flex flex-col gap-3"
        >
          <div class="flex items-baseline gap-3">
            <h2 class="text-xl font-bold text-highlighted capitalize">
              {{ monthName(m.month) }}
            </h2>
            <span class="text-sm text-muted">{{ t('predictions.tests', { n: m.tests.length }, m.tests.length) }}</span>
          </div>
          <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div
              v-for="test in m.tests"
              :key="test.id"
              class="relative"
            >
              <TestCard :test="test" />
              <span
                v-if="test.locked"
                class="pointer-events-none absolute bottom-3 right-3 inline-flex items-center gap-1 rounded-full bg-black/35 backdrop-blur-sm px-2 py-1 text-[11px] font-semibold text-white"
              >
                <UIcon
                  name="i-lucide-lock-keyhole"
                  class="size-3"
                />
                {{ t('predictions.locked') }}
              </span>
            </div>
          </div>
        </section>

        <div
          v-if="!count"
          class="flex flex-col items-center text-center gap-2 rounded-2xl ring ring-default px-6 py-12"
        >
          <MeeMascot
            mood="think"
            :size="120"
          />
          <p class="font-semibold text-highlighted mt-1">
            {{ t('predictions.none') }}
          </p>
          <p class="text-sm text-muted max-w-sm">
            {{ t('predictions.noneText') }}
          </p>
        </div>

        <section
          v-if="earlier.length"
          class="flex flex-col gap-3"
        >
          <h2 class="text-lg font-semibold text-highlighted">
            {{ t('predictions.earlier') }}
          </h2>
          <div
            v-for="m in earlier"
            :key="m.month"
            class="flex flex-col gap-2"
          >
            <p class="text-sm font-medium text-muted capitalize">
              {{ monthName(m.month) }}
            </p>
            <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <TestCard
                v-for="test in m.tests"
                :key="test.id"
                :test="test"
              />
            </div>
          </div>
        </section>

        <p class="text-xs text-muted max-w-2xl flex items-start gap-1.5">
          <UIcon
            name="i-lucide-info"
            class="size-3.5 mt-0.5 shrink-0"
          />
          {{ t('predictions.honest') }}
        </p>
      </template>
    </div>
  </AppPage>
</template>
