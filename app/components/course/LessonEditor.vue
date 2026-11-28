<script setup lang="ts">
import type { LiveLesson } from '~/components/online/Row.vue'
import { uploadFile } from '~/services/http'

/**
 * A course lesson as its teacher writes it: module assignment, title, summary, duration,
 * content drip date window, rich text, video, exam task, PDFs, and Google Meet online class.
 */
export interface EditableLesson {
  id: string
  itemType?: CourseItemType
  moduleId?: string | null
  title: string
  summary?: string | null
  durationMinutes?: number | null
  body: string | null
  videoUrl: string | null
  audioUrl?: string | null
  availableFrom?: string | null
  availableTo?: string | null
  files: { name: string, url: string, size: number | null }[]
  assignmentConfig?: AssignmentConfig | null
  primaryExerciseId?: string | null
  submissionCount?: number
  pendingSubmissionCount?: number
  task: { testId: string, test: string | null, skill: string | null, partNumber: number | null } | null
  live: LiveLesson | null
  exercises?: Array<{
    id: string
    title: string
    exerciseType: string
    passingScore: number
    timeLimitSeconds?: number | null
    maxAttempts?: number | null
    maxQuestions?: number | null
    questionOrder?: string
    questionLayout?: string
    allowCheckButton?: boolean
    answerShowing?: string
    requiredForCompletion: boolean
    questionCount: number
  }>
}

const props = defineProps<{
  courseId: string
  lesson: EditableLesson | null
  modules?: Array<{ id: string, title: string }>
  defaultModuleId?: string | null
}>()
const emit = defineEmits<{ saved: [id: string], close: [] }>()
const { t } = useI18n()
const toast = useToast()
const route = useRoute()

const toLocalInput = (iso?: string | null) => {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}

const SKILLS = ['LISTENING', 'READING', 'WRITING', 'SPEAKING']
const form = reactive({
  moduleId: props.lesson ? (props.lesson.moduleId ?? 'NONE') : (props.defaultModuleId ?? props.modules?.[0]?.id ?? 'NONE'),
  title: props.lesson?.title ?? '',
  summary: props.lesson?.summary ?? '',
  durationMinutes: props.lesson?.durationMinutes ?? undefined as number | undefined,
  body: props.lesson?.body ?? '',
  videoUrl: props.lesson?.videoUrl ?? '',
  audioUrl: props.lesson?.audioUrl ?? '',
  availableFrom: toLocalInput(props.lesson?.availableFrom),
  availableTo: toLocalInput(props.lesson?.availableTo),
  testId: props.lesson?.task?.testId as string | undefined,
  skill: props.lesson?.task?.skill ?? 'READING',
  part: props.lesson?.task?.partNumber ?? 0,
  files: [...(props.lesson?.files ?? [])]
})
const withTask = ref(!!props.lesson?.task)

const moduleOptions = computed(() => [
  { label: t('builder.noTopic'), value: 'NONE' },
  ...(props.modules ?? []).map(m => ({ label: m.title, value: m.id }))
])

const { data: testList } = await useFetch<{ items: { id: string, title: string, sections: { skill: string, items: number, silentParts?: number[] }[] }[] }>('/api/tests', { query: { limit: 60 }, lazy: true })
const testItems = computed(() => (testList.value?.items ?? []).map(x => ({ label: x.title, value: x.id })))
const skillItems = computed(() => {
  const test = testList.value?.items.find(x => x.id === form.testId)
  return SKILLS.filter(s => !test || test.sections.some(x => x.skill === s && x.items)).map(s => ({ label: skillLabel(s), value: s }))
})
// Listening parts with no recording of their own are heard only in the whole test: not set alone.
const silent = computed(() => testList.value?.items.find(x => x.id === form.testId)?.sections.find(x => x.skill === form.skill)?.silentParts ?? [])
const partItems = computed(() => [{ label: t('centre.wholeSection'), value: 0 }, ...(PART_NUMBERS[form.skill] ?? []).map(n => ({
  label: silent.value.includes(n) ? `${partName(form.skill, n)} · ${t('tests.noAudioShort')}` : partName(form.skill, n),
  value: n,
  disabled: silent.value.includes(n)
}))])
watch(silent, (s) => {
  if (form.part && s.includes(form.part)) form.part = 0
})
watch(() => form.testId, () => {
  if (!skillItems.value.some(s => s.value === form.skill)) form.skill = skillItems.value[0]?.value ?? 'READING'
})

