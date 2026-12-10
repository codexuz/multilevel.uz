<script setup lang="ts">
import type { MarkScale } from '#shared/utils/tasks'
// Imported by hand: the auto-import scanner misreads `a < MIN_DECK_CARDS : b < …` below and skips it.
import { MIN_DECK_CARDS, MIN_GRAMMAR_QUESTIONS } from '#shared/utils/authoring'

/**
 * One class for its teacher: the join link, each student's level per skill and activity (opening
 * their results), and assignments with who has done them.
 */
const { t } = useI18n()
const { confirm, prompt } = useDialogs()
useSeoMeta({ title: () => t('classes.class'), robots: 'noindex' })

interface Student { id: string, name: string, avatarUrl: string | null, joinedAt: string, attempts: number, lastActive: string | null, level: Record<string, number | null>, bands?: string[] }
interface Piece { id: string, kind: 'TEST' | 'TASK' | 'EXERCISE' | 'DECK' | 'GRAMMAR' | 'DICTATION', testId: string | null, skill: string | null, partNumber: number | null, title: string | null, course: string | null, test: { slug: string, title: string } | null, to: string | null, done: number }
interface AssignmentRow { id: string, skill: string | null, partNumber: number | null, note: string | null, dueAt: string | null, createdAt: string, test: { slug: string, title: string } | null, to: string | null, exam: string, done: number, of: number, average: number | null, pieces: Piece[] }
interface GroupView { id: string, name: string, exam: 'IELTS' | 'MULTILEVEL', level?: string | null, joinCode: string, archived: boolean, students: Student[], assignments: AssignmentRow[] }
interface HandIn { attemptId: string, score: number | null, band: number | null, status: string, at: string, to?: string | null }
interface Detail extends AssignmentRow { students: { id: string, name: string, handIn: HandIn | null, pieces: Record<string, HandIn>, piecesDone: number }[] }

const route = useRoute()
// Just made in onboarding or on /teach: say what to do first.
const welcome = computed(() => route.query.welcome === '1')
const toast = useToast()
const config = useRuntimeConfig()
const site = String(config.public.siteUrl || '').replace(/\/$/, '')
const id = computed(() => String(route.params.id))
const { data, refresh, error } = await useFetch<GroupView>(() => `/api/groups/${id.value}`)
useSeoMeta({ title: () => data.value?.name ?? t('classes.class') })

const SKILLS = ['LISTENING', 'READING', 'WRITING', 'SPEAKING']
// ?tab=online (back from connecting Google) opens the online classes.
const TABS = ['students', 'results', 'assignments', 'vocabulary', 'online'] as const
const tab = ref<typeof TABS[number]>(route.query.google ? 'online' : TABS.find(x => x === route.query.tab) ?? 'students')
const tabs = computed(() => [
  { label: t('centre.studentsTab', { n: data.value?.students.length ?? 0 }), value: 'students', icon: 'i-lucide-users' },
  { label: t('res.tab'), value: 'results', icon: 'i-lucide-chart-column' },
  { label: t('centre.assignmentsTab', { n: data.value?.assignments.length ?? 0 }), value: 'assignments', icon: 'i-lucide-list-checks' },
  { label: t('vocab.classTab'), value: 'vocabulary', icon: 'i-lucide-layers' },
  { label: t('online.tab'), value: 'online', icon: 'i-lucide-video' }
])
// Back from connecting Google: say how it went.
onMounted(() => {
  const g = route.query.google
  if (g === 'connected') toast.add({ title: t('online.connectedToast'), color: 'success' })
  else if (g === 'scope') toast.add({ title: t('online.scopeToast'), color: 'warning' })
  else if (g === 'failed') toast.add({ title: t('online.failedToast'), color: 'error' })
})
const levelColor = (s: number | null) => (s == null ? 'text-dimmed' : s >= 65 ? 'text-success' : s >= 51 ? 'text-primary' : s >= 38 ? 'text-warning' : 'text-error')
const bandColor = (b: number | null) => (b == null ? 'text-dimmed' : b >= 7 ? 'text-success' : b >= 5.5 ? 'text-primary' : b >= 4 ? 'text-warning' : 'text-error')

async function copy(text: string, title: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast.add({ title, description: text, color: 'success' })
  } catch {}
}
async function patch(body: Record<string, unknown>, done: string) {
  try {
    await $fetch(`/api/groups/${id.value}`, { method: 'PATCH', body })
    toast.add({ title: done, color: 'success' })
    await refresh()
  } catch (e) {
    toast.add({ title: t('centre.notChanged'), description: errorMessage(e), color: 'error' })
  }
}
async function rename() {
  const n = await prompt({ title: t('centre.rename'), label: t('centre.groupName'), initialValue: data.value?.name, confirmLabel: t('common.save') })
  if (n?.trim()) patch({ name: n }, t('centre.renamed'))
}
const groupExam = computed<'IELTS' | 'MULTILEVEL'>(() => (data.value?.exam === 'IELTS' ? 'IELTS' : 'MULTILEVEL'))
const menu = computed(() => [[
  { label: t('centre.rename'), icon: 'i-lucide-pencil', onSelect: rename },
  {
    label: groupExam.value === 'IELTS' ? 'Switch group type to CEFR' : 'Switch group type to IELTS',
    icon: 'i-lucide-arrow-left-right',
    onSelect: () => patch({ exam: groupExam.value === 'IELTS' ? 'MULTILEVEL' : 'IELTS' }, 'Group exam type updated')
  },
  { label: t('centre.newCode'), icon: 'i-lucide-refresh-cw', onSelect: () => patch({ newCode: true }, t('centre.newCodeDone')) },
  { label: data.value?.archived ? t('centre.bringBack') : t('centre.archive'), icon: 'i-lucide-archive', onSelect: () => patch({ archived: !data.value?.archived }, data.value?.archived ? t('centre.backInList') : t('centre.archived')) }
]])
async function removeStudent(s: Student) {
  if (!await confirm({ title: t('centre.removeStudentSure', { name: s.name }), confirmLabel: t('centre.takeOut'), color: 'error' })) return
  try {
    await $fetch(`/api/groups/${id.value}/students/${s.id}`, { method: 'DELETE' })
    await refresh()
  } catch (e) {
    toast.add({ title: t('centre.notRemoved'), description: errorMessage(e), color: 'error' })
  }
}

