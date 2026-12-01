<script setup lang="ts">
import type { MarkScale, MarkingMode, TaskAiReview, TaskAttachment, TaskRecording, TaskResponse } from '#shared/utils/tasks'
import { uploadFile } from '~/services/http'

/**
 * A piece of class work that is not a test: a course quiz (played here), or a teacher's task — read
 * it, then write, record and/or upload the answer and hand it in. The AI's feedback and the
 * teacher's mark show here when the task lets them; a task can be handed in again when allowed.
 */
const { t } = useI18n()
const route = useRoute()
const toast = useToast()
const pieceId = computed(() => String(route.params.pieceId))

interface Sub {
  id: string
  attemptNumber: number
  text: string | null
  recordings: TaskRecording[]
  files: TaskAttachment[]
  status: string
  late: boolean
  submittedAt: string
  finalPercent: number | null
  teacherComment: string | null
  ai: TaskAiReview | null
}
interface Work {
  id: string
  kind: 'TASK' | 'EXERCISE'
  group: { id: string, name: string }
  dueAt: string | null
  note: string | null
  quiz: { id: string, title: string, course: string } | null
  task: {
    id: string
    title: string
    exam: string | null
    instructions: string | null
    attachments: TaskAttachment[]
    response: TaskResponse
    marking: { mode: MarkingMode, scale: MarkScale, passMark: number, showAi: string, resubmissions: number | null, allowLate: boolean, criteria: { name: string, description: string, weight: number }[] }
  } | null
  submissions: Sub[]
  canHandIn: { ok: boolean, late: boolean, reason: string | null } | null
}
const { data: w, error, refresh } = await useFetch<Work>(() => `/api/work/${pieceId.value}`)
if (error.value) throw createError({ statusCode: 404, message: t('tasks.workNotFound'), fatal: true })
useSeoMeta({ title: () => w.value?.task?.title ?? w.value?.quiz?.title ?? t('tasks.kindTask'), robots: 'noindex' })

const task = computed(() => w.value?.task ?? null)
const latest = computed(() => w.value?.submissions[0] ?? null)
const overdue = computed(() => !!w.value?.dueAt && new Date(w.value.dueAt).getTime() < Date.now())
const day = (d: string) => formatDate(d, true)

// While the AI marks the latest hand-in, look again every few seconds.
let poll: ReturnType<typeof setInterval> | null = null
watch(() => latest.value?.status, (s) => {
  if (poll) clearInterval(poll)
  poll = s === 'MARKING' && import.meta.client ? setInterval(() => refresh(), 4000) : null
}, { immediate: true })
onBeforeUnmount(() => { if (poll) clearInterval(poll) })

