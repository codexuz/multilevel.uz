<script setup lang="ts">
/**
 * The free score calculators: Multilevel right answers to scaled scores and a CEFR level, and IELTS
 * right answers to bands with the overall band. Open to everyone (and to Google), on
 * /calculator/multilevel and /calculator/ielts. The tables are the ones the marking uses.
 */
definePageMeta({ guestLayout: true })

const { t } = useI18n()
const route = useRoute()
const { me } = useMe()

type Exam = 'IELTS' | 'MULTILEVEL'
const param = String(route.params.exam ?? '').toLowerCase()
if (param && param !== 'ielts' && param !== 'multilevel') throw createError({ statusCode: 404, message: 'Page not found', fatal: true })
const exam = computed<Exam>(() => param === 'ielts' ? 'IELTS' : param === 'multilevel' ? 'MULTILEVEL' : me.value?.exam === 'IELTS' ? 'IELTS' : 'MULTILEVEL')
const examName = computed(() => exam.value === 'IELTS' ? 'IELTS' : 'Multilevel')

useSeoMeta({
  title: () => t('calc.seoTitle', { exam: examName.value }),
  description: () => t(exam.value === 'IELTS' ? 'calc.seoIelts' : 'calc.seoMultilevel'),
  ogTitle: () => t('calc.seoTitle', { exam: examName.value })
})

// ─── Multilevel ──────────────────────────────────────────────────────────────────────────────
const ml = reactive({ listening: 22, reading: 20, writing: 50, speaking: 52 })
const mlListening = computed(() => multilevelScaled('LISTENING', ml.listening))
const mlReading = computed(() => multilevelScaled('READING', ml.reading))
const mlOverall = computed(() => multilevelOverall([mlListening.value, mlReading.value, ml.writing, ml.speaking]))
const mlLevel = computed(() => multilevelCefr(mlOverall.value))
const ML_STEPS = [['B1', 38], ['B2', 51], ['C1', 65]] as const
const nextMl = (score: number) => ML_STEPS.find(([, min]) => score < min) ?? null
function mlHint(skill: 'LISTENING' | 'READING', score: number) {
  const next = nextMl(score)
  if (!next) return t('calc.top')
  const need = answersFor(skill, next[1])
  return need == null ? null : t('calc.nextAt', { level: next[0], n: need })
}

// ─── IELTS ───────────────────────────────────────────────────────────────────────────────────
const ieltsModule = ref<'ACADEMIC' | 'GENERAL_TRAINING'>('ACADEMIC')
const ie = reactive({ listening: 30, reading: 28, writing: 6, speaking: 6.5 })
const ieListening = computed(() => rawToBand('LISTENING', ieltsModule.value, ie.listening))
const ieReading = computed(() => rawToBand('READING', ieltsModule.value, ie.reading))
const ieOverall = computed(() => overallBand([ieListening.value, ieReading.value, ie.writing, ie.speaking]))
function ieHint(skill: 'LISTENING' | 'READING', band: number) {
  if (band >= 9) return t('calc.top')
  const target = Math.floor(band) + (band % 1 ? 1 : 0.5)
  const need = ieltsAnswersFor(skill, ieltsModule.value, target)
  return need == null ? null : t('calc.bandAt', { band: fmtBand(target), n: need })
}

// ─── the result ──────────────────────────────────────────────────────────────────────────────
const overallText = computed(() => exam.value === 'IELTS' ? fmtBand(ieOverall.value) : fmtScore(mlOverall.value))
const level = computed(() => exam.value === 'IELTS' ? bandCefr(ieOverall.value) : mlLevel.value)
const mood = computed(() => {
  if (exam.value === 'IELTS') return (ieOverall.value ?? 0) >= 7 ? 'cheer' : (ieOverall.value ?? 0) >= 5.5 ? 'happy' : 'think'
  return (mlOverall.value ?? 0) >= 65 ? 'cheer' : (mlOverall.value ?? 0) >= 51 ? 'happy' : 'think'
})
const levelText = computed(() => level.value ? t(`calc.level.${level.value}`) : '')
const breakdown = computed(() => exam.value === 'IELTS'
  ? [
      { skill: 'LISTENING', value: ieListening.value, max: 9, text: fmtBand(ieListening.value) },
      { skill: 'READING', value: ieReading.value, max: 9, text: fmtBand(ieReading.value) },
      { skill: 'WRITING', value: ie.writing, max: 9, text: fmtBand(ie.writing) },
      { skill: 'SPEAKING', value: ie.speaking, max: 9, text: fmtBand(ie.speaking) }
    ]
  : [
      { skill: 'LISTENING', value: mlListening.value, max: 75, text: fmtScore(mlListening.value) },
      { skill: 'READING', value: mlReading.value, max: 75, text: fmtScore(mlReading.value) },
      { skill: 'WRITING', value: ml.writing, max: 75, text: fmtScore(ml.writing) },
      { skill: 'SPEAKING', value: ml.speaking, max: 75, text: fmtScore(ml.speaking) }
    ])