// ---- new assignment (fetches ONLY tests matching this group's exam type: IELTS or CEFR, plus teacher's own private tests) ----
const testQuery = computed(() => ({ limit: 100, exam: groupExam.value, includeOwn: '1' }))
const { data: testList } = await useFetch<{ items: { id: string, title: string, visibility?: string, sections: { skill: string, items: number, silentParts?: number[] }[] }[] }>('/api/tests', { query: testQuery, lazy: true })
/** The pieces to set (each a whole skill of a test or one part), and the one being picked. */
interface Pick { kind: 'TEST' | 'TASK' | 'EXERCISE' | 'DECK' | 'GRAMMAR' | 'DICTATION', testId?: string, skill?: string, partNumber?: number | null, taskId?: string, exerciseId?: string, deckId?: string, grammarTopicId?: string, dictationId?: string }
type PickKind = Pick['kind']
const form = ref<{ kind: PickKind, testId: string | undefined, skill: string, part: number | 0, taskId: string | undefined, exerciseId: string | undefined, contentId: string | undefined, dueAt: string, note: string, pieces: Pick[] } | null>(null)
// The teacher's tasks (for this group's exam, or any exam) and their courses' quizzes, once Set work opens.
interface TaskItem { id: string, title: string, exam: string | null }
interface QuizItem { id: string, title: string, course: string, lesson: string, type: string }
const { data: myTasks, execute: loadTasks } = useLazyFetch<TaskItem[]>('/api/tasks', { immediate: false, default: () => [] })
const { data: myQuizzes, execute: loadQuizzes } = useLazyFetch<QuizItem[]>('/api/teacher/quizzes', { immediate: false, default: () => [] })
// The teacher's vocabulary decks, grammar topics and dictations (their library), ready to set once they have enough in them.
interface LibraryPick { kind: 'DECK' | 'GRAMMAR' | 'DICTATION', id: string, title: string, level: string | null, items: number, mode?: 'FULL' | 'GAPS' }
const { data: myLibrary, execute: loadLibrary } = useLazyFetch<{ items: LibraryPick[] }>('/api/teacher/library', { immediate: false, default: () => ({ items: [] }) })
const contentItems = computed(() => myLibrary.value.items.filter(x => x.kind === form.value?.kind).map((x) => {
  const few = x.kind === 'DECK' ? x.items < MIN_DECK_CARDS : x.kind === 'DICTATION' ? !x.items : x.items < MIN_GRAMMAR_QUESTIONS
  const countKey = x.kind === 'DICTATION' && x.mode === 'GAPS' ? 'DICTATION_GAPS' : x.kind
  return {
    label: x.title,
    value: x.id,
    description: `${t(`authoring.count.${countKey}`, { n: x.items }, x.items)}${x.level ? ` · ${x.level}` : ''}${few ? ` · ${t('authoring.tooFewShort')}` : ''}`,
    disabled: few
  }
}))
const contentTitle = (kind: string, cid?: string) => myLibrary.value.items.find(x => x.kind === kind && x.id === cid)?.title ?? ''
const KIND_ICON: Record<string, string> = { TASK: 'i-lucide-clipboard-pen-line', EXERCISE: 'i-lucide-puzzle', DECK: CONTENT_META.DECK.icon, GRAMMAR: CONTENT_META.GRAMMAR.icon, DICTATION: CONTENT_META.DICTATION.icon }
const kindItems = computed(() => [
  { label: t('tasks.kindTest'), value: 'TEST', icon: 'i-lucide-file-check-2' },
  { label: t('tasks.kindTask'), value: 'TASK', icon: 'i-lucide-clipboard-pen-line' },
  { label: t('tasks.kindQuiz'), value: 'EXERCISE', icon: 'i-lucide-puzzle' },
  { label: t('authoring.kindPlural.DECK'), value: 'DECK', icon: CONTENT_META.DECK.icon },
  { label: t('authoring.kind.GRAMMAR'), value: 'GRAMMAR', icon: CONTENT_META.GRAMMAR.icon },
  { label: t('authoring.kind.DICTATION'), value: 'DICTATION', icon: CONTENT_META.DICTATION.icon }
])
const taskItems = computed(() => myTasks.value.filter(x => !x.exam || x.exam === groupExam.value).map(x => ({ label: x.title, value: x.id })))
const quizItems = computed(() => myQuizzes.value.map(x => ({ label: x.title, description: `${x.course} · ${x.lesson}`, value: x.id })))
const taskTitle = (taskId?: string) => myTasks.value.find(x => x.id === taskId)?.title ?? ''
const quiz = (exerciseId?: string) => myQuizzes.value.find(x => x.id === exerciseId)
const saving = ref(false)
const testItems = computed(() => (testList.value?.items ?? []).map(item => ({
  label: item.visibility === 'PRIVATE' ? `${item.title} (${t('builder.private')})` : item.title,
  value: item.id
})))
const skillItems = computed(() => {
  const t = testList.value?.items.find(x => x.id === form.value?.testId)
  return SKILLS.filter(s => !t || t.sections.some(x => x.skill === s && x.items)).map(s => ({ label: skillLabel(s), value: s }))
})
// Listening parts with no recording of their own are heard only in the whole test: not set alone.
const silent = computed(() => testList.value?.items.find(x => x.id === form.value?.testId)?.sections.find(x => x.skill === form.value?.skill)?.silentParts ?? [])
const partItems = computed(() => [{ label: t('centre.wholeSection'), value: 0 }, ...partNumbers(form.value?.skill ?? 'READING', groupExam.value).map(n => ({
  label: silent.value.includes(n) ? `${partName(form.value!.skill, n, groupExam.value)} · ${t('tests.noAudioShort')}` : partName(form.value!.skill, n, groupExam.value),
  value: n,
  disabled: silent.value.includes(n)
}))])
watch(silent, (s) => {
  if (form.value?.part && s.includes(form.value.part)) form.value.part = 0
})
watch(() => form.value?.testId, () => {
  if (form.value && !skillItems.value.some(s => s.value === form.value!.skill)) form.value.skill = skillItems.value[0]?.value ?? 'READING'
})
function startAssign() {
  const week = new Date(Date.now() + 7 * 864e5)
  form.value = { kind: 'TEST', testId: undefined, skill: 'READING', part: 0, taskId: undefined, exerciseId: undefined, contentId: undefined, dueAt: `${week.toISOString().slice(0, 10)}T20:00`, note: '', pieces: [] }
  loadTasks()
  loadQuizzes()
  loadLibrary()
}
const testTitle = (testId: string) => testList.value?.items.find(x => x.id === testId)?.title ?? ''
const pickLabel = (p: Pick) => (p.kind === 'TASK'
  ? t('tasks.kindTask')
  : p.kind === 'DECK' || p.kind === 'GRAMMAR' || p.kind === 'DICTATION'
    ? t(`authoring.kind.${p.kind}`)
    : p.kind === 'EXERCISE'
      ? t('tasks.kindQuiz')
      : `${skillLabel(p.skill!)}${p.partNumber ? ` ${partName(p.skill!, p.partNumber, groupExam.value)}` : ''}`)
