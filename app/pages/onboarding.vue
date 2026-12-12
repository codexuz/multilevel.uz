<script setup lang="ts">
import type { PlanItem } from '#shared/utils/daily-plan'
import { PLACEMENT, placementLevel } from '#shared/utils/placement'

/**
 * Onboarding, on a page of its own (layouts/onboarding.vue), the way learning apps run it: one
 * question at a time, large choices, the progress on top and Continue at the bottom. The exam comes
 * first, since the user then only sees that exam's tests and scores; then their level (with what it
 * means, or a quick check of ten questions to find it: shared/utils/placement.ts), how long they
 * have learnt, and their goal (an IELTS band, or a Multilevel level and score). The answers are saved
 * there, and the next step shows the daily plan they make (shared/utils/daily-plan.ts); the last asks
 * to send notifications: the browser's, and the Telegram bot's. Anyone signed in without an exam is
 * sent here.
 *
 * It opens on who they are: a student goes on as above; a teacher picks the exam they teach and
 * names their first class, which is made and opened (My classes, /classes).
 */
definePageMeta({ layout: 'onboarding' })
const { t } = useI18n()
const route = useRoute()
const { me, refresh } = useMe()
const toast = useToast()
useSeoMeta({ title: () => t('onboarding.title'), robots: 'noindex' })

// A brand-new account may be a second one: offer to bring in the account made the other way.
const telegram = useTelegramLogin()
const otherWay = computed<'google' | 'telegram' | null>(() => {
  if (me.value?.email && !me.value.telegram && telegram.available.value) return 'telegram'
  if (me.value?.telegram && !me.value.email && telegram.providers.value?.google) return 'google'
  return null
})
async function connectOther() {
  if (otherWay.value === 'google') return connectGoogle('/onboarding')
  if (await telegram.start()) await refresh()
}

const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1']
const DURATIONS = computed(() => [
  { value: '<6m', label: t('onboarding.d6m'), icon: 'i-lucide-sprout' },
  { value: '6-12m', label: t('onboarding.d12m'), icon: 'i-lucide-leaf' },
  { value: '1-2y', label: t('onboarding.d2y'), icon: 'i-lucide-book-open-check' },
  { value: '2y+', label: t('onboarding.dMore'), icon: 'i-lucide-graduation-cap' }
])
const BANDS = [5.5, 6, 6.5, 7, 7.5, 8]
const TARGET_LEVELS = [{ value: 'B1', score: 38 }, { value: 'B2', score: 51 }, { value: 'C1', score: 65 }]

const { setExam } = useExam()
const exam = ref<Exam | null>(me.value?.exam ?? null)
const currentLevel = ref<string | null>(me.value?.currentLevel ?? null)
/** Taking the placement check rather than choosing a level. */
const placing = ref(false)
const answers = ref<(number | null)[]>([])
const question = computed(() => PLACEMENT[answers.value.length] ?? null)
const placed = computed(() => (answers.value.length === PLACEMENT.length ? placementLevel(answers.value) : null))
watch(placed, (l) => {
  if (l) currentLevel.value = l
})
function answer(i: number | null) {
  if (question.value) answers.value = [...answers.value, i]
}
function retake() {
  answers.value = []
  currentLevel.value = null
}
const learningDuration = ref<string | null>(me.value?.learningDuration ?? null)
const targetLevel = ref<string | null>(me.value?.targetLevel ?? null)
const targetScore = ref<number | null>(me.value?.targetScore ?? null)
const targetBand = ref<number | null>(me.value?.targetBand ?? null)

// Coming from the teachers' page (/teach → My classes), they are a teacher already.
const nextPath = typeof route.query.next === 'string' ? route.query.next : ''
const who = ref<'student' | 'teacher' | null>(nextPath.startsWith('/teach') || nextPath.startsWith('/classes') ? 'teacher' : null)
const className = ref('')

type StepKey = 'who' | 'exam' | 'level' | 'placement' | 'duration' | 'goal' | 'plan' | 'notify' | 'class'
const STEPS = computed<StepKey[]>(() => (who.value === 'teacher'
  ? ['who', 'exam', 'class']
  : ['who', 'exam', 'level', ...(placing.value ? ['placement' as const] : []), 'duration', 'goal', 'plan', 'notify']))
