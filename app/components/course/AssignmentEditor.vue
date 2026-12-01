<script setup lang="ts">
import type { AssignmentAttachment, AssignmentConfig, AssignmentSubmissionDto } from '#shared/utils/lms'
import { DEFAULT_ASSIGNMENT_CONFIG } from '#shared/utils/lms'
import type { EditableLesson } from '~/components/course/LessonEditor.vue'
import { downloadBlob, saveBlob, uploadFile } from '~/services/http'

/**
 * Tutor LMS-style Assignment Editor + Submissions Grading Panel:
 * - Settings & Content: title, unit/topic, rich instructions, reference attachments, deadline,
 *   allow late, total points, pass points, max file size (MB), upload limit (files),
 *   resubmission attempts count, and required-for-completion flag.
 * - Submissions: view all student submissions, download attachments, enter points & feedback,
 *   grade or request revision.
 */
const props = defineProps<{
  courseId: string
  assignment: EditableLesson | null
  modules?: Array<{ id: string, title: string }>
  defaultModuleId?: string | null
  initialTab?: 'settings' | 'submissions'
}>()
const emit = defineEmits<{ saved: [id: string], close: [] }>()
const { t } = useI18n()
const toast = useToast()

const toLocalInput = (iso?: string | null) => {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}

const initCfg: AssignmentConfig = { ...DEFAULT_ASSIGNMENT_CONFIG, ...(props.assignment?.assignmentConfig ?? {}) }

const tab = ref<'settings' | 'submissions'>(props.assignment && props.initialTab === 'submissions' ? 'submissions' : 'settings')
const tabs = computed(() => [
  { label: t('assignment.tabDetails'), value: 'settings', icon: 'i-lucide-clipboard-pen' },
  ...(props.assignment
    ? [{ label: t('assignment.tabSubmissions'), value: 'submissions', icon: 'i-lucide-inbox', badge: props.assignment.submissionCount || undefined }]
    : [])
])

const form = reactive({
  moduleId: props.assignment ? (props.assignment.moduleId ?? 'NONE') : (props.defaultModuleId ?? props.modules?.[0]?.id ?? 'NONE'),
  title: props.assignment?.title ?? '',
  summary: props.assignment?.summary ?? '',
  body: props.assignment?.body ?? '',
  files: [...(props.assignment?.files ?? [])] as AssignmentAttachment[],
  deadline: toLocalInput(initCfg.deadline),
  totalPoints: initCfg.totalPoints,
  passPoints: initCfg.passPoints,
  maxFileSizeMb: initCfg.maxFileSizeMb,
  maxFiles: initCfg.maxFiles,
  maxResubmissions: initCfg.maxResubmissions as number | undefined,
  allowLate: initCfg.allowLate,
  requiredForCompletion: initCfg.requiredForCompletion
})

const moduleOptions = computed(() => [
  { label: t('builder.noTopic'), value: 'NONE' },
  ...(props.modules ?? []).map(m => ({ label: m.title, value: m.id }))
])

const uploading = ref(false)
const localReferenceFiles = new Map<string, File>()
async function onUploadAttachment(e: Event) {
  const list = [...((e.target as HTMLInputElement).files ?? [])]
  if (!list.length) return
  uploading.value = true
  try {
    for (const file of list) {
      const up = await uploadFile(file, { purpose: 'assignment-file' })
      localReferenceFiles.set(up.url, file)
      form.files.push({ name: file.name, url: up.url, size: file.size })
    }
    toast.add({ title: t('assignment.fileUploaded'), color: 'success' })
  } catch (err) {
    toast.add({ title: t('courses.notUploaded'), description: errorMessage(err), color: 'error' })
  } finally {
    uploading.value = false
    ;(e.target as HTMLInputElement).value = ''
  }
}

async function downloadReferenceFile(file: AssignmentAttachment) {
  const local = localReferenceFiles.get(file.url)
  if (local) {
    saveBlob(local, file.name)
    return
  }
  const savedIndex = (props.assignment?.files ?? []).findIndex(f => f.url === file.url)
  if (!props.assignment || savedIndex < 0) return
  const key = `ref:${file.url}`
  if (downloadingKey.value === key) return
  downloadingKey.value = key
  try {
    await downloadBlob(`/api/course-lessons/${props.assignment.id}/files/${savedIndex}`, file.name)
  } catch (e) {
    toast.add({ title: t('res.notLoaded'), description: errorMessage(e), color: 'error' })
  } finally {
    downloadingKey.value = null
  }
}

const sizeText = (n: number | null) => (n == null ? '' : n > 1_048_576 ? `${(n / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`)