const SKILL_ICON: Record<string, string> = { LISTENING: 'i-lucide-headphones', READING: 'i-lucide-book-open', WRITING: 'i-lucide-pen-line', SPEAKING: 'i-lucide-mic' }

// ─── the tables, for reference ────────────────────────────────────────────────────────────────
const mlTable = computed(() => Array.from({ length: MULTILEVEL_QUESTIONS + 1 }, (_, n) => ({ n, listening: MULTILEVEL_LISTENING_SCALE[n]!, reading: MULTILEVEL_READING_SCALE[n]! })).reverse())
const ieTable = computed(() => [9, 8.5, 8, 7.5, 7, 6.5, 6, 5.5, 5, 4.5, 4].map(band => ({
  band,
  listening: ieltsAnswersFor('LISTENING', ieltsModule.value, band),
  reading: ieltsAnswersFor('READING', ieltsModule.value, band)
})))
const levelChip = (score: number) => multilevelCefr(score)

const faqs = computed(() => [1, 2, 3].map(n => ({ label: t(`calc.${exam.value === 'IELTS' ? 'ieltsFaq' : 'mlFaq'}.q${n}`), content: t(`calc.${exam.value === 'IELTS' ? 'ieltsFaq' : 'mlFaq'}.a${n}`) })))
</script>