const stepIndex = ref(0)
const step = computed(() => STEPS.value[stepIndex.value]!)
const progress = computed(() => ((stepIndex.value + 1) / STEPS.value.length) * 100)
const teacher = computed(() => who.value === 'teacher')
const title = computed(() => ({
  who: t('onboarding.whoTitle'),
  class: t('onboarding.classTitle'),
  exam: teacher.value ? t('onboarding.sExamTitleTeacher') : t('onboarding.sExamTitle'),
  level: t('onboarding.s1Title'),
  placement: placed.value ? t('onboarding.placeResult', { level: placed.value }) : t('onboarding.placeTitle'),
  plan: t('onboarding.planTitle'),
  duration: t('onboarding.s2Title'),
  goal: exam.value === 'IELTS' ? t('onboarding.sBandTitle') : t('onboarding.s3Title'),
  notify: t('onboarding.notifyTitle')
})[step.value])
const lead = computed(() => ({
  who: t('onboarding.whoText'),
  class: t('onboarding.classText'),
  exam: teacher.value ? t('onboarding.sExamTextTeacher') : t('onboarding.sExamText'),
  level: t('onboarding.s1Text'),
  placement: placed.value ? t(`onboarding.can.${placed.value}`) : t('onboarding.placeText'),
  plan: plan.value ? t('onboarding.planText', { n: plan.value.minutes }, plan.value.minutes) : t('onboarding.planLoading'),
  duration: t('onboarding.s2Text'),
  goal: exam.value === 'IELTS' ? t('onboarding.sBandText') : t('onboarding.goalText'),
  notify: t('onboarding.notifyText')
})[step.value])

const goalChosen = computed(() => (exam.value === 'IELTS' ? targetBand.value != null : !!targetLevel.value || targetScore.value != null))
const canContinue = computed(() => ({
  who: !!who.value,
  class: true,
  exam: !!exam.value,
  level: !!currentLevel.value || placing.value,
  placement: !!placed.value,
  plan: true,
  duration: !!learningDuration.value,
  goal: goalChosen.value,
  notify: true
})[step.value])

const saving = ref(false)
/** Saves the answers (before the notifications step), so leaving there loses nothing. */
async function save() {
  saving.value = true
  try {
    await $fetch('/api/me/onboarding', {
      method: 'POST',
      body: {
        exam: exam.value,
        currentLevel: currentLevel.value,
        learningDuration: learningDuration.value,
        targetLevel: exam.value === 'IELTS' ? null : targetLevel.value,
        targetScore: exam.value === 'IELTS' ? null : targetScore.value,
        targetBand: exam.value === 'IELTS' ? targetBand.value : null
      }
    })
    if (exam.value) await setExam(exam.value)
    await refresh()
    return true
  } catch {
    toast.add({ title: t('common.notSaved'), color: 'error' })
    return false
  } finally {
    saving.value = false
  }
}

/** A teacher's answers: the exam they teach, then their first class (made, and opened). */
async function startClass() {
  if (!(await save())) return
  saving.value = true
  try {
    const res = await $fetch<{ id: string }>('/api/classes', { method: 'POST', body: { name: className.value.trim() || t('onboarding.classDefault') } })
    await refresh()
    return navigateTo(`/classes/${res.id}?welcome=1`)
  } catch (e) {
    toast.add({ title: t('centre.notCreated'), description: errorMessage(e), color: 'error' })
  } finally {
    saving.value = false
  }
}

async function next() {
  if (!canContinue.value || saving.value) return
  if (step.value === 'class') return startClass()
  if (step.value === 'goal' && !(await save())) return
  if (step.value === 'notify') return finish()
  stepIndex.value += 1
  if (step.value === 'plan') loadPlan()
}