// ---- files (PDF) ----
// ---- the lesson's audio (uploaded, or an address) ----
const audioInput = ref<HTMLInputElement | null>(null)
const uploadingAudio = ref(false)
async function pickAudio(e: Event) {
  const f = (e.target as HTMLInputElement).files?.[0]
  if (!f) return
  if (!f.type.startsWith('audio/')) {
    toast.add({ title: t('media.audioType'), color: 'warning' })
    return
  }
  uploadingAudio.value = true
  try {
    form.audioUrl = (await uploadFile(f, { purpose: 'course-audio' })).url
  } catch (err) {
    toast.add({ title: t('courses.notUploaded'), description: errorMessage(err), color: 'error' })
  } finally {
    uploadingAudio.value = false
    if (audioInput.value) audioInput.value.value = ''
  }
}

const uploading = ref(false)
const fileInput = ref<HTMLInputElement | null>(null)
async function addFiles(e: Event) {
  const list = [...((e.target as HTMLInputElement).files ?? [])]
  if (!list.length) return
  uploading.value = true
  try {
    for (const f of list) {
      if (f.type !== 'application/pdf') {
        toast.add({ title: t('courses.pdfOnly'), description: f.name, color: 'warning' })
        continue
      }
      const up = await uploadFile(f, { purpose: 'course-file' })
      form.files.push({ name: f.name.replace(/\.pdf$/i, ''), url: up.url, size: f.size })
    }
  } catch (err) {
    toast.add({ title: t('courses.notUploaded'), description: errorMessage(err), color: 'error' })
  } finally {
    uploading.value = false
    if (fileInput.value) fileInput.value.value = ''
  }
}

// ---- saving ----
const saving = ref(false)
async function save() {
  if (!form.title.trim()) return
  saving.value = true
  const body = {
    moduleId: form.moduleId === 'NONE' ? null : form.moduleId,
    title: form.title,
    summary: form.summary.trim() || null,
    durationMinutes: form.durationMinutes || null,
    body: form.body,
    videoUrl: form.videoUrl.trim() || null,
    audioUrl: form.audioUrl.trim() || null,
    availableFrom: form.availableFrom ? new Date(form.availableFrom).toISOString() : null,
    availableTo: form.availableTo ? new Date(form.availableTo).toISOString() : null,
    task: withTask.value && form.testId ? { testId: form.testId, skill: form.skill, partNumber: form.part || null } : null,
    files: form.files
  }
  try {
    const id = props.lesson
      ? (await $fetch<{ id: string }>(`/api/course-lessons/${props.lesson.id}`, { method: 'PATCH', body })).id
      : (await $fetch<{ id: string }>(`/api/courses/${props.courseId}/lessons`, { method: 'POST', body })).id
    toast.add({ title: t('courses.lessonSaved'), color: 'success' })
    emit('saved', id)
  } catch (e) {
    toast.add({ title: t('common.notSaved'), description: errorMessage(e), color: 'error' })
  } finally {
    saving.value = false
  }
}

// ---- the online class (a saved lesson) ----
const connected = ref(false)
// The site's time (Tashkent), as shown everywhere.
const siteLocal = (d: Date) => `${siteDay(d)}T${siteClock(d)}`
const live = reactive({ startsAt: siteLocal(new Date(Math.ceil(Date.now() / 3_600_000) * 3_600_000 + 864e5)), durationMinutes: 60 })
const liveBusy = ref(false)
async function makeLive() {
  if (!props.lesson) return
  liveBusy.value = true
  try {
    await $fetch(`/api/course-lessons/${props.lesson.id}/live`, { method: 'POST', body: { startsAt: fromSiteTime(live.startsAt.slice(0, 10), live.startsAt.slice(11, 16))?.toISOString(), durationMinutes: live.durationMinutes } })
    toast.add({ title: t('online.scheduled'), description: t('online.toldText'), color: 'success' })
    emit('saved', props.lesson.id)
  } catch (e) {
    toast.add({ title: t('online.notScheduled'), description: errorMessage(e), color: 'error' })
  } finally {
    liveBusy.value = false
  }
}
const { cancelClass } = useOnlineClasses()
async function cancelLive() {
  if (props.lesson?.live && await cancelClass(props.lesson.live)) emit('saved', props.lesson.id)
}
const liveEditOpen = ref(false)
</script>

