<script setup lang="ts">
import type { TaskAiReview, TaskAttachment, TaskMarking, TaskRecording } from '#shared/utils/tasks'

/**
 * The teacher's look at a task hand-in: the student's text, recordings and files, the AI's review
 * (criteria, feedback, corrections, what it heard or read), and the teacher's mark on the task's
 * scale (from the AI's), with a comment — or a return for a redo.
 */
const props = defineProps<{ submissionId: string | null }>()
const emit = defineEmits<{ saved: [] }>()
const open = defineModel<boolean>('open', { default: false })
const { t } = useI18n()
const toast = useToast()

interface Detail {
  id: string
  status: string
  text: string | null
  recordings: TaskRecording[]
  files: TaskAttachment[]
  ai: TaskAiReview | null
  aiPercent: number | null
  teacherPercent: number | null
  teacherComment: string | null
  finalPercent: number | null
  late: boolean
  attemptNumber: number
  submittedAt: string
  student: { id: string, name: string, avatarUrl: string | null }
  task: { id: string, title: string, instructions: string | null, marking: TaskMarking }
  group: { name: string }
}
const d = ref<Detail | null>(null)
const loading = ref(false)
const mark = ref<number>(0)
const passed = ref(true)
const comment = ref('')
const busy = ref<'MARK' | 'RETURN' | 'AI' | null>(null)

const scale = computed(() => d.value?.task.marking.scale ?? 'PERCENT')
/** A percentage as a value on the task's scale, for the mark field. */
function onScale(p: number | null) {
  if (p == null) return 0
  return scale.value === 'BAND' ? percentToBand(p) : scale.value === 'OUT_OF_75' ? percentTo75(p) : Math.round(p)
}
async function load() {
  if (!props.submissionId) return
  loading.value = true
  try {
    d.value = await $fetch<Detail>(`/api/task-submissions/${props.submissionId}`)
    const start = d.value.teacherPercent ?? d.value.aiPercent
    mark.value = onScale(start)
    passed.value = (start ?? 0) >= d.value.task.marking.passMark
    comment.value = d.value.teacherComment ?? ''
  } catch (e) {
    toast.add({ title: t('res.notLoaded'), description: errorMessage(e), color: 'error' })
    open.value = false
  } finally {
    loading.value = false
  }
}
watch([open, () => props.submissionId], ([o]) => { if (o) load() }, { immediate: true })
// While the AI is marking, look again every few seconds.
let poll: ReturnType<typeof setInterval> | null = null
watch(() => d.value?.status, (s) => {
  if (poll) clearInterval(poll)
  poll = s === 'MARKING' && open.value ? setInterval(load, 4000) : null
})
onBeforeUnmount(() => { if (poll) clearInterval(poll) })

async function act(action: 'MARK' | 'RETURN') {
  if (!d.value) return
  busy.value = action
  try {
    const value = scale.value === 'PASS_FAIL' ? (passed.value ? 1 : 0) : mark.value
    await $fetch(`/api/task-submissions/${d.value.id}`, { method: 'PATCH', body: action === 'RETURN' ? { action, comment: comment.value } : { mark: value, comment: comment.value } })
    toast.add({ title: action === 'RETURN' ? t('tasks.returned') : t('tasks.markSaved'), color: 'success' })
    emit('saved')
    open.value = false
  } catch (e) {
    toast.add({ title: t('common.notSaved'), description: errorMessage(e), color: 'error' })
  } finally {
    busy.value = null
  }
}
async function askAi() {
  if (!d.value) return
  busy.value = 'AI'
  try {
    await $fetch(`/api/task-submissions/${d.value.id}/ai`, { method: 'POST' })
    await load()
  } catch (e) {
    toast.add({ title: t('tasks.aiFailed'), description: errorMessage(e), color: 'error' })
  } finally {
    busy.value = null
  }
}
const isImage = (f: TaskAttachment) => (f.type ?? '').startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(f.url)
const isAudio = (f: TaskAttachment) => (f.type ?? '').startsWith('audio/')
const max = computed(() => (scale.value === 'BAND' ? 9 : scale.value === 'OUT_OF_75' ? 75 : 100))
const words = computed(() => (d.value?.text?.trim().match(/\S+/g) ?? []).length)
</script>