// ─── The daily plan their answers make ───
const plan = ref<{ items: PlanItem[], minutes: number } | null>(null)
const planExam = ref<string | null>(null)
const planFailed = ref(false)
const planTask = usePlanTask()
async function loadPlan() {
  planFailed.value = false
  try {
    const res = await $fetch<{ exam: { exam: string } | null, plan: { items: PlanItem[], minutes: number } | null }>('/api/me/today')
    plan.value = res.plan
    planExam.value = res.exam?.exam ?? null
    if (!res.plan) planFailed.value = true
  } catch {
    planFailed.value = true
  }
}
function back() {
  if (stepIndex.value > 0 && step.value !== 'notify') stepIndex.value -= 1
}
function finish() {
  return navigateTo(landingFor(me.value?.role, typeof route.query.next === 'string' ? route.query.next : null))
}

// ─── Notifications: the browser's, and the Telegram bot's ───
type PushState = 'unsupported' | 'default' | 'granted' | 'denied'
const push = ref<PushState>('default')
const asking = ref(false)
onMounted(() => {
  push.value = 'Notification' in window ? Notification.permission as PushState : 'unsupported'
})
const fcm = useFcm()
async function allowPush() {
  asking.value = true
  try {
    // Registers this device for messages when push is set up; asks the browser either way.
    await fcm.enable()
    if ('Notification' in window && Notification.permission === 'default') await Notification.requestPermission()
    push.value = 'Notification' in window ? Notification.permission as PushState : 'unsupported'
  } finally {
    asking.value = false
  }
}
const { data: providers } = useFetch<{ telegram: { botId: string } | null }>('/api/auth/providers', { key: 'auth-providers' })
const botOffered = computed(() => !!providers.value?.telegram && !me.value?.telegramBot)
const botOpened = ref(false)
async function openBot() {
  const link = await $fetch<{ url: string }>('/api/telegram/link').catch(() => null)
  if (!link) return toast.add({ title: t('onboarding.botUnavailable'), color: 'warning' })
  window.open(link.url, '_blank', 'noopener')
  botOpened.value = true
}
</script>

