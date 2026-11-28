<script setup lang="ts">
import type { AssignmentAttachment, AssignmentConfig, AssignmentSubmissionDto } from '#shared/utils/lms'
import { uploadFile } from '~/services/http'

/**
 * Student (and Teacher/Admin Preview) view for a top-level course ASSIGNMENT item:
 * - Shows deadline, total/pass points, upload limit, max file size, and resubmissions counter
 * - Rich assignment instructions & downloadable teacher attachments
 * - Multi-file + rich text submission form enforcing file size, upload count, deadline & resubmission limits
 * - Chronological submission history with teacher score, pass/fail status & feedback
 * - Teacher/admin quick button to open grading panel
 */
const props = defineProps<{
  courseId: string
  lessonId: string
  title: string
  body: string | null
  files: AssignmentAttachment[]
  config: AssignmentConfig
  submissions: AssignmentSubmissionDto[]
  teaches: boolean
  stats?: { total: number, pending: number } | null
}>()

const emit = defineEmits<{ submitted: [] }>()
const { t } = useI18n()
const toast = useToast()

const now = computed(() => Date.now())
const deadlinePassed = computed(() => !!props.config.deadline && now.value > new Date(props.config.deadline).getTime())
const maxTotalSubmissions = computed(() => (props.config.maxResubmissions === null ? null : props.config.maxResubmissions + 1))
const usedSubmissions = computed(() => props.submissions.length)
const remainingSubmissions = computed(() => (maxTotalSubmissions.value === null ? null : Math.max(0, maxTotalSubmissions.value - usedSubmissions.value)))
const latestSub = computed(() => props.submissions[0] ?? null)
const hasPassed = computed(() => props.submissions.some(s => s.passed))

const canSubmit = computed(() => {
  if (props.teaches) return true
  if (deadlinePassed.value && !props.config.allowLate) return false
  if (remainingSubmissions.value !== null && remainingSubmissions.value <= 0) return false
  return true
})

const showForm = ref(!props.submissions.length)
watch(() => props.submissions.length, (n) => {
  if (n === 0) showForm.value = true
})

const answerContent = ref('')
const attachments = ref<AssignmentAttachment[]>([])
const uploading = ref(false)
const submitting = ref(false)

async function onPickFiles(e: Event) {
  const picked = [...((e.target as HTMLInputElement).files ?? [])]
  if (!picked.length) return
  const maxBytes = props.config.maxFileSizeMb * 1024 * 1024
  if (attachments.value.length + picked.length > props.config.maxFiles) {
    toast.add({ title: t('assignment.tooManyFiles', { n: props.config.maxFiles }), color: 'warning' })
    ;(e.target as HTMLInputElement).value = ''
    return
  }
  for (const f of picked) {
    if (f.size > maxBytes) {
      toast.add({ title: t('assignment.fileTooBig', { mb: props.config.maxFileSizeMb, name: f.name }), color: 'error' })
      ;(e.target as HTMLInputElement).value = ''
      return
    }
  }
  uploading.value = true
  try {
    for (const file of picked) {
      const up = await uploadFile(file, { purpose: 'assignment-submission' })
      attachments.value.push({ name: file.name, url: up.url, size: file.size })
    }
  } catch (err) {
    toast.add({ title: t('courses.notUploaded'), description: errorMessage(err), color: 'error' })
  } finally {
    uploading.value = false
    ;(e.target as HTMLInputElement).value = ''
  }
}

async function submit() {
  if (!answerContent.value.trim() && !attachments.value.length) {
    toast.add({ title: t('assignment.needAnswerOrFile'), color: 'warning' })
    return
  }
  submitting.value = true
  try {
    await $fetch(`/api/course-lessons/${props.lessonId}/submissions`, {
      method: 'POST',
      body: {
        content: answerContent.value.trim() || null,
        attachments: attachments.value
      }
    })
    answerContent.value = ''
    attachments.value = []
    showForm.value = false
    toast.add({ title: t('assignment.submittedToast'), color: 'success' })
    emit('submitted')
  } catch (err) {
    toast.add({ title: t('common.notSaved'), description: errorMessage(err), color: 'error' })
  } finally {
    submitting.value = false
  }
}

const sizeText = (n: number | null) => (n == null ? '' : n > 1_048_576 ? `${(n / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`)
const fmtDate = (iso: string) => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
</script>