<template>
  <UModal
    v-model:open="open"
    :title="d ? `${d.student.name} · ${d.task.title}` : t('tasks.review')"
    :description="d ? `${d.group.name} · ${t('tasks.attemptN', { n: d.attemptNumber })}${d.late ? ` · ${t('tasks.lateBadge')}` : ''}` : undefined"
    :ui="{ content: 'sm:max-w-5xl' }"
  >
    <template #body>
      <USkeleton
        v-if="loading && !d"
        class="h-64 rounded-lg"
      />
      <div
        v-else-if="d"
        class="grid lg:grid-cols-[1fr_20rem] gap-5"
        data-testid="task-review"
      >
        <!-- The student's work -->
        <div class="flex flex-col gap-4 min-w-0">
          <details class="rounded-lg ring ring-default p-2.5 text-sm">
            <summary class="cursor-pointer font-bold text-muted">
              {{ t('tasks.theTask') }}
            </summary>
            <!-- eslint-disable-next-line vue/no-v-html -- sanitized on the server -->
            <div
              class="rich-content mt-2 text-toned"
              v-html="d.task.instructions"
            />
          </details>
          <div
            v-if="d.text"
            class="rounded-lg bg-elevated/40 p-3 text-sm whitespace-pre-line text-highlighted"
          >
            {{ d.text }}
            <p class="text-xs text-muted mt-2">
              {{ t('quiz.wordCount', { n: words }) }}
            </p>
          </div>
          <div
            v-for="(r, i) in d.recordings"
            :key="i"
            class="flex flex-col gap-1"
          >
            <p
              v-if="r.prompt"
              class="text-xs font-bold text-muted"
            >
              {{ r.prompt }}
            </p>
            <AudioPlayer
              :src="mediaUrl(r.audioUrl)"
              compact
            />
          </div>
          <div
            v-if="d.files.length"
            class="grid sm:grid-cols-2 gap-2"
          >
            <template
              v-for="f in d.files"
              :key="f.url"
            >
              <a
                v-if="isImage(f)"
                :href="mediaUrl(f.url)"
                target="_blank"
                rel="noopener"
              >
                <img
                  :src="mediaUrl(f.url)"
                  :alt="f.name"
                  class="rounded-lg ring ring-default w-full object-contain max-h-80 bg-muted"
                >
              </a>
              <AudioPlayer
                v-else-if="isAudio(f)"
                :src="mediaUrl(f.url)"
                compact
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
          <div
            v-if="d.ai?.transcripts?.length || d.ai?.photoText"
            class="rounded-lg ring ring-default p-3 text-sm flex flex-col gap-2"
          >
            <p class="text-xs font-bold text-muted">
              {{ t('tasks.aiHeardRead') }}
            </p>
            <p
              v-for="(tr, i) in d.ai.transcripts ?? []"
              :key="i"
              class="italic text-toned"
            >
              “{{ tr.text }}”
            </p>
            <p
              v-if="d.ai.photoText"
              class="whitespace-pre-line text-toned"
            >
              {{ d.ai.photoText }}
            </p>
          </div>
        </div>

        <!-- The AI's review and the teacher's mark -->
        <div class="flex flex-col gap-3">
          <div
            v-if="d.status === 'MARKING'"
            class="rounded-lg bg-primary/10 p-3 text-sm font-bold text-primary flex items-center gap-2"
          >
            <UIcon
              name="i-lucide-loader-circle"
              class="size-4 animate-spin"
            />{{ t('tasks.aiMarking') }}
          </div>
          <div
            v-else-if="d.status === 'AI_FAILED' && d.task.marking.mode !== 'TEACHER_ONLY'"
            class="rounded-lg bg-warning/10 p-3 text-sm flex flex-col gap-2"
          >
            <p class="font-bold text-amber-800 dark:text-amber-200">
              {{ t('tasks.aiCouldNot') }}
            </p>
            <UButton
              :label="t('tasks.askAi')"
              icon="i-lucide-sparkles"
              size="xs"
              variant="soft"
              :loading="busy === 'AI'"
              class="self-start"
              @click="askAi"
            />
          </div>
          <div
            v-if="d.ai"
            class="rounded-lg ring ring-default p-3 flex flex-col gap-2 text-sm"
            data-testid="task-ai"
          >
            <p class="font-bold flex items-center gap-1.5">
              <UIcon
                name="i-lucide-sparkles"
                class="size-4 text-primary"
              />{{ t('tasks.aiSays', { mark: formatMark(d.ai.percent, scale, d.task.marking.passMark) }) }}
            </p>
            <ul class="flex flex-col gap-1">
              <li
                v-for="c in d.ai.criteria"
                :key="c.name"
                class="text-xs"
              >
                <strong>{{ c.name }} {{ c.score }}/{{ c.max }}</strong><span v-if="c.comment"> · {{ c.comment }}</span>
              </li>
            </ul>
            <p class="text-xs text-toned">
              {{ d.ai.feedback }}
            </p>
            <ul
              v-if="d.ai.keyPoints?.length"
              class="text-xs flex flex-col gap-0.5"
            >
              <li
                v-for="k in d.ai.keyPoints"
                :key="k.point"
              >
                {{ k.covered === 'YES' ? '✓' : k.covered === 'PARTLY' ? '~' : '✗' }} {{ k.point }}
              </li>
            </ul>
            <details
              v-if="d.ai.corrections.length"
              class="text-xs"
            >
              <summary class="cursor-pointer font-bold text-muted">
                {{ t('tasks.corrections', { n: d.ai.corrections.length }) }}
              </summary>
              <ul class="mt-1 flex flex-col gap-1">
                <li
                  v-for="(c, i) in d.ai.corrections"
                  :key="i"
                >
                  <s class="text-wrong">{{ c.original }}</s> → <strong class="text-correct">{{ c.corrected }}</strong> <span class="text-muted">{{ c.why }}</span>
                </li>
              </ul>
            </details>
          </div>

          <div class="rounded-lg ring ring-default p-3 flex flex-col gap-3">
            <UFormField
              v-if="scale !== 'PASS_FAIL'"
              :label="t('tasks.yourMark', { max })"
            >
              <UInputNumber
                v-model="mark"
                :min="0"
                :max="max"
                :step="scale === 'BAND' ? 0.5 : 1"
                class="w-full"
                data-testid="task-mark"
              />
            </UFormField>
            <USwitch
              v-else
              v-model="passed"
              :label="passed ? t('tasks.passed') : t('tasks.notPassed')"
            />
            <UFormField :label="t('res.comment')">
              <UTextarea
                v-model="comment"
                :rows="3"
                :placeholder="t('res.commentPlaceholder')"
                class="w-full"
              />
            </UFormField>
            <div class="flex flex-wrap gap-2 justify-end">
              <UButton
                :label="t('tasks.returnRedo')"
                icon="i-lucide-undo-2"
                color="neutral"
                variant="outline"
                :loading="busy === 'RETURN'"
                :disabled="d.status === 'MARKING'"
                data-testid="task-return"
                @click="act('RETURN')"
              />
              <UButton
                :label="d.status === 'MARKED' ? t('res.updateMark') : t('tasks.confirmMark')"
                icon="i-lucide-check"
                :loading="busy === 'MARK'"
                data-testid="task-confirm"
                @click="act('MARK')"
              />
            </div>
          </div>
        </div>
      </div>
    </template>
  </UModal>
</template>