<template>
  <div class="flex-1 flex flex-col">
    <!-- Progress -->
    <div class="mx-auto w-full max-w-3xl px-4 sm:px-6 pt-2 flex items-center gap-3">
      <UButton
        v-if="stepIndex > 0 && step !== 'notify'"
        icon="i-lucide-arrow-left"
        color="neutral"
        variant="ghost"
        :aria-label="t('common.back')"
        @click="back"
      />
      <UProgress
        :model-value="progress"
        color="primary"
        size="lg"
        class="flex-1"
      />
      <span class="text-sm font-medium text-muted tabular-nums">{{ stepIndex + 1 }}/{{ STEPS.length }}</span>
    </div>

    <div class="mx-auto w-full max-w-3xl px-4 sm:px-6 flex-1 flex flex-col pt-8 sm:pt-12 pb-32">
      <UAlert
        v-if="otherWay && stepIndex === 0"
        color="neutral"
        variant="subtle"
        icon="i-lucide-combine"
        :title="t('onboarding.usedBefore', { way: otherWay === 'google' ? 'Google' : 'Telegram' })"
        :description="t('onboarding.usedBeforeText')"
        :actions="[{ label: t('onboarding.connect', { way: otherWay === 'google' ? 'Google' : 'Telegram' }), color: 'neutral', variant: 'outline', loading: telegram.busy.value, onClick: connectOther }]"
        class="mb-8"
      />

      <Transition
        mode="out-in"
        enter-active-class="transition duration-200 ease-out"
        enter-from-class="opacity-0 translate-y-2"
        leave-active-class="transition duration-150 ease-in"
        leave-to-class="opacity-0 -translate-y-2"
      >
        <section
          :key="step"
          class="flex flex-col gap-8"
        >
          <div class="flex flex-col gap-2 text-center items-center">
            <h1 class="text-2xl sm:text-4xl font-bold text-highlighted text-balance">
              {{ title }}
            </h1>
            <p class="text-muted sm:text-lg max-w-xl text-pretty">
              {{ lead }}
            </p>
          </div>

          <!-- Who they are -->
          <div
            v-if="step === 'who'"
            class="grid sm:grid-cols-2 gap-4"
          >
            <button
              v-for="w in ([
                { value: 'student', icon: 'i-lucide-graduation-cap', label: t('onboarding.whoStudent'), text: t('onboarding.whoStudentText') },
                { value: 'teacher', icon: 'i-lucide-presentation', label: t('onboarding.whoTeacher'), text: t('onboarding.whoTeacherText') }
              ] as const)"
              :key="w.value"
              type="button"
              :aria-pressed="who === w.value"
              :data-testid="`who-${w.value}`"
              class="relative flex flex-col items-start gap-3 rounded-2xl p-6 text-left bg-default ring-2 transition focus-visible:outline-3 focus-visible:outline-primary/40"
              :class="who === w.value ? 'ring-primary shadow-lg shadow-primary-500/15' : 'ring-default hover:ring-primary/40'"
              @click="who = w.value"
            >
              <UIcon
                v-if="who === w.value"
                name="i-lucide-circle-check"
                class="absolute top-4 right-4 size-6 text-primary"
              />
              <div class="size-12 rounded-2xl bg-primary/10 text-primary grid place-items-center">
                <UIcon
                  :name="w.icon"
                  class="size-6"
                />
              </div>
              <span class="text-xl font-bold text-highlighted">{{ w.label }}</span>
              <span class="text-sm text-muted">{{ w.text }}</span>
            </button>
          </div>

          <!-- A teacher's first class -->
          <div
            v-else-if="step === 'class'"
            class="flex flex-col gap-4 max-w-md w-full mx-auto"
          >
            <UFormField :label="t('onboarding.className')">
              <UInput
                v-model="className"
                :placeholder="t('centre.namePlaceholder')"
                size="xl"
                class="w-full"
                autofocus
                data-testid="class-name"
                @keydown.enter.prevent="next"
              />
            </UFormField>
            <ul class="flex flex-col gap-2 text-sm text-toned">
              <li
                v-for="n in 3"
                :key="n"
                class="flex gap-2"
              >
                <UIcon
                  name="i-lucide-check"
                  class="size-4 mt-0.5 shrink-0 text-success"
                />{{ t(`onboarding.classPoint${n}`) }}
              </li>
            </ul>
          </div>

          <!-- The exam -->
          <div
            v-else-if="step === 'exam'"
            class="grid sm:grid-cols-2 gap-4"
          >
            <button
              v-for="e in (['IELTS', 'MULTILEVEL'] as const)"
              :key="e"
              type="button"
              :aria-pressed="exam === e"
              class="relative flex flex-col items-start gap-3 rounded-2xl p-6 text-left bg-default ring-2 transition focus-visible:outline-3 focus-visible:outline-primary/40"
              :class="exam === e ? 'ring-primary shadow-lg shadow-primary-500/15' : 'ring-default hover:ring-primary/40'"
              @click="exam = e"
            >
              <UIcon
                v-if="exam === e"
                name="i-lucide-circle-check"
                class="absolute top-4 right-4 size-6 text-primary"
              />
              <div class="size-12 rounded-2xl bg-primary/10 text-primary grid place-items-center">
                <UIcon
                  :name="e === 'IELTS' ? 'i-lucide-globe-2' : 'i-lucide-flag'"
                  class="size-6"
                />
              </div>
              <span class="text-xl font-bold text-highlighted">{{ e === 'IELTS' ? 'IELTS' : 'Multilevel' }}</span>
              <span class="text-sm text-muted">{{ e === 'IELTS' ? t('onboarding.ieltsText') : t('onboarding.multilevelText') }}</span>
            </button>
          </div>

          <!-- Their level, with what each means, or the quick check to find it -->
          <div
            v-else-if="step === 'level'"
            class="flex flex-col gap-3"
          >
            <button
              v-for="level in LEVELS"
              :key="level"
              type="button"
              :aria-pressed="currentLevel === level && !placing"
              class="flex items-center gap-4 rounded-2xl p-4 text-left bg-default ring-2 transition focus-visible:outline-3 focus-visible:outline-primary/40"
              :class="currentLevel === level && !placing ? 'ring-primary' : 'ring-default hover:ring-primary/40'"
              @click="() => { currentLevel = level; placing = false }"
            >
              <span
                class="size-12 shrink-0 rounded-xl grid place-items-center text-lg font-bold"
                :class="currentLevel === level && !placing ? 'bg-primary text-inverted' : 'bg-elevated text-highlighted'"
              >{{ level }}</span>
              <span class="text-toned">{{ t(`onboarding.can.${level}`) }}</span>
            </button>
            <button
              type="button"
              :aria-pressed="placing"
              data-testid="place-offer"
              class="flex items-center gap-4 rounded-2xl p-4 text-left bg-default ring-2 transition focus-visible:outline-3 focus-visible:outline-primary/40"
              :class="placing ? 'ring-primary' : 'ring-default hover:ring-primary/40'"
              @click="() => { placing = true; currentLevel = placed }"
            >
              <span
                class="size-12 shrink-0 rounded-xl grid place-items-center"
                :class="placing ? 'bg-primary text-inverted' : 'bg-primary/10 text-primary'"
              >
                <UIcon
                  name="i-lucide-list-checks"
                  class="size-6"
                />
              </span>
              <span class="min-w-0">
                <span class="block font-semibold text-highlighted">{{ t('onboarding.placeOffer') }}</span>
                <span class="block text-sm text-muted">{{ t('onboarding.placeOfferText', { n: PLACEMENT.length }) }}</span>
              </span>
            </button>
          </div>

          <!-- The placement check: one question at a time, then the level it shows -->
          <div
            v-else-if="step === 'placement'"
            class="flex flex-col gap-6 max-w-xl w-full mx-auto"
            data-testid="placement"
          >
            <template v-if="question">
              <div class="flex items-center gap-3">
                <div
                  class="flex-1 grid gap-1"
                  :style="{ gridTemplateColumns: `repeat(${PLACEMENT.length}, minmax(0, 1fr))` }"
                  aria-hidden="true"
                >
                  <span
                    v-for="(q, i) in PLACEMENT"
                    :key="i"
                    class="h-1.5 rounded-full"
                    :class="i < answers.length ? 'bg-primary' : 'bg-accented'"
                  />
                </div>
                <span class="text-sm font-bold text-muted tabular-nums">{{ t('onboarding.placeOf', { n: answers.length + 1, of: PLACEMENT.length }) }}</span>
              </div>
              <p
                class="text-xl sm:text-2xl font-bold text-highlighted text-center text-balance leading-relaxed"
                lang="en"
                data-testid="place-prompt"
              >
                <template
                  v-for="(bit, i) in question.prompt.split('___')"
                  :key="i"
                >
                  <span
                    v-if="i"
                    class="inline-block min-w-20 mx-1 border-b-3 border-primary/60 align-baseline"
                    aria-label="blank"
                  >&nbsp;</span>{{ bit }}
                </template>
              </p>
              <div class="grid sm:grid-cols-2 gap-3">
                <button
                  v-for="(o, i) in question.options"
                  :key="`${answers.length}-${i}`"
                  type="button"
                  lang="en"
                  class="tile px-4 py-4 text-lg font-bold text-highlighted cursor-pointer focus-visible:outline-3 focus-visible:outline-primary/40"
                  :data-testid="`place-option-${i}`"
                  @click="answer(i)"
                >
                  {{ o }}
                </button>
              </div>
              <div class="flex items-center justify-between gap-3">
                <UButton
                  v-if="answers.length"
                  :label="t('common.back')"
                  icon="i-lucide-undo-2"
                  color="neutral"
                  variant="ghost"
                  @click="answers = answers.slice(0, -1)"
                />
                <span v-else />
                <UButton
                  :label="t('onboarding.placeDontKnow')"
                  color="neutral"
                  variant="ghost"
                  data-testid="place-skip"
                  @click="answer(null)"
                />
              </div>
            </template>
            <div
              v-else-if="placed"
              class="flex flex-col items-center gap-5"
              data-testid="place-result"
            >
              <div class="flex items-end gap-2">
                <span
                  v-for="l in LEVELS"
                  :key="l"
                  class="grid place-items-center rounded-xl font-extrabold transition"
                  :class="l === placed ? 'size-20 text-2xl bg-primary text-inverted shadow-lg shadow-primary-500/25' : 'size-12 text-base bg-elevated text-muted'"
                >{{ l }}</span>
              </div>
              <p class="text-sm text-muted text-center max-w-md">
                {{ t('onboarding.placeScore', { n: answers.filter((a, i) => a === PLACEMENT[i]!.answer).length, of: PLACEMENT.length }) }}
              </p>
              <UButton
                :label="t('onboarding.placeAgain')"
                icon="i-lucide-rotate-ccw"
                color="neutral"
                variant="ghost"
                @click="retake"
              />
            </div>
          </div>

          <!-- The daily plan their answers make -->
          <div
            v-else-if="step === 'plan'"
            class="flex flex-col gap-4 max-w-xl w-full mx-auto"
            data-testid="onboarding-plan"
          >
            <ul
              v-if="plan"
              class="rounded-2xl bg-default ring ring-default divide-y divide-default overflow-hidden"
            >
              <li
                v-for="x in plan.items.map(i => planTask(i, { exam: planExam }))"
                :key="x.key"
                class="flex items-center gap-3.5 px-4 py-3.5"
              >
                <span
                  class="grid place-items-center size-10 rounded-xl shrink-0"
                  :class="x.tone"
                >
                  <UIcon
                    :name="x.icon"
                    class="size-5"
                  />
                </span>
                <span class="min-w-0 flex-1">
                  <span class="block font-bold text-highlighted leading-snug">{{ x.title }}</span>
                  <span class="block text-sm text-muted truncate">{{ x.detail }}</span>
                </span>
                <span class="text-xs font-bold text-muted tabular-nums shrink-0">{{ t('sdash.min', { n: x.minutes }) }}</span>
              </li>
            </ul>
            <div
              v-else-if="!planFailed"
              class="flex flex-col gap-2"
            >
              <USkeleton
                v-for="i in 3"
                :key="i"
                class="h-16 rounded-2xl"
              />
            </div>
            <p class="text-sm text-muted text-center text-pretty">
              {{ planFailed ? t('onboarding.planLater') : t('onboarding.planNote') }}
            </p>
          </div>

          <!-- How long they have learnt -->
          <div
            v-else-if="step === 'duration'"
            class="grid sm:grid-cols-2 gap-3"
          >
            <button
              v-for="d in DURATIONS"
              :key="d.value"
              type="button"
              :aria-pressed="learningDuration === d.value"
              class="flex items-center gap-4 rounded-2xl p-5 text-left bg-default ring-2 transition focus-visible:outline-3 focus-visible:outline-primary/40"
              :class="learningDuration === d.value ? 'ring-primary' : 'ring-default hover:ring-primary/40'"
              @click="learningDuration = d.value"
            >
              <span
                class="size-11 shrink-0 rounded-xl grid place-items-center"
                :class="learningDuration === d.value ? 'bg-primary text-inverted' : 'bg-elevated text-primary'"
              >
                <UIcon
                  :name="d.icon"
                  class="size-5"
                />
              </span>
              <span class="font-medium text-highlighted">{{ d.label }}</span>
            </button>
          </div>

          <!-- The goal: a band, or a level and a score -->
          <div
            v-else-if="step === 'goal' && exam === 'IELTS'"
            class="grid grid-cols-3 sm:grid-cols-6 gap-3"
          >
            <button
              v-for="band in BANDS"
              :key="band"
              type="button"
              :aria-pressed="targetBand === band"
              class="h-24 rounded-2xl text-2xl font-bold ring-2 transition"
              :class="targetBand === band ? 'bg-primary text-inverted ring-primary' : 'bg-default text-highlighted ring-default hover:ring-primary/40'"
              @click="targetBand = band"
            >
              {{ band.toFixed(1) }}
            </button>
          </div>
          <div
            v-else-if="step === 'goal'"
            class="flex flex-col gap-5"
          >
            <div class="grid grid-cols-3 gap-3">
              <button
                v-for="l in TARGET_LEVELS"
                :key="l.value"
                type="button"
                :aria-pressed="targetLevel === l.value"
                class="flex flex-col items-center justify-center gap-1 h-24 rounded-2xl ring-2 transition"
                :class="targetLevel === l.value ? 'bg-primary text-inverted ring-primary' : 'bg-default text-highlighted ring-default hover:ring-primary/40'"
                @click="targetLevel = targetLevel === l.value ? null : l.value"
              >
                <span class="text-2xl font-bold">{{ l.value }}</span>
                <span class="text-xs opacity-80">{{ l.score }}+ / 75</span>
              </button>
            </div>
            <UFormField
              :label="t('onboarding.orScore')"
              class="max-w-xs mx-auto w-full"
            >
              <UInputNumber
                v-model="targetScore"
                :min="0"
                :max="75"
                placeholder="65"
                class="w-full"
              />
            </UFormField>
          </div>

          <!-- Notifications -->
          <div
            v-else
            class="flex flex-col gap-4 max-w-xl w-full mx-auto"
          >
            <div class="mx-auto size-20 rounded-3xl bg-linear-to-br from-primary-400 to-primary-600 text-white grid place-items-center shadow-lg shadow-primary-500/25">
              <UIcon
                name="i-lucide-bell-ring"
                class="size-10"
              />
            </div>
            <ul class="flex flex-col gap-2 text-sm text-toned">
              <li
                v-for="n in 3"
                :key="n"
                class="flex gap-2"
              >
                <UIcon
                  name="i-lucide-check"
                  class="size-4 mt-0.5 shrink-0 text-success"
                />{{ t(`onboarding.notify${n}`) }}
              </li>
            </ul>
            <div class="flex items-center gap-4 rounded-2xl bg-default ring ring-default p-4">
              <UIcon
                name="i-lucide-monitor-smartphone"
                class="size-6 shrink-0 text-primary"
              />
              <div class="flex-1 min-w-0">
                <p class="font-semibold text-highlighted">
                  {{ t('onboarding.pushTitle') }}
                </p>
                <p class="text-xs text-muted">
                  {{ push === 'granted' ? t('onboarding.pushOn') : push === 'denied' ? t('onboarding.pushDenied') : push === 'unsupported' ? t('onboarding.pushUnsupported') : t('onboarding.pushText') }}
                </p>
              </div>
              <UBadge
                v-if="push === 'granted'"
                :label="t('nav.on')"
                color="success"
                variant="subtle"
              />
              <UButton
                v-else-if="push === 'default'"
                :label="t('onboarding.allow')"
                :loading="asking"
                @click="allowPush"
              />
            </div>
            <div
              v-if="botOffered"
              class="flex items-center gap-4 rounded-2xl bg-default ring ring-default p-4"
            >
              <UIcon
                name="i-simple-icons-telegram"
                class="size-6 shrink-0 text-[#229ED9]"
              />
              <div class="flex-1 min-w-0">
                <p class="font-semibold text-highlighted">
                  {{ t('onboarding.botTitle') }}
                </p>
                <p class="text-xs text-muted">
                  {{ botOpened ? t('onboarding.botOpened') : t('onboarding.botText') }}
                </p>
              </div>
              <UButton
                :label="botOpened ? t('onboarding.botAgain') : t('onboarding.botOpen')"
                color="neutral"
                variant="outline"
                @click="openBot"
              />
            </div>
          </div>
        </section>
      </Transition>
    </div>

    <!-- The way on, always at hand -->
    <div class="fixed inset-x-0 bottom-0 border-t border-default bg-default/90 backdrop-blur">
      <div class="mx-auto w-full max-w-3xl px-4 sm:px-6 py-4 flex items-center gap-3">
        <UButton
          v-if="step === 'notify'"
          :label="t('onboarding.later')"
          color="neutral"
          variant="ghost"
          size="xl"
          @click="finish"
        />
        <UButton
          :label="step === 'notify' ? t('onboarding.startLearning') : step === 'class' ? t('onboarding.createClass') : t('common.continue')"
          trailing-icon="i-lucide-arrow-right"
          size="xl"
          :loading="saving"
          :disabled="!canContinue"
          class="ms-auto px-10 rounded-full justify-center max-sm:flex-1"
          @click="next"
        />
      </div>
    </div>
  </div>
</template>