<template>
  <div
    class="flex flex-col gap-5"
    data-testid="assignment-player"
  >
    <!-- Teacher/Admin Submissions Bar -->
    <UAlert
      v-if="teaches && stats"
      icon="i-lucide-inbox"
      color="info"
      variant="subtle"
      :title="t('assignment.teacherSubmissionsBar', { total: stats.total, pending: stats.pending })"
    >
      <template #actions>
        <UButton
          :to="`/courses/manage/${courseId}?lesson=${lessonId}&sub=1`"
          :label="t('assignment.gradeSubmissions')"
          icon="i-lucide-clipboard-check"
          size="xs"
        />
      </template>
    </UAlert>

    <!-- Assignment Specifications Strip -->
    <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
      <UCard :ui="{ body: 'p-3' }">
        <p class="text-[11px] font-semibold uppercase tracking-wide text-muted">
          {{ t('assignment.pointsBadge') }}
        </p>
        <p class="text-lg font-bold text-highlighted tabular-nums mt-0.5">
          {{ config.totalPoints }}
          <span class="text-xs font-normal text-muted">({{ t('assignment.passAt', { n: config.passPoints }) }})</span>
        </p>
      </UCard>

      <UCard :ui="{ body: 'p-3' }">
        <p class="text-[11px] font-semibold uppercase tracking-wide text-muted">
          {{ t('assignment.deadline') }}
        </p>
        <p
          class="text-sm font-semibold mt-1"
          :class="deadlinePassed ? 'text-error' : 'text-highlighted'"
        >
          {{ config.deadline ? fmtDate(config.deadline) : t('assignment.noDeadline') }}
        </p>
      </UCard>

      <UCard :ui="{ body: 'p-3' }">
        <p class="text-[11px] font-semibold uppercase tracking-wide text-muted">
          {{ t('assignment.fileRules') }}
        </p>
        <p class="text-sm font-semibold text-highlighted mt-1">
          {{ config.maxFiles ? t('assignment.fileRulesText', { files: config.maxFiles, mb: config.maxFileSizeMb }) : t('assignment.textOnly') }}
        </p>
      </UCard>

      <UCard :ui="{ body: 'p-3' }">
        <p class="text-[11px] font-semibold uppercase tracking-wide text-muted">
          {{ t('assignment.resubmissions') }}
        </p>
        <p class="text-sm font-semibold text-highlighted mt-1 tabular-nums">
          {{ maxTotalSubmissions === null ? t('assignment.unlimited') : `${usedSubmissions} / ${maxTotalSubmissions}` }}
        </p>
      </UCard>
    </div>

    <!-- Instructions Content -->
    <UCard v-if="body">
      <div
        class="rich-content leading-7"
        v-html="body"
      />
    </UCard>

    <!-- Teacher Reference Attachments -->
    <UCard
      v-if="files.length"
      :ui="{ body: 'flex flex-col gap-2' }"
    >
      <template #header>
        <div class="flex items-center gap-2 font-semibold text-sm text-highlighted">
          <UIcon
            name="i-lucide-paperclip"
            class="size-4 text-muted"
          />
          {{ t('assignment.attachmentsLabel') }}
        </div>
      </template>
      <UButton
        v-for="(f, i) in files"
        :key="`${f.url}-${i}`"
        :to="f.url"
        target="_blank"
        rel="noopener"
        external
        color="neutral"
        variant="outline"
        icon="i-lucide-file-text"
        trailing-icon="i-lucide-download"
        :label="sizeText(f.size) ? `${f.name} (${sizeText(f.size)})` : f.name"
        block
        :ui="{ base: 'justify-between' }"
      />
    </UCard>

    <!-- Current Status Banner -->
    <UAlert
      v-if="latestSub"
      :color="latestSub.status === 'GRADED' ? (latestSub.passed ? 'success' : 'error') : latestSub.status === 'REVISION_REQUESTED' ? 'warning' : 'info'"
      variant="subtle"
      :icon="latestSub.status === 'GRADED' ? (latestSub.passed ? 'i-lucide-circle-check' : 'i-lucide-x-circle') : latestSub.status === 'REVISION_REQUESTED' ? 'i-lucide-rotate-ccw' : 'i-lucide-clock'"
      :title="latestSub.status === 'GRADED'
        ? (latestSub.passed ? t('assignment.passedBanner', { score: latestSub.score, total: config.totalPoints }) : t('assignment.failedBanner', { score: latestSub.score, total: config.totalPoints, pass: config.passPoints }))
        : latestSub.status === 'REVISION_REQUESTED'
          ? t('assignment.revisionBanner')
          : t('assignment.waitingReviewBanner')"
      :description="latestSub.feedback || undefined"
    >
      <template
        v-if="canSubmit && !showForm && !hasPassed"
        #actions
      >
        <UButton
          :label="t('assignment.resubmitBtn')"
          icon="i-lucide-upload"
          size="xs"
          @click="showForm = true"
        />
      </template>
    </UAlert>

    <!-- Deadline Blocked Alert -->
    <UAlert
      v-if="!teaches && deadlinePassed && !config.allowLate && !hasPassed"
      color="error"
      variant="subtle"
      icon="i-lucide-calendar-x"
      :title="t('assignment.deadlineClosed')"
    />

    <!-- Submission Form -->
    <UCard
      v-if="canSubmit && showForm"
      :ui="{ body: 'flex flex-col gap-4' }"
    >
      <template #header>
        <div class="flex items-center justify-between gap-2">
          <p class="font-semibold text-highlighted">
            {{ usedSubmissions > 0 ? t('assignment.resubmitHeading', { n: usedSubmissions + 1 }) : t('assignment.submitHeading') }}
          </p>
          <UBadge
            v-if="deadlinePassed && config.allowLate"
            :label="t('assignment.late')"
            color="warning"
            variant="soft"
            size="xs"
          />
        </div>
      </template>

      <UFormField :label="t('assignment.yourAnswer')">
        <UTextarea
          v-model="answerContent"
          :rows="5"
          autoresize
          :placeholder="t('assignment.yourAnswerPlaceholder')"
          class="w-full"
          data-testid="assignment-answer-input"
        />
      </UFormField>

      <UFormField
        v-if="config.maxFiles > 0"
        :label="t('assignment.attachFiles')"
        :help="t('assignment.fileRulesText', { files: config.maxFiles, mb: config.maxFileSizeMb })"
      >
        <div class="flex flex-col gap-2">
          <label class="inline-block self-start cursor-pointer">
            <UButton
              as="span"
              :label="uploading ? t('qe.uploading') : t('assignment.chooseFiles')"
              icon="i-lucide-upload"
              color="neutral"
              variant="outline"
              size="sm"
              :loading="uploading"
              :disabled="attachments.length >= config.maxFiles"
            />
            <input
              type="file"
              multiple
              class="hidden"
              :disabled="attachments.length >= config.maxFiles"
              @change="onPickFiles"
            >
          </label>
          <ul
            v-if="attachments.length"
            class="flex flex-col gap-1.5"
          >
            <li
              v-for="(f, fi) in attachments"
              :key="`${f.url}-${fi}`"
              class="flex items-center justify-between gap-2 rounded-lg bg-elevated/50 ring ring-default px-3 py-1.5 text-sm"
            >
              <span class="truncate">{{ f.name }} <span class="text-xs text-muted">({{ sizeText(f.size) }})</span></span>
              <UButton
                icon="i-lucide-x"
                size="xs"
                color="error"
                variant="ghost"
                @click="attachments.splice(fi, 1)"
              />
            </li>
          </ul>
        </div>
      </UFormField>

      <div class="flex justify-end gap-2">
        <UButton
          v-if="usedSubmissions > 0"
          :label="t('common.cancel')"
          color="neutral"
          variant="ghost"
          @click="showForm = false"
        />
        <UButton
          :label="usedSubmissions > 0 ? t('assignment.resubmitBtn') : t('assignment.submitBtn')"
          icon="i-lucide-send"
          :loading="submitting"
          data-testid="assignment-submit-btn"
          @click="submit"
        />
      </div>
    </UCard>

    <!-- Submission History -->
    <div
      v-if="submissions.length"
      class="flex flex-col gap-2.5"
    >
      <div class="flex items-center justify-between">
        <h3 class="text-sm font-semibold text-highlighted">
          {{ t('assignment.submissionHistory') }} ({{ submissions.length }})
        </h3>
        <UButton
          v-if="canSubmit && !showForm && hasPassed"
          :label="t('assignment.resubmitBtn')"
          size="xs"
          color="neutral"
          variant="outline"
          @click="showForm = true"
        />
      </div>
      <UCard
        v-for="sub in submissions"
        :key="sub.id"
        variant="subtle"
        :ui="{ body: 'p-3.5 flex flex-col gap-2.5' }"
      >
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2 text-xs">
            <UBadge
              :label="t('assignment.attemptN', { n: sub.attemptNumber })"
              color="neutral"
              variant="outline"
              size="xs"
            />
            <span class="text-muted">{{ fmtDate(sub.submittedAt) }}</span>
            <UBadge
              v-if="sub.isLate"
              :label="t('assignment.late')"
              color="warning"
              variant="soft"
              size="xs"
            />
          </div>
          <UBadge
            :label="sub.status === 'GRADED' ? `${sub.score}/${config.totalPoints}` : sub.status === 'REVISION_REQUESTED' ? t('assignment.revisionRequested') : t('assignment.submitted')"
            :color="sub.status === 'GRADED' ? (sub.passed ? 'success' : 'error') : sub.status === 'REVISION_REQUESTED' ? 'warning' : 'info'"
            variant="soft"
            size="xs"
          />
        </div>
        <div
          v-if="sub.content"
          class="text-sm text-toned rich-content"
          v-html="sub.content"
        />
        <div
          v-if="sub.attachments.length"
          class="flex flex-wrap gap-1.5"
        >
          <UButton
            v-for="(a, ai) in sub.attachments"
            :key="`${sub.id}-f-${ai}`"
            :to="a.url"
            target="_blank"
            rel="noopener"
            external
            size="xs"
            color="neutral"
            variant="outline"
            icon="i-lucide-paperclip"
            :label="a.name"
          />
        </div>
        <div
          v-if="sub.feedback"
          class="rounded-lg bg-default ring ring-default p-2.5 text-xs"
        >
          <span class="font-semibold text-highlighted">{{ t('assignment.teacherFeedback') }}:</span>
          <span class="text-toned ms-1">{{ sub.feedback }}</span>
        </div>
      </UCard>
    </div>
  </div>
</template>