const pickWhat = (p: Pick) => (p.kind === 'TASK' ? taskTitle(p.taskId) : p.kind === 'DECK' ? contentTitle('DECK', p.deckId) : p.kind === 'GRAMMAR' ? contentTitle('GRAMMAR', p.grammarTopicId) : p.kind === 'DICTATION' ? contentTitle('DICTATION', p.dictationId) : p.kind === 'EXERCISE' ? quiz(p.exerciseId)?.title ?? '' : testTitle(p.testId!))
const pickArt = (p: Pick) => (p.kind === 'TEST' ? SKILL_ART[p.skill!] : null)
const pickKey = (p: Pick) => `${p.kind}-${p.testId ?? p.taskId ?? p.exerciseId ?? p.deckId ?? p.grammarTopicId ?? p.dictationId}-${p.skill}-${p.partNumber}`
const current = computed<Pick | null>(() => {
  const f = form.value
  if (!f) return null
  if (f.kind === 'TASK') return f.taskId ? { kind: 'TASK', taskId: f.taskId } : null
  if (f.kind === 'EXERCISE') return f.exerciseId ? { kind: 'EXERCISE', exerciseId: f.exerciseId } : null
  if (f.kind === 'DECK') return f.contentId ? { kind: 'DECK', deckId: f.contentId } : null
  if (f.kind === 'GRAMMAR') return f.contentId ? { kind: 'GRAMMAR', grammarTopicId: f.contentId } : null
  if (f.kind === 'DICTATION') return f.contentId ? { kind: 'DICTATION', dictationId: f.contentId } : null
  return f.testId ? { kind: 'TEST', testId: f.testId, skill: f.skill, partNumber: f.part || null } : null
})
/** Whether the piece being picked is already on the list (or inside a whole skill on it). */
const alreadyIn = computed(() => {
  const c = current.value
  if (!c || !form.value) return false
  return form.value.pieces.some(p => p.kind === c.kind && (c.kind === 'TASK'
    ? p.taskId === c.taskId
    : c.kind === 'DECK'
      ? p.deckId === c.deckId
      : c.kind === 'GRAMMAR'
        ? p.grammarTopicId === c.grammarTopicId
        : c.kind === 'DICTATION'
          ? p.dictationId === c.dictationId
          : c.kind === 'EXERCISE'
            ? p.exerciseId === c.exerciseId
            : p.testId === c.testId && p.skill === c.skill && (p.partNumber == null || p.partNumber === c.partNumber)))
})
function addPiece() {
  const f = form.value
  const c = current.value
  if (!f || !c || alreadyIn.value) return
  // A whole skill takes the place of its parts already on the list.
  if (c.kind === 'TEST' && c.partNumber == null) f.pieces = f.pieces.filter(p => !(p.kind === 'TEST' && p.testId === c.testId && p.skill === c.skill))
  f.pieces.push(c)
  f.part = 0
  f.taskId = undefined
  f.exerciseId = undefined
  f.contentId = undefined
}
/** Every skill of the chosen test, whole. */
function addWholeTest() {
  const f = form.value
  if (!f?.testId) return
  for (const s of skillItems.value.map(x => x.value)) {
    f.pieces = f.pieces.filter(p => !(p.kind === 'TEST' && p.testId === f.testId && p.skill === s))
    f.pieces.push({ kind: 'TEST', testId: f.testId, skill: s, partNumber: null })
  }
}
async function assign() {
  const f = form.value
  // The list, or (with none added) what is picked.
  const pieces = f?.pieces.length ? f.pieces : current.value ? [current.value] : []
  if (!f || !pieces.length) return
  saving.value = true
  try {
    await $fetch(`/api/groups/${id.value}/assignments`, { method: 'POST', body: { pieces, dueAt: f.dueAt ? new Date(f.dueAt).toISOString() : null, note: f.note } })
    toast.add({ title: t('centre.assignmentSet'), description: t('centre.assignmentSetText'), color: 'success' })
    form.value = null
    tab.value = 'assignments'
    await refresh()
  } catch (e) {
    toast.add({ title: t('centre.notSet'), description: errorMessage(e), color: 'error' })
  } finally {
    saving.value = false
  }
}