<template>
  <AppPage
    :title="t('calc.title')"
    icon="i-lucide-calculator"
  >
    <div class="flex flex-col gap-8 max-w-5xl w-full">
      <header class="flex flex-col gap-4">
        <div class="flex flex-wrap items-center gap-2">
          <UButton
            v-for="e in (['MULTILEVEL', 'IELTS'] as const)"
            :key="e"
            :to="`/calculator/${e.toLowerCase()}`"
            :label="e === 'IELTS' ? 'IELTS' : 'Multilevel'"
            :color="exam === e ? 'primary' : 'neutral'"
            :variant="exam === e ? 'solid' : 'outline'"
            size="sm"
            class="rounded-full px-3.5"
          />
        </div>
        <div>
          <h1 class="text-3xl sm:text-4xl font-bold tracking-tight text-highlighted text-balance">
            {{ t('calc.heading', { exam: examName }) }}
          </h1>
          <p class="mt-2 text-muted max-w-2xl text-pretty">
            {{ exam === 'IELTS' ? t('calc.leadIelts') : t('calc.leadMultilevel') }}
          </p>
        </div>
      </header>

      <div class="grid gap-6 lg:grid-cols-[1fr_22rem] items-start">
        <!-- what you scored -->
        <section class="rounded-2xl ring ring-default bg-default p-5 sm:p-6">
          <div
            v-if="exam === 'IELTS'"
            class="flex flex-wrap items-center justify-between gap-3 pb-5 mb-1 border-b border-default"
          >
            <h2 class="font-semibold text-highlighted">
              {{ t('calc.yourAnswers') }}
            </h2>
            <UTabs
              v-model="ieltsModule"
              :items="[{ label: 'Academic', value: 'ACADEMIC' }, { label: 'General Training', value: 'GENERAL_TRAINING' }]"
              :content="false"
              size="xs"
            />
          </div>
          <h2
            v-else
            class="font-semibold text-highlighted pb-5 mb-1 border-b border-default"
          >
            {{ t('calc.yourAnswers') }}
          </h2>

          <div
            v-if="exam === 'IELTS'"
            class="divide-y divide-default pt-4"
          >
            <CalculatorRow
              v-model="ie.listening"
              :label="skillLabel('LISTENING')"
              :icon="SKILL_ICON.LISTENING!"
              :max="40"
              :unit="t('calc.outOf', { n: 40 })"
              :result="fmtBand(ieListening)"
              :result-color="bandColor(ieListening)"
              :hint="ieHint('LISTENING', ieListening)"
            />
            <CalculatorRow
              v-model="ie.reading"
              :label="skillLabel('READING')"
              :icon="SKILL_ICON.READING!"
              :max="40"
              :unit="t('calc.outOf', { n: 40 })"
              :result="fmtBand(ieReading)"
              :result-color="bandColor(ieReading)"
              :hint="ieHint('READING', ieReading)"
            />
            <CalculatorRow
              v-model="ie.writing"
              :label="skillLabel('WRITING')"
              :icon="SKILL_ICON.WRITING!"
              :max="9"
              :step="0.5"
              :unit="t('calc.band')"
              :result="fmtBand(ie.writing)"
              :result-color="bandColor(ie.writing)"
            />
            <CalculatorRow
              v-model="ie.speaking"
              :label="skillLabel('SPEAKING')"
              :icon="SKILL_ICON.SPEAKING!"
              :max="9"
              :step="0.5"
              :unit="t('calc.band')"
              :result="fmtBand(ie.speaking)"
              :result-color="bandColor(ie.speaking)"
            />
          </div>
          <div
            v-else
            class="divide-y divide-default pt-4"
          >
            <CalculatorRow
              v-model="ml.listening"
              :label="skillLabel('LISTENING')"
              :icon="SKILL_ICON.LISTENING!"
              :max="MULTILEVEL_QUESTIONS"
              :unit="t('calc.outOf', { n: MULTILEVEL_QUESTIONS })"
              :result="fmtScore(mlListening)"
              :result-color="scoreColor(mlListening)"
              :hint="mlHint('LISTENING', mlListening)"
            />
            <CalculatorRow
              v-model="ml.reading"
              :label="skillLabel('READING')"
              :icon="SKILL_ICON.READING!"
              :max="MULTILEVEL_QUESTIONS"
              :unit="t('calc.outOf', { n: MULTILEVEL_QUESTIONS })"
              :result="fmtScore(mlReading)"
              :result-color="scoreColor(mlReading)"
              :hint="mlHint('READING', mlReading)"
            />
            <CalculatorRow
              v-model="ml.writing"
              :label="skillLabel('WRITING')"
              :icon="SKILL_ICON.WRITING!"
              :max="75"
              :unit="t('calc.score75')"
              :result="fmtScore(ml.writing)"
              :result-color="scoreColor(ml.writing)"
            />
            <CalculatorRow
              v-model="ml.speaking"
              :label="skillLabel('SPEAKING')"
              :icon="SKILL_ICON.SPEAKING!"
              :max="75"
              :unit="t('calc.score75')"
              :result="fmtScore(ml.speaking)"
              :result-color="scoreColor(ml.speaking)"
            />
          </div>
          <!-- on a phone the result is further down: its headline stays in sight while the sliders move -->
          <div class="lg:hidden sticky bottom-3 z-10 mt-4 -mx-2 flex items-center gap-3 rounded-xl bg-brand-950 text-white px-4 py-2.5 shadow-lg">
            <span class="text-sm text-white/70">{{ exam === 'IELTS' ? t('calc.overallBand') : t('calc.overallScore') }}</span>
            <span class="text-xl font-bold tabular-nums">{{ overallText }}</span>
            <span
              v-if="level"
              class="ms-auto rounded-md bg-amber-300 text-amber-950 px-2 py-0.5 text-sm font-bold"
            >{{ level }}</span>
          </div>
        </section>

        <!-- the result -->
        <aside class="lg:sticky lg:top-6 flex flex-col gap-4">
          <div class="relative isolate overflow-hidden rounded-2xl bg-brand-950 text-white p-5 sm:p-6">
            <div
              class="absolute -right-16 -top-16 size-56 rounded-full bg-brand-500/35 blur-3xl -z-10"
              aria-hidden="true"
            />
            <div class="flex items-start justify-between gap-3">
              <div>
                <p class="text-sm text-white/70">
                  {{ exam === 'IELTS' ? t('calc.overallBand') : t('calc.overallScore') }}
                </p>
                <p
                  class="mt-1 text-6xl font-bold tabular-nums tracking-tight"
                  aria-live="polite"
                >
                  {{ overallText }}<span
                    v-if="exam !== 'IELTS'"
                    class="text-2xl text-white/50 font-semibold"
                  > / 75</span>
                </p>
              </div>
              <MeeMascot
                :mood="mood"
                :size="84"
                class="-me-2 -mt-1"
              />
            </div>
            <div
              v-if="level"
              class="mt-3 flex items-center gap-2"
            >
              <span class="rounded-md bg-amber-300 text-amber-950 px-2 py-0.5 text-sm font-bold">{{ level }}</span>
              <span class="text-sm text-white/80">{{ levelText }}</span>
            </div>
            <ul class="mt-5 flex flex-col gap-2.5">
              <li
                v-for="b in breakdown"
                :key="b.skill"
                class="flex items-center gap-2.5 text-sm"
              >
                <UIcon
                  :name="SKILL_ICON[b.skill]!"
                  class="size-4 text-white/60 shrink-0"
                />
                <span class="w-20 shrink-0 text-white/80">{{ skillLabel(b.skill) }}</span>
                <span class="flex-1 h-1.5 rounded-full bg-white/15 overflow-hidden">
                  <span
                    class="block h-full rounded-full bg-white transition-[width] duration-300"
                    :style="{ width: `${Math.round((b.value / b.max) * 100)}%` }"
                  />
                </span>
                <span class="w-8 text-end font-semibold tabular-nums">{{ b.text }}</span>
              </li>
            </ul>
            <p class="mt-5 text-xs text-white/55">
              {{ exam === 'IELTS' ? t('calc.noteIelts') : t('calc.noteMultilevel') }}
            </p>
          </div>
          <div class="rounded-2xl ring ring-default bg-default p-5">
            <p class="font-semibold text-highlighted">
              {{ t('calc.ctaTitle') }}
            </p>
            <p class="mt-1 text-sm text-muted">
              {{ t('calc.ctaText') }}
            </p>
            <UButton
              :to="`/tests?exam=${exam}`"
              :label="t('calc.cta')"
              trailing-icon="i-lucide-arrow-right"
              class="mt-3"
              block
            />
          </div>
        </aside>
      </div>

      <!-- the tables -->
      <section class="flex flex-col gap-3">
        <h2 class="text-xl font-bold text-highlighted">
          {{ exam === 'IELTS' ? t('calc.tableIelts', { module: ieltsModule === 'ACADEMIC' ? t('exam.academic') : t('exam.general') }) : t('calc.tableMultilevel') }}
        </h2>
        <p class="text-sm text-muted max-w-2xl">
          {{ exam === 'IELTS' ? t('calc.tableIeltsLead') : t('calc.tableMultilevelLead') }}
        </p>
        <div class="rounded-2xl ring ring-default overflow-hidden">
          <div class="max-h-[28rem] overflow-y-auto">
            <table
              v-if="exam === 'IELTS'"
              class="w-full text-sm"
            >
              <thead class="sticky top-0 bg-elevated text-muted text-xs">
                <tr>
                  <th class="text-start font-medium px-4 py-2.5">
                    {{ t('calc.band') }}
                  </th>
                  <th class="text-start font-medium px-4 py-2.5">
                    {{ skillLabel('LISTENING') }}
                  </th>
                  <th class="text-start font-medium px-4 py-2.5">
                    {{ skillLabel('READING') }}
                  </th>
                  <th class="text-start font-medium px-4 py-2.5">
                    CEFR
                  </th>
                </tr>
              </thead>
              <tbody class="divide-y divide-default">
                <tr
                  v-for="r in ieTable"
                  :key="r.band"
                >
                  <td class="px-4 py-2 font-semibold tabular-nums text-highlighted">
                    {{ fmtBand(r.band) }}
                  </td>
                  <td class="px-4 py-2 tabular-nums">
                    {{ t('calc.fromN', { n: r.listening }) }}
                  </td>
                  <td class="px-4 py-2 tabular-nums">
                    {{ t('calc.fromN', { n: r.reading }) }}
                  </td>
                  <td class="px-4 py-2 text-muted">
                    {{ bandCefr(r.band) }}
                  </td>
                </tr>
              </tbody>
            </table>
            <table
              v-else
              class="w-full text-sm"
            >
              <thead class="sticky top-0 bg-elevated text-muted text-xs">
                <tr>
                  <th class="text-start font-medium px-4 py-2.5">
                    {{ t('calc.rightAnswers') }}
                  </th>
                  <th class="text-start font-medium px-4 py-2.5">
                    {{ skillLabel('LISTENING') }}
                  </th>
                  <th class="text-start font-medium px-4 py-2.5">
                    {{ skillLabel('READING') }}
                  </th>
                </tr>
              </thead>
              <tbody class="divide-y divide-default">
                <tr
                  v-for="r in mlTable"
                  :key="r.n"
                  :class="r.n === ml.listening || r.n === ml.reading ? 'bg-primary/5' : ''"
                >
                  <td class="px-4 py-2 font-semibold tabular-nums text-highlighted">
                    {{ r.n }}
                  </td>
                  <td class="px-4 py-2 tabular-nums">
                    {{ r.listening }} <span class="text-xs text-muted">· {{ levelChip(r.listening) }}</span>
                  </td>
                  <td class="px-4 py-2 tabular-nums">
                    {{ r.reading }} <span class="text-xs text-muted">· {{ levelChip(r.reading) }}</span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <!-- questions -->
      <section class="flex flex-col gap-3">
        <h2 class="text-xl font-bold text-highlighted">
          {{ t('calc.faqTitle') }}
        </h2>
        <UAccordion
          :items="faqs"
          :ui="{ label: 'text-base font-semibold', body: 'text-muted text-pretty' }"
        />
      </section>
    </div>
  </AppPage>
</template>