<template>
  <form
    class="grid gap-5"
    data-testid="lesson-editor"
    @submit.prevent="save"
  >
    <div class="grid sm:grid-cols-3 gap-3">
      <UFormField
        v-if="modules?.length"
        :label="t('builder.topic')"
        class="sm:col-span-2"
      >
        <USelect
          v-model="form.moduleId"
          :items="moduleOptions"
          class="w-full"
        />
      </UFormField>
      <UFormField :label="t('builder.duration')">
        <UInputNumber
          v-model="form.durationMinutes"
          :min="1"
          :max="600"
          class="w-full"
        />
      </UFormField>
    </div>

    <UFormField :label="t('courses.lessonTitle')">
      <UInput
        v-model="form.title"
        class="w-full"
        autofocus
        data-testid="lesson-title"
      />
    </UFormField>

    <UFormField :label="t('builder.lessonSummary')">
      <UInput
        v-model="form.summary"
        :placeholder="t('builder.lessonSummaryPlaceholder')"
        class="w-full"
      />
    </UFormField>

    <UFormField :label="t('courses.text')">
      <BuilderRichEditor
        v-model="form.body"
        toolbar="full"
        :placeholder="t('courses.textPlaceholder')"
      />
    </UFormField>

    <UFormField
      :label="t('courses.video')"
      :help="t('courses.videoHelp')"
    >
      <UInput
        v-model="form.videoUrl"
        placeholder="https://www.youtube.com/watch?v=…"
        icon="i-lucide-play-circle"
        class="w-full"
      />
    </UFormField>

    <UFormField
      :label="t('media.audio')"
      :help="t('media.audioHelp')"
    >
      <div class="flex gap-2">
        <UInput
          v-model="form.audioUrl"
          placeholder="https://…/podcast.mp3"
          icon="i-lucide-audio-lines"
          class="flex-1"
        />
        <UButton
          :label="t('media.uploadAudio')"
          icon="i-lucide-upload"
          color="neutral"
          variant="outline"
          :loading="uploadingAudio"
          @click="audioInput?.click()"
        />
        <input
          ref="audioInput"
          type="file"
          accept="audio/*"
          class="hidden"
          @change="pickAudio"
        >
      </div>
      <MediaWaveAudio
        v-if="form.audioUrl.trim()"
        :key="form.audioUrl"
        :src="form.audioUrl.trim()"
        class="mt-2"
      />
    </UFormField>

    <!-- Content Drip Window for this Lesson -->
    <div class="flex flex-col gap-3 rounded-lg ring ring-default p-3">
      <p class="text-sm font-medium text-highlighted flex items-center gap-2">
        <UIcon name="i-lucide-calendar-clock" />
        {{ t('builder.lessonWindow') }}
      </p>
      <p class="text-xs text-muted">
        {{ t('builder.lessonWindowText') }}
      </p>
      <div class="grid sm:grid-cols-2 gap-3">
        <UFormField :label="t('builder.availableFrom')">
          <UInput
            v-model="form.availableFrom"
            type="datetime-local"
            class="w-full"
          />
        </UFormField>
        <UFormField :label="t('builder.availableTo')">
          <UInput
            v-model="form.availableTo"
            type="datetime-local"
            class="w-full"
          />
        </UFormField>
      </div>
    </div>

    <div class="flex flex-col gap-3 rounded-lg ring ring-default p-3">
      <USwitch
        v-model="withTask"
        :label="t('courses.withTask')"
        :description="t('courses.withTaskText')"
      />
      <div
        v-if="withTask"
        class="grid sm:grid-cols-3 gap-3"
      >
        <UFormField
          :label="t('mocks.test')"
          class="sm:col-span-3"
        >
          <USelectMenu
            v-model="form.testId"
            :items="testItems"
            value-key="value"
            :placeholder="t('centre.pickTest')"
            class="w-full"
          />
        </UFormField>
        <UFormField :label="t('centre.section')">
          <USelect
            v-model="form.skill"
            :items="skillItems"
            class="w-full"
          />
        </UFormField>
        <UFormField
          :label="t('courses.part')"
          class="sm:col-span-2"
          :help="silent.length ? t('tests.noAudioPick') : undefined"
        >
          <USelect
            v-model="form.part"
            :items="partItems"
            class="w-full"
          />
        </UFormField>
      </div>
    </div>

    <div class="flex flex-col gap-2">
      <div class="flex items-center justify-between gap-2">
        <p class="text-sm font-medium text-highlighted">
          {{ t('courses.files') }}
        </p>
        <UButton
          :label="t('courses.addPdf')"
          icon="i-lucide-upload"
          size="sm"
          color="neutral"
          variant="outline"
          :loading="uploading"
          @click="fileInput?.click()"
        />
        <input
          ref="fileInput"
          type="file"
          accept="application/pdf"
          multiple
          class="hidden"
          @change="addFiles"
        >
      </div>
      <div
        v-for="(f, i) in form.files"
        :key="f.url"
        class="flex items-center gap-2"
      >
        <UIcon
          name="i-lucide-file-text"
          class="size-5 text-error shrink-0"
        />
        <UInput
          v-model="f.name"
          size="sm"
          class="flex-1"
        />
        <UButton
          icon="i-lucide-x"
          size="sm"
          color="neutral"
          variant="ghost"
          :aria-label="t('words.remove')"
          @click="form.files.splice(i, 1)"
        />
      </div>
    </div>

    <div
      v-if="lesson"
      class="flex flex-col gap-3 rounded-lg ring ring-default p-3"
    >
      <p class="text-sm font-medium text-highlighted flex items-center gap-2">
        <UIcon name="i-lucide-video" />{{ t('courses.liveTitle') }}
      </p>
      <template v-if="lesson.live && lesson.live.status === 'SCHEDULED'">
        <OnlineRow
          :lesson="lesson.live"
          manage
          @edit="liveEditOpen = true"
          @cancel="cancelLive"
        />
        <OnlineLessonModal
          v-model:open="liveEditOpen"
          :lesson="lesson.live"
          @saved="emit('saved', lesson.id)"
        />
      </template>
      <template v-else>
        <OnlineGoogleConnect
          :next="`${route.path}?lesson=${lesson.id}`"
          @change="c => connected = c"
        />
        <div class="grid grid-cols-2 gap-3">
          <UFormField
            :label="t('online.startsAt')"
            :help="t('online.siteTime')"
          >
            <UInput
              v-model="live.startsAt"
              type="datetime-local"
              class="w-full"
            />
          </UFormField>
          <UFormField :label="t('online.duration')">
            <UInputNumber
              v-model="live.durationMinutes"
              :min="10"
              :max="240"
              :step="5"
              class="w-full"
            />
          </UFormField>
        </div>
        <UButton
          :label="t('courses.makeLive')"
          icon="i-logos-google-meet"
          color="neutral"
          variant="outline"
          class="self-start"
          :disabled="!connected"
          :loading="liveBusy"
          @click="makeLive"
        />
      </template>
    </div>
    <p
      v-else
      class="text-xs text-muted"
    >
      {{ t('courses.liveAfterSave') }}
    </p>

    <div class="flex justify-end gap-2 sticky bottom-0 bg-default py-2">
      <UButton
        :label="t('common.cancel')"
        color="neutral"
        variant="ghost"
        @click="emit('close')"
      />
      <UButton
        type="submit"
        :label="t('courses.saveLesson')"
        :loading="saving"
        :disabled="!form.title.trim()"
        data-testid="lesson-save"
      />
    </div>
  </form>
</template>