// ---- one assignment ----
const detail = ref<Detail | null>(null)
async function openAssignment(a: AssignmentRow) {
  try {
    detail.value = await $fetch<Detail>(`/api/assignments/${a.id}`)
  } catch (e) {
    toast.add({ title: t('centre.couldNotOpen'), description: errorMessage(e), color: 'error' })
  }
}
async function removeAssignment(a: AssignmentRow) {
  if (!await confirm({ title: t('centre.removeAssignmentTitle'), description: t('centre.removeAssignmentSure'), confirmLabel: t('centre.removeAssignment'), color: 'error' })) return
  await $fetch(`/api/assignments/${a.id}`, { method: 'DELETE' }).catch(e => toast.add({ title: t('centre.notRemoved'), description: errorMessage(e), color: 'error' }))
  detail.value = null
  await refresh()
}
/** A piece's kind in a word: the skill (and part) of a test, a task, or a course quiz. */
const pieceWhat = (p: { kind?: string, skill: string | null, partNumber: number | null }, exam: string) => (p.kind === 'TASK'
  ? t('tasks.kindTask')
  : p.kind === 'DECK' || p.kind === 'GRAMMAR' || p.kind === 'DICTATION'
    ? t(`authoring.kind.${p.kind}`)
    : p.kind === 'EXERCISE'
      ? t('tasks.kindQuiz')
      : `${p.skill ? skillLabel(p.skill) : ''}${p.skill && p.partNumber ? ` ${partName(p.skill, p.partNumber, exam)}` : ''}`)
/** A piece's own name: its test, task or quiz. */
const pieceName = (p: Piece) => (p.kind === 'TEST' ? p.test?.title ?? t('centre.removedTest') : p.title ?? '')
/** What an assignment asks for: its one piece and its name, or how many pieces and of what. */
const what = (a: AssignmentRow) => (a.pieces.length > 1
  ? `${t('centre.piecesN', { n: a.pieces.length })} · ${[...new Set(a.pieces.map(p => (p.kind === 'TEST' ? skillLabel(p.skill!) : pieceWhat(p, a.exam))))].join(', ')}`
  : a.pieces[0]
    ? `${pieceWhat(a.pieces[0], a.exam)} · ${pieceName(a.pieces[0])}`
    : `${pieceWhat(a, a.exam)} · ${a.test?.title ?? t('centre.removedTest')}`)
const tests = (a: AssignmentRow) => [...new Set(a.pieces.map(pieceName).filter(Boolean))].join(', ')
/** The art for an assignment of one piece: its skill's, or a task's or quiz's icon. */
const oneKind = (a: AssignmentRow) => a.pieces[0]?.kind ?? 'TEST'
// ---- a task's hand-ins, and one under review ----
interface HandInsView { piece: { id: string, title: string, scale: MarkScale, passMark: number, mode: string }, students: { id: string, name: string, avatarUrl: string | null, count: number, latest: { id: string, status: string, aiPercent: number | null, finalPercent: number | null, submittedAt: string, late: boolean } | null }[] }
const handIns = ref<HandInsView | null>(null)
async function openHandIns(pieceId: string) {
  try {
    handIns.value = await $fetch<HandInsView>(`/api/pieces/${pieceId}/submissions`)
  } catch (e) {
    toast.add({ title: t('centre.couldNotOpen'), description: errorMessage(e), color: 'error' })
  }
}
const reviewing = ref<string | null>(null)
const reviewOpen = computed({ get: () => !!reviewing.value, set: (v: boolean) => { if (!v) reviewing.value = null } })
async function reviewed() {
  if (handIns.value) await openHandIns(handIns.value.piece.id)
  if (detail.value) detail.value = await $fetch<Detail>(`/api/assignments/${detail.value.id}`).catch(() => detail.value)
  await refresh()
}
/** A hand-in's state in a word, for the teacher. */
const subLabel = (st: string) => t(`tasks.st.${st}`)
/** What a student's hand-in of one piece shows: its mark, or that it waits for marking. */
const handInLabel = (h: HandIn) => (h.band != null
  ? `${t('result.band')} ${fmtBand(h.band)}`
  : h.score != null
    ? `${h.score}/75`
    : h.status === 'AWAITING_CREDIT' ? t('result.notSentBadge') : h.status === 'SUBMITTED' ? t('tasks.toMarkBadge') : t('result.withExaminer'))
const overdue = (a: AssignmentRow) => !!a.dueAt && new Date(a.dueAt) < new Date() && a.done < a.of
</script>