// ---- the answer being written (a draft of the text is kept in this browser) ----
const text = ref('')
const recordings = ref<(TaskRecording | null)[]>([])
const files = ref<TaskAttachment[]>([])
const uploading = ref(0)
const sending = ref(false)
/** "Hand in again" opened under a hand-in that is already in. */
const again = ref(false)
const draftKey = computed(() => `task-draft:${pieceId.value}`)
const prompts = computed(() => (task.value?.response.voice.prompts.length ? task.value.response.voice.prompts : ['']))
onMounted(() => {
  try { text.value = localStorage.getItem(draftKey.value) ?? '' } catch {}
  recordings.value = prompts.value.map(() => null)
})
watch(text, (v) => {
  try {
    if (v) localStorage.setItem(draftKey.value, v)
    else localStorage.removeItem(draftKey.value)
  } catch {}
})
const words = computed(() => (text.value.trim().match(/\S+/g) ?? []).length)
const wordsHint = computed(() => {
  const r = task.value?.response.text
  if (!r) return ''
  if (r.minWords && r.maxWords) return t('tasks.wordsBetween', { min: r.minWords, max: r.maxWords })
  if (r.minWords) return t('tasks.wordsAtLeast', { n: r.minWords })
  if (r.maxWords) return t('tasks.wordsAtMost', { n: r.maxWords })
  return ''
})
const wordsLow = computed(() => !!task.value?.response.text.minWords && words.value < task.value.response.text.minWords)
const accept = computed(() => {
  const k = task.value?.response.files.kinds
  return k === 'IMAGES' ? 'image/*' : k === 'DOCUMENTS' ? '.pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt,.csv,.zip' : 'image/*,audio/*,video/mp4,video/webm,.pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt,.csv,.zip'
})
const fileInput = ref<HTMLInputElement | null>(null)
async function addFiles(e: Event) {
  const input = e.target as HTMLInputElement
  const list = [...(input.files ?? [])]
  input.value = ''
  const r = task.value?.response.files
  if (!r) return
  for (const f of list) {
    if (files.value.length + uploading.value >= r.maxFiles) {
      toast.add({ title: t('tasks.tooManyFiles', { n: r.maxFiles }), color: 'warning' })
      break
    }
    if (f.size > r.maxSizeMb * 1024 * 1024) {
      toast.add({ title: t('tasks.fileTooBig', { name: f.name, mb: r.maxSizeMb }), color: 'warning' })
      continue
    }
    uploading.value++
    try {
      const up = await uploadFile(f, { purpose: 'assignment-submission' })
      files.value.push({ name: f.name, url: up.url, size: f.size, type: f.type || null })
    } catch (err) {
      toast.add({ title: t('courses.notUploaded'), description: errorMessage(err), color: 'error' })
    } finally {
      uploading.value--
    }
  }
}
const hasAnswer = computed(() => !!text.value.trim() || recordings.value.some(Boolean) || files.value.length > 0)
async function handIn() {
  if (!hasAnswer.value || sending.value) return
  sending.value = true
  try {
    await $fetch(`/api/work/${pieceId.value}/submit`, {
      method: 'POST',
      body: { text: text.value, recordings: recordings.value.map(r => r ?? { audioUrl: '' }), files: files.value }
    })
    toast.add({ title: t('tasks.handedIn'), description: task.value?.marking.mode === 'TEACHER_ONLY' ? t('tasks.handedInTeacher') : t('tasks.handedInAi'), color: 'success' })
    text.value = ''
    files.value = []
    recordings.value = prompts.value.map(() => null)
    again.value = false
    await refresh()
    if (import.meta.client) window.scrollTo({ top: 0, behavior: 'smooth' })
  } catch (e) {
    toast.add({ title: t('tasks.notHandedIn'), description: errorMessage(e), color: 'error' })
  } finally {
    sending.value = false
  }
}
/** Why the task cannot be handed in now. */
const whyNot = computed(() => {
  const c = w.value?.canHandIn
  if (!c || c.ok) return ''
  if (latest.value?.status === 'MARKING') return t('tasks.whyMarking')
  if (c.late && !task.value?.marking.allowLate) return t('tasks.whyLate')
  return t('tasks.whyLimit')
})
const showForm = computed(() => !!w.value?.canHandIn?.ok && (!latest.value || latest.value.status === 'RETURNED' || again.value))