const saving = ref(false)
async function save() {
  if (!form.title.trim()) return
  saving.value = true
  try {
    const payload = {
      itemType: 'ASSIGNMENT',
      moduleId: form.moduleId === 'NONE' ? null : form.moduleId,
      title: form.title.trim(),
      summary: form.summary.trim() || null,
      body: form.body || null,
      files: form.files,
      assignmentConfig: {
        deadline: form.deadline ? new Date(form.deadline).toISOString() : null,
        totalPoints: Number(form.totalPoints) || 10,
        passPoints: Math.min(Number(form.passPoints) || 0, Number(form.totalPoints) || 10),
        maxFileSizeMb: Number(form.maxFileSizeMb) || 10,
        maxFiles: Math.max(0, Number(form.maxFiles) || 0),
        maxResubmissions: form.maxResubmissions === undefined || form.maxResubmissions === null ? null : Math.max(0, Number(form.maxResubmissions)),
        allowLate: form.allowLate,
        requiredForCompletion: form.requiredForCompletion
      }
    }
    let id: string
    if (props.assignment) {
      const res = await $fetch<{ id: string }>(`/api/course-lessons/${props.assignment.id}`, { method: 'PATCH', body: payload })
      id = res.id
    } else {
      const res = await $fetch<{ id: string }>(`/api/courses/${props.courseId}/lessons`, { method: 'POST', body: payload })
      id = res.id
    }
    toast.add({ title: t('courses.saved'), color: 'success' })
    emit('saved', id)
  } catch (e) {
    toast.add({ title: t('common.notSaved'), description: errorMessage(e), color: 'error' })
  } finally {
    saving.value = false
  }
}

// ---- Submissions Grading Tab ----
const submissions = ref<AssignmentSubmissionDto[]>([])
const loadingSubs = ref(false)
const gradeDrafts = reactive<Record<string, { score: number | undefined, feedback: string }>>({})
const gradingId = ref<string | null>(null)

async function loadSubmissions() {
  if (!props.assignment) return
  loadingSubs.value = true
  try {
    const res = await $fetch<{ config: AssignmentConfig, submissions: AssignmentSubmissionDto[] }>(`/api/course-lessons/${props.assignment.id}/submissions`)
    submissions.value = res.submissions
    for (const s of res.submissions) {
      gradeDrafts[s.id] = { score: s.score ?? undefined, feedback: s.feedback ?? '' }
    }
  } catch (e) {
    toast.add({ title: t('res.notLoaded'), description: errorMessage(e), color: 'error' })
  } finally {
    loadingSubs.value = false
  }
}

watch(tab, (v) => {
  if (v === 'submissions' && props.assignment) loadSubmissions()
}, { immediate: true })

async function submitGrade(sub: AssignmentSubmissionDto, status: 'GRADED' | 'REVISION_REQUESTED') {
  const draft = gradeDrafts[sub.id]
  if (!draft) return
  gradingId.value = sub.id
  try {
    await $fetch(`/api/course-assignments/submissions/${sub.id}`, {
      method: 'PATCH',
      body: {
        status,
        score: draft.score,
        feedback: draft.feedback.trim() || null
      }
    })
    toast.add({ title: status === 'GRADED' ? t('assignment.gradedToast') : t('assignment.revisionToast'), color: 'success' })
    await loadSubmissions()
    emit('saved', props.assignment!.id)
  } catch (e) {
    toast.add({ title: t('common.notSaved'), description: errorMessage(e), color: 'error' })
  } finally {
    gradingId.value = null
  }
}

const downloadingKey = ref<string | null>(null)
async function downloadSubmissionFile(subId: string, index: number, name: string) {
  const key = `${subId}:${index}`
  if (downloadingKey.value === key) return
  downloadingKey.value = key
  try {
    await downloadBlob(`/api/course-assignments/submissions/${subId}/files/${index}`, name)
  } catch (e) {
    toast.add({ title: t('res.notLoaded'), description: errorMessage(e), color: 'error' })
  } finally {
    downloadingKey.value = null
  }
}

const fmtDate = (iso: string) => new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
</script>