<template>
  <AppPage
    :title="data?.name ?? t('classes.class')"
    icon="i-lucide-users"
  >
    <template #actions>
      <UButton
        to="/classes"
        :label="t('nav.classes')"
        icon="i-lucide-arrow-left"
        color="neutral"
        variant="ghost"
      />
      <UButton
        v-if="data && !data.archived"
        :label="t('centre.setWork')"
        icon="i-lucide-plus"
        @click="startAssign"
      />
    </template>

    <UEmpty
      v-if="error"
      icon="i-lucide-users"
      :title="t('centre.groupNotFound')"
      :actions="[{ label: t('nav.classes'), to: '/classes' }]"
    />

    <div
      v-else-if="data"
      class="flex flex-col gap-4 max-w-5xl w-full"
    >
      <div class="flex flex-col sm:flex-row sm:items-end gap-3">
        <div class="flex-1 min-w-0 flex flex-wrap items-center gap-2.5">
          <h1 class="text-2xl sm:text-3xl font-bold text-highlighted">
            {{ data.name }}
          </h1>
          <UBadge
            :label="groupExam === 'IELTS' ? 'IELTS Group' : 'CEFR Group'"
            :color="groupExam === 'IELTS' ? 'error' : 'primary'"
            variant="subtle"
          />
        </div>
        <UDropdownMenu
          :items="menu"
        >
          <UButton
            icon="i-lucide-ellipsis"
            color="neutral"
            variant="outline"
            :aria-label="t('centre.groupOptions')"
          />
        </UDropdownMenu>
      </div>

      <UAlert
        v-if="welcome && !data.students.length"
        color="primary"
        variant="subtle"
        icon="i-lucide-party-popper"
        :title="t('classes.welcomeTitle')"
        :description="t('classes.welcomeText')"
        data-testid="class-welcome"
      />

      <UCard
        v-if="!data.archived"
        variant="subtle"
        :ui="{ body: 'flex flex-col sm:flex-row sm:items-center gap-3 p-4' }"
      >
        <div class="flex-1 min-w-0">
          <p class="text-sm font-medium text-highlighted">
            {{ t('centre.joinWithLink') }}
          </p>
          <p class="text-xs text-muted truncate">
            {{ site }}/join/{{ data.joinCode }} · {{ t('centre.orCode') }} <span class="font-mono font-semibold">{{ data.joinCode }}</span>
          </p>
        </div>
        <div class="flex flex-wrap gap-2">
          <UButton
            :label="t('share.copyLink')"
            icon="i-lucide-link"
            size="sm"
            @click="copy(`${site}/join/${data.joinCode}`, t('centre.joinLinkCopied'))"
          />
          <UButton
            :href="`https://t.me/share/url?url=${encodeURIComponent(`${site}/join/${data.joinCode}`)}&text=${encodeURIComponent(t('classes.shareText', { name: data.name }))}`"
            target="_blank"
            rel="noopener"
            :label="t('classes.shareTelegram')"
            icon="i-simple-icons-telegram"
            size="sm"
            color="neutral"
            variant="outline"
            data-testid="share-telegram"
          />
        </div>
      </UCard>

      <UTabs
        v-model="tab"
        :items="tabs"
        :content="false"
        class="w-full sm:w-auto"
      />

      <!-- Online classes (Google Meet) -->
      <OnlinePanel
        v-if="tab === 'online'"
        :group-id="data.id"
        :next="`/classes/${data.id}?tab=online`"
      />

      <!-- Results: this class's test results and course quiz answers -->
      <template v-if="tab === 'results'">
        <div class="flex justify-end -mb-2">
          <UButton
            :to="`/teacher/results?class=${data.id}`"
            :label="t('res.inResults')"
            trailing-icon="i-lucide-arrow-up-right"
            color="neutral"
            variant="ghost"
            size="sm"
          />
        </div>
        <TeacherResultsBoard :group-id="data.id" />
      </template>

      <!-- Vocabulary: each student's progress in the class's decks -->
      <div
        v-if="tab === 'vocabulary'"
        class="flex flex-col gap-6"
      >
        <VocabClassTable :group-id="data.id" />
        <VocabLiveClassGames :group-id="data.id" />
      </div>

      <!-- Students -->
      <template v-if="tab === 'students'">
        <UEmpty
          v-if="!data.students.length"
          icon="i-lucide-user-plus"
          :title="t('centre.noStudents')"
          :description="t('centre.noStudentsText')"
        />
        <div
          v-else
          class="rounded-xl ring ring-default overflow-x-auto"
        >
          <table class="w-full text-sm">
            <thead class="bg-elevated/50 text-xs text-muted">
              <tr>
                <th class="text-left font-medium px-4 py-2">
                  {{ t('centre.student') }}
                </th>
                <th
                  v-for="s in SKILLS"
                  :key="s"
                  class="text-center font-medium px-2 py-2"
                >
                  {{ skillLabel(s) }}
                </th>
                <th class="text-right font-medium px-3 py-2">
                  {{ t('nav.tests') }}
                </th>
                <th class="text-right font-medium px-3 py-2">
                  {{ t('centre.lastActive') }}
                </th>
                <th class="w-10" />
              </tr>
            </thead>
            <tbody class="divide-y divide-default">
              <tr
                v-for="s in data.students"
                :key="s.id"
              >
                <td class="px-4 py-2.5">
                  <div class="flex items-center gap-2 min-w-36">
                    <UAvatar
                      :src="s.avatarUrl ?? undefined"
                      :alt="s.name"
                      size="xs"
                    />
                    <span class="font-medium text-highlighted truncate">{{ s.name }}</span>
                  </div>
                </td>
                <td
                  v-for="k in SKILLS"
                  :key="k"
                  class="text-center px-2 py-2.5 tabular-nums font-semibold"
                  :class="s.bands?.includes(k) ? bandColor(s.level[k] ?? null) : levelColor(s.level[k] ?? null)"
                >
                  {{ s.bands?.includes(k) ? fmtBand(s.level[k]) : s.level[k] ?? '—' }}
                </td>
                <td class="text-right px-3 py-2.5 tabular-nums">
                  {{ s.attempts }}
                </td>
                <td class="text-right px-3 py-2.5 text-muted whitespace-nowrap">
                  {{ s.lastActive ? relativeTime(s.lastActive) : t('common.notYet') }}
                </td>
                <td class="px-2">
                  <UButton
                    icon="i-lucide-user-minus"
                    size="xs"
                    color="neutral"
                    variant="ghost"
                    :aria-label="t('centre.removeStudent', { name: s.name })"
                    @click="removeStudent(s)"
                  />
                </td>
              </tr>
            </tbody>
          </table>
          <p class="text-xs text-muted px-4 py-2 border-t border-default">
            {{ t(data?.students.some(s => s.bands?.length) ? 'centre.scoresNoteBands' : 'centre.scoresNote') }}
          </p>
        </div>
      </template>

      <!-- Assignments -->
      <template v-else-if="tab === 'assignments'">
        <UEmpty
          v-if="!data.assignments.length"
          icon="i-lucide-list-checks"
          :title="t('centre.noAssignments')"
          :description="t('centre.noAssignmentsText')"
          :actions="data.archived ? [] : [{ label: t('centre.setWork'), icon: 'i-lucide-plus', onClick: startAssign }]"
        />
        <div
          v-else
          class="rounded-xl ring ring-default divide-y divide-default overflow-hidden"
        >
          <button
            v-for="a in data.assignments"
            :key="a.id"
            type="button"
            class="w-full text-left flex items-center gap-3 px-4 py-3 hover:bg-muted transition-colors"
            @click="openAssignment(a)"
          >
            <img
              v-if="a.pieces.length <= 1 && oneKind(a) === 'TEST' && a.skill"
              :src="SKILL_ART[a.skill]"
              alt=""
              class="size-8 shrink-0"
            >
            <span
              v-else-if="a.pieces.length <= 1"
              class="size-8 shrink-0 rounded-lg bg-primary/10 text-primary grid place-items-center"
            ><UIcon
              :name="KIND_ICON[oneKind(a)] ?? 'i-lucide-puzzle'"
              class="size-4.5"
            /></span>
            <span
              v-else
              class="size-8 shrink-0 rounded-lg bg-primary/10 text-primary grid place-items-center text-sm font-extrabold"
            >{{ a.pieces.length }}</span>
            <div class="flex-1 min-w-0">
              <p class="font-medium text-highlighted truncate">
                {{ what(a) }}
              </p>
              <p
                v-if="a.pieces.length > 1"
                class="text-xs text-toned truncate"
              >
                {{ tests(a) }}
              </p>
              <p
                class="text-xs truncate"
                :class="overdue(a) ? 'text-error' : 'text-muted'"
              >
                {{ a.dueAt ? t('centre.due', { date: formatDate(a.dueAt, true) }) : t('centre.noDue') }}{{ a.note ? ` · ${a.note}` : '' }}
              </p>
            </div>
            <div class="text-right shrink-0">
              <p class="text-sm font-semibold text-highlighted tabular-nums">
                {{ a.done }}/{{ a.of }}
              </p>
              <p class="text-xs text-muted">
                {{ a.average != null ? t('centre.avg', { n: a.exam === 'IELTS' ? fmtBand(a.average) : a.average }) : t('centre.doneWord') }}
              </p>
            </div>
          </button>
        </div>
      </template>
    </div>

    <!-- New assignment -->
    <UModal
      :open="!!form"
      :title="t('centre.setWork')"
      :ui="{ content: 'sm:max-w-3xl' }"
      @update:open="v => !v && (form = null)"
    >
      <template #body>
        <form
          v-if="form"
          class="grid grid-cols-1 gap-4"
          @submit.prevent="assign"
        >
          <UTabs
            v-model="form.kind"
            :items="kindItems"
            :content="false"
            size="sm"
            class="w-full"
            :ui="{ list: 'overflow-x-auto', trigger: 'flex-none sm:flex-1' }"
            data-testid="assign-kind"
          />
          <template v-if="form.kind === 'TASK'">
            <UFormField
              :label="t('tasks.kindTask')"
              :help="t('tasks.pickTaskHelp')"
            >
              <USelectMenu
                v-model="form.taskId"
                :items="taskItems"
                value-key="value"
                :placeholder="t('tasks.pickTask')"
                class="w-full"
                data-testid="assign-task"
              />
            </UFormField>
            <div class="flex flex-wrap gap-2 -mt-1">
              <UButton
                :label="alreadyIn ? t('centre.onTheList') : t('centre.addPiece')"
                :icon="alreadyIn ? 'i-lucide-check' : 'i-lucide-plus'"
                size="sm"
                variant="soft"
                :disabled="!form.taskId || alreadyIn"
                data-testid="assign-add-task"
                @click="addPiece"
              />
              <UButton
                to="/teacher/tasks/new"
                target="_blank"
                :label="t('tasks.newTask')"
                icon="i-lucide-external-link"
                size="sm"
                color="neutral"
                variant="ghost"
              />
            </div>
          </template>
          <template v-else-if="form.kind === 'EXERCISE'">
            <UFormField
              :label="t('tasks.kindQuiz')"
              :help="myQuizzes.length ? t('tasks.pickQuizHelp') : t('tasks.noQuizzes')"
            >
              <USelectMenu
                v-model="form.exerciseId"
                :items="quizItems"
                value-key="value"
                :placeholder="t('tasks.pickQuiz')"
                class="w-full"
                data-testid="assign-quiz"
              />
            </UFormField>
            <UButton
              :label="alreadyIn ? t('centre.onTheList') : t('centre.addPiece')"
              :icon="alreadyIn ? 'i-lucide-check' : 'i-lucide-plus'"
              size="sm"
              variant="soft"
              class="self-start -mt-1"
              :disabled="!form.exerciseId || alreadyIn"
              data-testid="assign-add-quiz"
              @click="addPiece"
            />
          </template>
          <template v-else-if="form.kind === 'DECK' || form.kind === 'GRAMMAR' || form.kind === 'DICTATION'">
            <UFormField
              :label="t(`authoring.kind.${form.kind}`)"
              :help="contentItems.length ? t('authoring.assign.pickHelp') : t('authoring.assign.noneYet')"
            >
              <USelectMenu
                v-model="form.contentId"
                :items="contentItems"
                value-key="value"
                :placeholder="form.kind === 'DECK' ? t('authoring.assign.pickDeck') : form.kind === 'DICTATION' ? t('dictation.pickOne') : t('authoring.assign.pickTopic')"
                class="w-full"
                data-testid="assign-content"
              />
            </UFormField>
            <div class="flex flex-wrap gap-2 -mt-1">
              <UButton
                :label="alreadyIn ? t('centre.onTheList') : t('centre.addPiece')"
                :icon="alreadyIn ? 'i-lucide-check' : 'i-lucide-plus'"
                size="sm"
                variant="soft"
                :disabled="!form.contentId || alreadyIn"
                data-testid="assign-add-content"
                @click="addPiece"
              />
              <UButton
                :to="`/teacher/library?new=${form.kind}`"
                target="_blank"
                :label="t(`authoring.create.title${form.kind}`)"
                icon="i-lucide-external-link"
                size="sm"
                color="neutral"
                variant="ghost"
              />
            </div>
          </template>
          <UFormField
            v-else
            :label="t('sit.test')"
          >
            <USelectMenu
              v-model="form.testId"
              :items="testItems"
              value-key="value"
              :placeholder="t('centre.pickTest')"
              class="w-full"
            />
          </UFormField>
          <div
            v-if="form.kind === 'TEST'"
            class="grid grid-cols-2 gap-3"
          >
            <UFormField :label="t('centre.section')">
              <USelect
                v-model="form.skill"
                :items="skillItems"
                class="w-full"
                @update:model-value="form.part = 0"
              />
            </UFormField>
            <UFormField :label="t('part.partWord')">
              <USelect
                v-model="form.part"
                :items="partItems"
                class="w-full"
                data-testid="assign-part"
              />
            </UFormField>
          </div>
          <div
            v-if="form.kind === 'TEST'"
            class="flex flex-wrap gap-2 -mt-1"
          >
            <UButton
              :label="alreadyIn ? t('centre.onTheList') : t('centre.addPiece')"
              :icon="alreadyIn ? 'i-lucide-check' : 'i-lucide-plus'"
              size="sm"
              variant="soft"
              :disabled="!form.testId || alreadyIn"
              data-testid="assign-add-piece"
              @click="addPiece"
            />
            <UButton
              :label="t('centre.addWholeTest')"
              icon="i-lucide-layers"
              size="sm"
              color="neutral"
              variant="ghost"
              :disabled="!form.testId"
              @click="addWholeTest"
            />
          </div>
          <div
            class="rounded-lg ring ring-default p-2.5 flex flex-col gap-1.5"
            data-testid="assign-pieces"
          >
            <p class="text-xs font-bold text-muted">
              {{ form.pieces.length ? t('centre.piecesToSet', { n: form.pieces.length }) : t('centre.piecesHint') }}
            </p>
            <div
              v-for="(p, i) in form.pieces"
              :key="pickKey(p)"
              class="flex items-center gap-2 text-sm"
            >
              <img
                v-if="pickArt(p)"
                :src="pickArt(p)!"
                alt=""
                class="size-5 shrink-0"
              >
              <UIcon
                v-else
                :name="KIND_ICON[p.kind] ?? 'i-lucide-puzzle'"
                class="size-5 shrink-0 text-primary"
              />
              <span class="font-medium text-highlighted">{{ pickLabel(p) }}</span>
              <span class="text-muted truncate flex-1 min-w-0">{{ pickWhat(p) }}</span>
              <UButton
                icon="i-lucide-x"
                size="xs"
                color="neutral"
                variant="ghost"
                :aria-label="t('common.remove')"
                @click="form.pieces.splice(i, 1)"
              />
            </div>
          </div>
          <UAlert
            v-if="form.kind === 'TEST' && silent.length"
            icon="i-lucide-headphone-off"
            color="warning"
            variant="subtle"
            :description="t('centre.noAudioParts', { parts: silent.map(n => partName(form!.skill, n, groupExam)).join(', ') })"
            data-testid="assign-no-audio"
          />
          <UFormField
            :label="t('centre.dueLabel')"
            :help="t('centre.optional')"
          >
            <UInput
              v-model="form.dueAt"
              type="datetime-local"
              class="w-full"
            />
          </UFormField>
          <UFormField
            :label="t('centre.noteLabel')"
            :help="t('centre.optional')"
          >
            <UTextarea
              v-model="form.note"
              :rows="2"
              class="w-full"
              :placeholder="t('centre.notePlaceholder')"
            />
          </UFormField>
          <div class="flex justify-end gap-2">
            <UButton
              :label="t('common.cancel')"
              color="neutral"
              variant="ghost"
              @click="form = null"
            />
            <UButton
              type="submit"
              :label="form.pieces.length > 1 ? t('centre.setPieces', { n: form.pieces.length }) : t('centre.setIt')"
              :loading="saving"
              :disabled="!current && !form.pieces.length"
              data-testid="assign-submit"
            />
          </div>
        </form>
      </template>
    </UModal>

    <!-- One assignment -->
    <UModal
      :open="!!detail"
      :title="detail ? what(detail) : ''"
      :description="detail ? `${t('centre.doneOf', { done: detail.done, of: detail.of })}${detail.average != null ? `, ${detail.exam === 'IELTS' ? t('centre.averageBand', { n: fmtBand(detail.average) }) : t('centre.average', { n: detail.average })}` : ''}` : ''"
      @update:open="v => !v && (detail = null)"
    >
      <template #body>
        <div
          v-if="detail"
          class="flex flex-col gap-3"
        >
          <ul
            v-if="detail.pieces.length > 1"
            class="rounded-lg bg-elevated/40 p-2.5 flex flex-col gap-1.5 text-sm"
            data-testid="detail-pieces"
          >
            <li
              v-for="(p, i) in detail.pieces"
              :key="p.id"
              class="flex items-center gap-2"
            >
              <span class="size-5 shrink-0 rounded-full bg-default text-[11px] font-bold grid place-items-center">{{ i + 1 }}</span>
              <span class="font-medium text-highlighted">{{ pieceWhat(p, detail.exam) }}</span>
              <span class="text-muted truncate flex-1 min-w-0">{{ pieceName(p) }}</span>
              <span class="text-xs tabular-nums text-muted">{{ p.done }}/{{ detail.of }}</span>
              <UButton
                v-if="p.kind === 'TASK'"
                icon="i-lucide-inbox"
                size="xs"
                color="neutral"
                variant="ghost"
                :aria-label="t('tasks.handIns')"
                data-testid="detail-hand-ins"
                @click="openHandIns(p.id)"
              />
              <UButton
                v-else-if="p.kind === 'TEST' && p.to"
                :to="p.to"
                icon="i-lucide-external-link"
                size="xs"
                color="neutral"
                variant="ghost"
                :aria-label="t('centre.openTest')"
              />
            </li>
          </ul>
          <ul class="divide-y divide-default">
            <li
              v-for="s in detail.students"
              :key="s.id"
              class="flex items-center gap-3 py-2"
            >
              <UIcon
                :name="s.handIn ? 'i-lucide-circle-check' : 'i-lucide-circle-dashed'"
                :class="s.handIn ? 'text-success' : 'text-dimmed'"
                class="size-5 shrink-0"
              />
              <span class="flex-1 min-w-0 truncate text-sm">{{ s.name }}</span>
              <template v-if="s.handIn">
                <span class="text-xs text-muted">{{ relativeTime(s.handIn.at) }}</span>
                <UButton
                  v-if="detail.pieces.length === 1 && detail.pieces[0]!.kind === 'TASK'"
                  :label="handInLabel(s.handIn)"
                  icon="i-lucide-eye"
                  size="xs"
                  color="neutral"
                  variant="outline"
                  @click="reviewing = s.handIn.attemptId"
                />
                <UButton
                  v-else-if="detail.pieces.length === 1 && ['EXERCISE', 'DECK', 'GRAMMAR', 'DICTATION'].includes(detail.pieces[0]!.kind)"
                  :label="handInLabel(s.handIn)"
                  size="xs"
                  color="neutral"
                  variant="soft"
                  class="pointer-events-none"
                />
                <UButton
                  v-else
                  :to="`/results/${s.handIn.attemptId}`"
                  :label="handInLabel(s.handIn)"
                  size="xs"
                  color="neutral"
                  variant="outline"
                />
              </template>
              <span
                v-else
                class="text-xs text-muted"
              >{{ detail.pieces.length > 1 && s.piecesDone ? t('centre.piecesDone', { done: s.piecesDone, of: detail.pieces.length }) : t('common.notYet') }}</span>
            </li>
          </ul>
          <div class="flex justify-between">
            <UButton
              :label="t('centre.removeAssignment')"
              icon="i-lucide-trash-2"
              color="error"
              variant="ghost"
              size="sm"
              @click="removeAssignment(detail)"
            />
            <UButton
              v-if="detail.pieces.length === 1 && detail.pieces[0]!.kind === 'TASK'"
              :label="t('tasks.handIns')"
              icon="i-lucide-inbox"
              size="sm"
              color="neutral"
              variant="outline"
              @click="openHandIns(detail.pieces[0]!.id)"
            />
            <UButton
              v-else-if="detail.to && detail.pieces.length <= 1 && (detail.pieces[0]?.kind ?? 'TEST') === 'TEST'"
              :to="detail.to"
              :label="t('centre.openTest')"
              icon="i-lucide-external-link"
              size="sm"
              color="neutral"
              variant="outline"
            />
          </div>
        </div>
      </template>
    </UModal>

    <!-- A task's hand-ins -->
    <UModal
      :open="!!handIns"
      :title="handIns ? t('tasks.handInsOf', { task: handIns.piece.title }) : ''"
      @update:open="v => !v && (handIns = null)"
    >
      <template #body>
        <ul
          v-if="handIns"
          class="divide-y divide-default"
          data-testid="hand-ins"
        >
          <li
            v-for="s in handIns.students"
            :key="s.id"
            class="flex items-center gap-3 py-2"
          >
            <UAvatar
              :src="s.avatarUrl ?? undefined"
              :alt="s.name"
              size="xs"
            />
            <span class="flex-1 min-w-0 truncate text-sm">{{ s.name }}<span
              v-if="s.count > 1"
              class="text-muted"
            > · {{ t('tasks.attemptN', { n: s.count }) }}</span></span>
            <template v-if="s.latest">
              <UBadge
                v-if="s.latest.late"
                :label="t('tasks.lateBadge')"
                color="warning"
                variant="subtle"
                size="sm"
              />
              <UButton
                :label="s.latest.status === 'MARKED' && s.latest.finalPercent != null ? formatMark(s.latest.finalPercent, handIns.piece.scale, handIns.piece.passMark) : subLabel(s.latest.status)"
                :icon="s.latest.status === 'MARKED' ? 'i-lucide-check' : 'i-lucide-eye'"
                size="xs"
                :color="s.latest.status === 'MARKED' ? 'success' : s.latest.status === 'RETURNED' ? 'neutral' : 'primary'"
                variant="soft"
                @click="reviewing = s.latest.id"
              />
            </template>
            <span
              v-else
              class="text-xs text-muted"
            >{{ t('common.notYet') }}</span>
          </li>
        </ul>
      </template>
    </UModal>
    <TaskReviewModal
      v-model:open="reviewOpen"
      :submission-id="reviewing"
      @saved="reviewed"
    />
  </AppPage>
</template>