// ---- a hand-in's state, for its student ----
const stateOf = (s: Sub) => {
  if (s.status === 'MARKED') return { icon: 'i-lucide-badge-check', color: 'text-success', label: t('tasks.sMarked') }
  if (s.status === 'RETURNED') return { icon: 'i-lucide-undo-2', color: 'text-warning', label: t('tasks.sReturned') }
  if (s.status === 'MARKING') return { icon: 'i-lucide-loader-circle animate-spin', color: 'text-primary', label: t('tasks.sMarking') }
  return { icon: 'i-lucide-hourglass', color: 'text-primary', label: t('tasks.sWaiting') }
}
const isImage = (f: TaskAttachment) => (f.type ?? '').startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(f.url)
const isAudio = (f: TaskAttachment) => (f.type ?? '').startsWith('audio/')
const passed = (s: Sub) => (s.finalPercent ?? 0) >= (task.value?.marking.passMark ?? 60)
const fileSize = (n: number | null) => (n == null ? '' : n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`)
</script>

<template>
  <AppPage
    v-if="w"
    :title="task?.title ?? w.quiz?.title ?? ''"
    :icon="w.kind === 'EXERCISE' ? 'i-lucide-puzzle' : 'i-lucide-clipboard-pen-line'"
    :back="`/groups/${w.group.id}`"
  >
    <div class="flex flex-col gap-4 max-w-3xl w-full mx-auto">
      <!-- What it is and when it is due -->
      <div class="flex flex-wrap items-center gap-2 text-sm">
        <UBadge
          :label="w.kind === 'EXERCISE' ? t('tasks.kindQuiz') : t('tasks.kindTask')"
          :icon="w.kind === 'EXERCISE' ? 'i-lucide-puzzle' : 'i-lucide-clipboard-pen-line'"
          variant="subtle"
        />
        <NuxtLink
          :to="`/groups/${w.group.id}`"
          class="text-muted hover:text-primary font-semibold"
        >{{ w.group.name }}</NuxtLink>
        <span
          v-if="w.quiz"
          class="text-muted"
        >· {{ w.quiz.course }}</span>
        <span
          v-if="w.dueAt"
          class="font-semibold"
          :class="overdue && !latest ? 'text-error' : 'text-muted'"
        >· {{ t('centre.due', { date: day(w.dueAt) }) }}</span>
      </div>
      <UAlert
        v-if="w.note"
        icon="i-lucide-message-square-text"
        color="neutral"
        variant="subtle"
        :description="w.note"
      />

      <!-- A course quiz: played right here -->
      <div
        v-if="w.quiz"
        class="rounded-[var(--card-radius)] ring-2 ring-default bg-default p-4 sm:p-6"
      >
        <LmsExercisePlayer :exercise-id="w.quiz.id" />
      </div>

      <template v-else-if="task">
        <!-- The task -->
        <section
          class="rounded-[var(--card-radius)] ring-2 ring-default bg-default p-4 sm:p-5 flex flex-col gap-3"
          data-testid="task-brief"
        >
          <!-- eslint-disable-next-line vue/no-v-html -- sanitized on the server -->
          <div
            class="rich-content text-highlighted"
            v-html="task.instructions"
          />
          <div
            v-if="task.attachments.length"
            class="grid sm:grid-cols-2 gap-2"
          >
            <template
              v-for="f in task.attachments"
              :key="f.url"
            >
              <a
                v-if="isImage(f)"
                :href="mediaUrl(f.url)"
                target="_blank"
                rel="noopener"
                class="sm:col-span-2"
              >
                <img
                  :src="mediaUrl(f.url)"
                  :alt="f.name"
                  class="rounded-xl ring ring-default w-full object-contain max-h-[28rem] bg-muted"
                >
              </a>
              <AudioPlayer
                v-else-if="isAudio(f)"
                :src="mediaUrl(f.url)"
                class="sm:col-span-2"
              />
              <UButton
                v-else
                :to="mediaUrl(f.url)"
                target="_blank"
                :label="f.name"
                icon="i-lucide-file-down"
                color="neutral"
                variant="outline"
                class="justify-start"
              />
            </template>
          </div>
          <details
            v-if="task.marking.criteria.length"
            class="text-sm"
          >
            <summary class="cursor-pointer font-bold text-muted">
              {{ t('tasks.howMarked') }}
            </summary>
            <ul class="mt-2 flex flex-col gap-1">
              <li
                v-for="c in task.marking.criteria"
                :key="c.name"
              >
                <strong>{{ c.name }}</strong><span v-if="c.description"> · {{ c.description }}</span>
              </li>
            </ul>
          </details>
        </section>

        <!-- My latest hand-in -->
        <section
          v-if="latest"
          class="rounded-[var(--card-radius)] ring-2 ring-default bg-default p-4 sm:p-5 flex flex-col gap-3"
          data-testid="task-latest"
        >
          <div class="flex items-center gap-3">
            <UIcon
              :name="stateOf(latest).icon"
              class="size-7 shrink-0"
              :class="stateOf(latest).color"
            />
            <div class="flex-1 min-w-0">
              <p class="font-extrabold text-highlighted">
                {{ stateOf(latest).label }}
              </p>
              <p class="text-xs text-muted">
                {{ t('tasks.handedInAt', { date: day(latest.submittedAt) }) }}<span v-if="latest.attemptNumber > 1"> · {{ t('tasks.attemptN', { n: latest.attemptNumber }) }}</span><span v-if="latest.late"> · {{ t('tasks.lateBadge') }}</span>
              </p>
            </div>
            <div
              v-if="latest.status === 'MARKED' && latest.finalPercent != null"
              class="text-right"
            >
              <p
                class="text-2xl font-extrabold tabular-nums"
                :class="passed(latest) ? 'text-correct' : 'text-wrong'"
                data-testid="task-mark-shown"
              >
                {{ formatMark(latest.finalPercent, task.marking.scale, task.marking.passMark) }}
              </p>
            </div>
          </div>

          <div
            v-if="latest.teacherComment"
            class="rounded-xl bg-primary/8 p-3 text-sm"
          >
            <p class="text-xs font-bold text-muted mb-1">
              {{ t('tasks.teacherSays') }}
            </p>
            <p class="whitespace-pre-line text-highlighted">
              {{ latest.teacherComment }}
            </p>
          </div>

          <!-- The AI's feedback (when the task shows it) -->
          <div
            v-if="latest.ai"
            class="rounded-xl ring ring-default p-3 flex flex-col gap-2 text-sm"
            data-testid="task-ai-feedback"
          >
            <p class="font-bold flex items-center gap-1.5">
              <UIcon
                name="i-lucide-sparkles"
                class="size-4 text-primary"
              />{{ latest.status === 'MARKED' ? t('tasks.aiFeedback') : t('tasks.aiSays', { mark: formatMark(latest.ai.percent, task.marking.scale, task.marking.passMark) }) }}
            </p>
            <ul
              v-if="latest.ai.criteria.length"
              class="grid sm:grid-cols-2 gap-1.5"
            >
              <li
                v-for="c in latest.ai.criteria"
                :key="c.name"
                class="rounded-lg bg-elevated/50 px-2.5 py-1.5"
              >
                <p class="text-xs font-bold text-highlighted">
                  {{ c.name }} · {{ c.score }}/{{ c.max }}
                </p>
                <p
                  v-if="c.comment"
                  class="text-xs text-muted"
                >
                  {{ c.comment }}
                </p>
              </li>
            </ul>
            <p class="text-toned">
              {{ latest.ai.feedback }}
            </p>
            <div
              v-if="latest.ai.strengths.length || latest.ai.improvements.length"
              class="grid sm:grid-cols-2 gap-2 text-xs"
            >
              <div v-if="latest.ai.strengths.length">
                <p class="font-bold text-correct mb-0.5">
                  {{ t('tasks.strengths') }}
                </p>
                <ul class="list-disc ps-4 flex flex-col gap-0.5">
                  <li
                    v-for="(x, i) in latest.ai.strengths"
                    :key="i"
                  >
                    {{ x }}
                  </li>
                </ul>
              </div>
              <div v-if="latest.ai.improvements.length">
                <p class="font-bold text-amber-600 dark:text-amber-400 mb-0.5">
                  {{ t('tasks.improvements') }}
                </p>
                <ul class="list-disc ps-4 flex flex-col gap-0.5">
                  <li
                    v-for="(x, i) in latest.ai.improvements"
                    :key="i"
                  >
                    {{ x }}
                  </li>
                </ul>
              </div>
            </div>
            <details
              v-if="latest.ai.corrections.length"
              class="text-xs"
            >
              <summary class="cursor-pointer font-bold text-muted">
                {{ t('tasks.corrections', { n: latest.ai.corrections.length }) }}
              </summary>
              <ul class="mt-1 flex flex-col gap-1">
                <li
                  v-for="(c, i) in latest.ai.corrections"
                  :key="i"
                >
                  <s class="text-wrong">{{ c.original }}</s> → <strong class="text-correct">{{ c.corrected }}</strong> <span class="text-muted">{{ c.why }}</span>
                </li>
              </ul>
            </details>
          </div>

          <!-- What I handed in -->
          <details class="text-sm">
            <summary class="cursor-pointer font-bold text-muted">
              {{ t('tasks.myAnswer') }}
            </summary>
            <div class="mt-2 flex flex-col gap-2">
              <p
                v-if="latest.text"
                class="rounded-lg bg-elevated/40 p-3 whitespace-pre-line text-highlighted"
              >
                {{ latest.text }}
              </p>
              <AudioPlayer
                v-for="(r, i) in latest.recordings"
                :key="i"
                :src="mediaUrl(r.audioUrl)"
                compact
              />
              <UButton
                v-for="f in latest.files"
                :key="f.url"
                :to="mediaUrl(f.url)"
                target="_blank"
                :label="f.name"
                icon="i-lucide-paperclip"
                color="neutral"
                variant="ghost"
                size="sm"
                class="justify-start"
              />
            </div>
          </details>

          <UButton
            v-if="w.canHandIn?.ok && latest.status !== 'RETURNED' && !again"
            :label="t('tasks.handInAgain')"
            icon="i-lucide-rotate-ccw"
            color="neutral"
            variant="soft"
            class="self-start"
            data-testid="task-again"
            @click="again = true"
          />
          <p
            v-else-if="whyNot && latest.status !== 'MARKING'"
            class="text-xs text-muted"
          >
            {{ whyNot }}
          </p>
        </section>

        <!-- Earlier hand-ins -->
        <details
          v-if="w.submissions.length > 1"
          class="text-sm px-1"
        >
          <summary class="cursor-pointer font-bold text-muted">
            {{ t('tasks.earlier', { n: w.submissions.length - 1 }) }}
          </summary>
          <ul class="mt-2 flex flex-col gap-1.5">
            <li
              v-for="s in w.submissions.slice(1)"
              :key="s.id"
              class="flex items-center gap-2"
            >
              <UIcon
                :name="stateOf(s).icon"
                class="size-4"
                :class="stateOf(s).color"
              />
              <span class="flex-1">{{ t('tasks.attemptN', { n: s.attemptNumber }) }} · {{ day(s.submittedAt) }}</span>
              <span
                v-if="s.status === 'MARKED' && s.finalPercent != null"
                class="font-bold tabular-nums"
              >{{ formatMark(s.finalPercent, task.marking.scale, task.marking.passMark) }}</span>
              <span
                v-else
                class="text-muted text-xs"
              >{{ stateOf(s).label }}</span>
            </li>
          </ul>
        </details>

        <!-- The answer -->
        <form
          v-if="showForm"
          class="rounded-[var(--card-radius)] ring-2 ring-primary/40 bg-default p-4 sm:p-5 flex flex-col gap-4"
          data-testid="task-form"
          @submit.prevent="handIn"
        >
          <h2 class="font-extrabold text-highlighted flex items-center gap-2">
            <UIcon
              name="i-lucide-pen-line"
              class="size-5 text-primary"
            />{{ latest ? t('tasks.yourNewAnswer') : t('tasks.yourAnswer') }}
          </h2>
          <UAlert
            v-if="w.canHandIn?.late"
            icon="i-lucide-clock-alert"
            color="warning"
            variant="subtle"
            :description="t('tasks.lateWarning')"
          />

          <div
            v-if="task.response.text.on"
            class="flex flex-col gap-1.5"
          >
            <UTextarea
              v-model="text"
              :rows="10"
              autoresize
              :maxrows="30"
              :placeholder="t('tasks.writeHere')"
              class="w-full"
              data-testid="task-text"
            />
            <p
              class="text-xs flex justify-between gap-2"
              :class="wordsLow ? 'text-warning' : 'text-muted'"
            >
              <span>{{ t('quiz.wordCount', { n: words }) }}</span>
              <span>{{ wordsHint }}</span>
            </p>
          </div>

          <div
            v-if="task.response.voice.on"
            class="flex flex-col gap-3"
          >
            <TaskRecorder
              v-for="(p, i) in prompts"
              :key="i"
              v-model="recordings[i]"
              :prompt="p"
              :n="i + 1"
              :max-seconds="task.response.voice.maxSeconds"
              :prep-seconds="task.response.voice.prepSeconds ?? 0"
            />
          </div>

          <div
            v-if="task.response.files.on"
            class="flex flex-col gap-2"
          >
            <input
              ref="fileInput"
              type="file"
              multiple
              :accept="accept"
              class="hidden"
              data-testid="task-file-input"
              @change="addFiles"
            >
            <button
              type="button"
              class="rounded-xl border-2 border-dashed border-accented hover:border-primary hover:bg-primary/5 transition-colors p-4 flex flex-col items-center gap-1 text-center cursor-pointer"
              :disabled="files.length >= task.response.files.maxFiles"
              @click="fileInput?.click()"
            >
              <UIcon
                :name="uploading ? 'i-lucide-loader-circle' : 'i-lucide-upload'"
                class="size-6 text-primary"
                :class="uploading ? 'animate-spin' : ''"
              />
              <span class="text-sm font-bold text-highlighted">{{ task.response.files.kinds === 'IMAGES' ? t('tasks.uploadPhotos') : t('tasks.uploadFiles') }}</span>
              <span class="text-xs text-muted">{{ t('tasks.uploadLimits', { n: task.response.files.maxFiles, mb: task.response.files.maxSizeMb }) }}</span>
            </button>
            <div
              v-if="files.length"
              class="grid grid-cols-2 sm:grid-cols-3 gap-2"
            >
              <div
                v-for="(f, i) in files"
                :key="f.url"
                class="relative rounded-lg ring ring-default overflow-hidden bg-muted"
              >
                <img
                  v-if="isImage(f)"
                  :src="mediaUrl(f.url)"
                  :alt="f.name"
                  class="w-full h-28 object-cover"
                >
                <div
                  v-else
                  class="h-28 p-2 flex flex-col items-center justify-center gap-1 text-center"
                >
                  <UIcon
                    name="i-lucide-file"
                    class="size-6 text-muted"
                  />
                  <p class="text-xs font-semibold text-highlighted line-clamp-2 break-all">
                    {{ f.name }}
                  </p>
                  <p class="text-[11px] text-muted">
                    {{ fileSize(f.size) }}
                  </p>
                </div>
                <UButton
                  icon="i-lucide-x"
                  size="xs"
                  color="neutral"
                  class="absolute top-1 end-1"
                  :aria-label="t('common.remove')"
                  @click="files.splice(i, 1)"
                />
              </div>
            </div>
          </div>

          <div class="flex flex-wrap items-center justify-end gap-2">
            <UButton
              v-if="again"
              :label="t('common.cancel')"
              color="neutral"
              variant="ghost"
              @click="again = false"
            />
            <UButton
              type="submit"
              :label="t('tasks.handIn')"
              icon="i-lucide-send"
              size="lg"
              :loading="sending"
              :disabled="!hasAnswer || uploading > 0"
              data-testid="task-submit"
            />
          </div>
        </form>
        <UAlert
          v-else-if="!latest && whyNot"
          icon="i-lucide-lock"
          color="neutral"
          variant="subtle"
          :description="whyNot"
        />
      </template>
    </div>
  </AppPage>
</template>