<template>
  <div class="flex flex-col gap-4">
    <UTabs
      v-if="assignment"
      v-model="tab"
      :items="tabs"
      :content="false"
      size="sm"
    />

    <!-- DETAILS & SETTINGS TAB -->
    <form
      v-if="tab === 'settings'"
      class="flex flex-col gap-4"
      @submit.prevent="save"
    >
      <div class="grid sm:grid-cols-3 gap-3">
        <UFormField
          :label="t('assignment.titleLabel')"
          required
          class="sm:col-span-2"
        >
          <UInput
            v-model="form.title"
            :placeholder="t('assignment.titlePlaceholder')"
            class="w-full"
            data-testid="assignment-title"
          />
        </UFormField>
        <UFormField :label="t('builder.topic')">
          <USelect
            v-model="form.moduleId"
            :items="moduleOptions"
            class="w-full"
          />
        </UFormField>
      </div>

      <UFormField :label="t('assignment.contentLabel')">
        <BuilderRichEditor
          v-model="form.body"
          :placeholder="t('assignment.contentPlaceholder')"
        />
      </UFormField>

      <!-- Attachments -->
      <UFormField
        :label="t('assignment.attachmentsLabel')"
        :help="t('assignment.attachmentsHelp')"
      >
        <div class="flex flex-col gap-2">
          <label class="inline-block self-start cursor-pointer">
            <UButton
              as="span"
              :label="uploading ? t('qe.uploading') : t('assignment.uploadAttachment')"
              icon="i-lucide-paperclip"
              color="neutral"
              variant="outline"
              size="sm"
              :loading="uploading"
            />
            <input
              type="file"
              multiple
              class="hidden"
              @change="onUploadAttachment"
            >
          </label>
          <ul
            v-if="form.files.length"
            class="flex flex-col gap-1.5"
          >
            <li
              v-for="(f, fi) in form.files"
              :key="`${f.url}-${fi}`"
              class="flex items-center justify-between gap-2 rounded-lg bg-elevated/50 ring ring-default px-3 py-1.5 text-sm"
            >
              <button
                type="button"
                class="flex items-center gap-2 min-w-0 truncate hover:text-primary cursor-pointer text-start"
                @click="downloadReferenceFile(f)"
              >
                <UIcon
                  :name="downloadingKey === `ref:${f.url}` ? 'i-lucide-loader-circle' : 'i-lucide-download'"
                  class="size-4 text-muted shrink-0"
                  :class="downloadingKey === `ref:${f.url}` ? 'animate-spin' : ''"
                />
                <span class="truncate">{{ f.name }}</span>
                <span
                  v-if="sizeText(f.size)"
                  class="text-xs text-muted shrink-0"
                >({{ sizeText(f.size) }})</span>
              </button>
              <UButton
                icon="i-lucide-x"
                size="xs"
                color="error"
                variant="ghost"
                @click="form.files.splice(fi, 1)"
              />
            </li>
          </ul>
        </div>
      </UFormField>

      <USeparator />

      <!-- Grading & Deadline -->
      <div class="grid sm:grid-cols-3 gap-3">
        <UFormField
          :label="t('assignment.deadline')"
          :help="t('assignment.deadlineHelp')"
        >
          <UInput
            v-model="form.deadline"
            type="datetime-local"
            class="w-full"
          />
        </UFormField>
        <UFormField :label="t('assignment.totalPoints')">
          <UInputNumber
            v-model="form.totalPoints"
            :min="1"
            :max="1000"
            class="w-full"
          />
        </UFormField>
        <UFormField :label="t('assignment.passPoints')">
          <UInputNumber
            v-model="form.passPoints"
            :min="0"
            :max="form.totalPoints || 1000"
            class="w-full"
          />
        </UFormField>
      </div>

      <!-- File Size, Upload Limit & Resubmissions -->
      <div class="grid sm:grid-cols-3 gap-3">
        <UFormField
          :label="t('assignment.maxFileSize')"
          :help="t('assignment.maxFileSizeHelp')"
        >
          <UInputNumber
            v-model="form.maxFileSizeMb"
            :min="1"
            :max="100"
            class="w-full"
          />
        </UFormField>
        <UFormField
          :label="t('assignment.uploadLimit')"
          :help="t('assignment.uploadLimitHelp')"
        >
          <UInputNumber
            v-model="form.maxFiles"
            :min="0"
            :max="20"
            class="w-full"
          />
        </UFormField>
        <UFormField
          :label="t('assignment.resubmissions')"
          :help="t('assignment.resubmissionsHelp')"
        >
          <UInputNumber
            v-model="form.maxResubmissions"
            :min="0"
            :max="50"
            :placeholder="t('assignment.unlimited')"
            class="w-full"
          />
        </UFormField>
      </div>

      <div class="flex flex-col gap-2">
        <USwitch
          v-model="form.allowLate"
          :label="t('assignment.allowLate')"
          :description="t('assignment.allowLateHelp')"
        />
        <USwitch
          v-model="form.requiredForCompletion"
          :label="t('xe.required')"
          :description="t('assignment.requiredHelp')"
        />
      </div>

      <div class="flex justify-end gap-2 pt-2">
        <UButton
          :label="t('common.cancel')"
          color="neutral"
          variant="ghost"
          @click="emit('close')"
        />
        <UButton
          type="submit"
          :label="t('common.save')"
          :loading="saving"
          :disabled="!form.title.trim()"
          data-testid="assignment-save"
        />
      </div>
    </form>

    <!-- SUBMISSIONS GRADING TAB -->
    <div
      v-else
      class="flex flex-col gap-3"
    >
      <USkeleton
        v-if="loadingSubs"
        class="h-40 rounded-xl"
      />
      <UEmpty
        v-else-if="!submissions.length"
        icon="i-lucide-inbox"
        :title="t('assignment.noSubmissions')"
        :description="t('assignment.noSubmissionsText')"
        variant="naked"
      />
      <UCard
        v-for="sub in submissions"
        :key="sub.id"
        variant="outline"
        :ui="{ body: 'flex flex-col gap-3' }"
        data-testid="assignment-submission-card"
      >
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2.5">
            <UAvatar
              :src="sub.studentAvatarUrl ?? undefined"
              :alt="sub.studentName || 'Student'"
              size="sm"
            />
            <div>
              <p class="font-semibold text-highlighted text-sm">
                {{ sub.studentName }}
              </p>
              <p class="text-xs text-muted">
                {{ t('assignment.attemptN', { n: sub.attemptNumber }) }} · {{ fmtDate(sub.submittedAt) }}
              </p>
            </div>
          </div>
          <div class="flex flex-wrap items-center gap-1.5">
            <UBadge
              v-if="sub.isLate"
              :label="t('assignment.late')"
              color="warning"
              variant="soft"
              size="xs"
            />
            <UBadge
              :label="sub.status === 'GRADED' ? (sub.passed ? `${sub.score}/${form.totalPoints} · ${t('quiz.passedBadge')}` : `${sub.score}/${form.totalPoints} · ${t('quiz.notPassedBadge')}`) : sub.status === 'REVISION_REQUESTED' ? t('assignment.revisionRequested') : t('assignment.submitted')"
              :color="sub.status === 'GRADED' ? (sub.passed ? 'success' : 'error') : sub.status === 'REVISION_REQUESTED' ? 'warning' : 'info'"
              variant="subtle"
              size="sm"
            />
          </div>
        </div>

        <div
          v-if="sub.content"
          class="rounded-lg bg-elevated/40 p-3 text-sm rich-content"
          v-html="sub.content"
        />

        <div
          v-if="sub.attachments.length"
          class="flex flex-wrap gap-2"
        >
          <UButton
            v-for="(a, ai) in sub.attachments"
            :key="`${sub.id}-att-${ai}`"
            type="button"
            size="xs"
            color="neutral"
            variant="outline"
            icon="i-lucide-file-text"
            trailing-icon="i-lucide-download"
            :loading="downloadingKey === `${sub.id}:${ai}`"
            :label="sizeText(a.size) ? `${a.name} (${sizeText(a.size)})` : a.name"
            data-testid="assignment-submission-download"
            @click="downloadSubmissionFile(sub.id, ai, a.name)"
          />
        </div>

        <div
          v-if="gradeDrafts[sub.id]"
          class="grid sm:grid-cols-[8rem_1fr] gap-2.5 pt-2 border-t border-default"
        >
          <UFormField :label="`${t('assignment.score')} (/${form.totalPoints})`">
            <UInputNumber
              v-model="gradeDrafts[sub.id]!.score"
              :min="0"
              :max="form.totalPoints"
              size="sm"
              class="w-full"
            />
          </UFormField>
          <UFormField :label="t('assignment.feedback')">
            <UTextarea
              v-model="gradeDrafts[sub.id]!.feedback"
              :rows="2"
              autoresize
              size="sm"
              class="w-full"
            />
          </UFormField>
        </div>

        <div class="flex flex-wrap justify-end gap-2">
          <UButton
            :label="t('assignment.requestRevision')"
            icon="i-lucide-rotate-ccw"
            size="xs"
            color="warning"
            variant="soft"
            :loading="gradingId === sub.id"
            @click="submitGrade(sub, 'REVISION_REQUESTED')"
          />
          <UButton
            :label="t('assignment.saveGrade')"
            icon="i-lucide-check"
            size="xs"
            :loading="gradingId === sub.id"
            @click="submitGrade(sub, 'GRADED')"
          />
        </div>
      </UCard>
    </div>
  </div>
</template>
