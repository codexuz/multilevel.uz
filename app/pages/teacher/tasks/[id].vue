<script setup lang="ts">
import type { MarkScale, TaskAttachment, TaskDto, TaskMarking, TaskResponse } from '#shared/utils/tasks'
import { uploadFile } from '~/services/http'

/**
 * A task in the teacher's bank: what students read, what they hand in (text, voice, files) and how
 * it is marked. A new one starts from a preset (an IELTS essay, a cue card, notebook homework…).
 */
definePageMeta({ middleware: 'teacher' })
const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const toast = useToast()
const id = computed(() => String(route.params.id))
const isNew = computed(() => id.value === 'new')

const { data: existing } = await useFetch<TaskDto>(() => `/api/tasks/${id.value}`, { immediate: !isNew.value })
useSeoMeta({ title: () => (isNew.value ? t('tasks.newTask') : existing.value?.title ?? t('tasks.nav')), robots: 'noindex' })

function clone<T>(x: T): T {
  return JSON.parse(JSON.stringify(x))
}
const form = reactive({
  title: '',
  exam: null as string | null,
  instructions: '',
  attachments: [] as TaskAttachment[],
  response: clone(DEFAULT_RESPONSE) as TaskResponse,
  marking: clone(DEFAULT_MARKING) as TaskMarking
})
const picking = ref(isNew.value && !route.query.preset)
function applyPreset(presetId: string) {
  const p = TASK_PRESETS.find(x => x.id === presetId)
  if (!p) return
  form.title = p.title
  form.exam = p.exam
  form.response = { ...clone(DEFAULT_RESPONSE), ...clone(p.response) } as TaskResponse
  form.marking = { ...clone(DEFAULT_MARKING), ...clone(p.marking) } as TaskMarking
  picking.value = false
}
watch(existing, (v) => {
  if (!v) return
  Object.assign(form, { title: v.title, exam: v.exam, instructions: v.instructions ?? '', attachments: clone(v.attachments ?? []), response: { ...clone(DEFAULT_RESPONSE), ...clone(v.response) }, marking: { ...clone(DEFAULT_MARKING), ...clone(v.marking) } })
}, { immediate: true })
if (isNew.value && typeof route.query.preset === 'string') applyPreset(route.query.preset)

const examItems = computed(() => [{ label: t('tasks.anyExam'), value: null }, { label: 'IELTS', value: 'IELTS' }, { label: t('tasks.cefr'), value: 'MULTILEVEL' }])
const modeItems = computed(() => MARKING_MODES.map(m => ({ label: t(`tasks.mode.${m}`), description: t(`tasks.modeHelp.${m}`), value: m })))
const rubricItems = computed(() => RUBRICS.map(r => ({ label: t(`tasks.rubric.${r}`), value: r })))
const scaleItems = computed(() => SCALES.map(s => ({ label: t(`tasks.scale.${s}`), value: s })))
const showAiItems = computed(() => AI_VISIBILITY.map(s => ({ label: t(`tasks.showAi.${s}`), value: s })))
const kindsItems = computed(() => FILE_KINDS.map(k => ({ label: t(`tasks.kinds.${k}`), value: k })))
const usesAi = computed(() => form.marking.mode !== 'TEACHER_ONLY')

// Voice prompts: one recording each (one with no prompt when there are none).
const addPrompt = () => form.response.voice.prompts.push('')
const keyPointsText = computed({ get: () => form.marking.keyPoints.join('\n'), set: (v: string) => { form.marking.keyPoints = v.split('\n').map(x => x.trim()).filter(Boolean) } })
const addCriterion = () => form.marking.criteria.push({ name: '', description: '', weight: 1 })
const resubItems = computed(() => [{ label: t('tasks.resubNone'), value: 0 }, { label: '1', value: 1 }, { label: '2', value: 2 }, { label: '3', value: 3 }, { label: t('tasks.resubAny'), value: -1 }])
const resub = computed({ get: () => form.marking.resubmissions ?? -1, set: (v: number) => { form.marking.resubmissions = v < 0 ? null : v } })

const uploading = ref(false)
async function attach(e: Event) {
  const input = e.target as HTMLInputElement
  const files = [...(input.files ?? [])]
  input.value = ''
  uploading.value = true
  try {
    for (const f of files.slice(0, 10 - form.attachments.length)) {
      const purpose = f.type.startsWith('image/') ? 'course-image' : f.type.startsWith('audio/') ? 'course-audio' : 'course-file'
      const up = await uploadFile(f, { purpose })
      form.attachments.push({ name: f.name, url: up.url, size: f.size, type: f.type || null })
    }
  } catch (err) {
    toast.add({ title: t('courses.notUploaded'), description: errorMessage(err), color: 'error' })
  } finally {
    uploading.value = false
  }
}

const saving = ref(false)
async function save() {
  saving.value = true
  try {
    const body = { ...form, response: form.response, marking: form.marking }
    const saved = isNew.value
      ? await $fetch<{ id: string }>('/api/tasks', { method: 'POST', body })
      : await $fetch<{ id: string }>(`/api/tasks/${id.value}`, { method: 'PATCH', body })
    toast.add({ title: t('tasks.saved'), color: 'success' })
    if (isNew.value) await router.replace(`/teacher/tasks/${saved.id}`)
  } catch (e) {
    toast.add({ title: t('common.notSaved'), description: errorMessage(e), color: 'error' })
  } finally {
    saving.value = false
  }
}
const scaleHint = (s: MarkScale) => t(`tasks.scaleHint.${s}`)
</script>

<template>
  <AppPage
    :title="isNew ? t('tasks.newTask') : (existing?.title ?? t('tasks.nav'))"
    back="/teacher/tasks"
    icon="i-lucide-clipboard-pen-line"
  >
    <template #actions>
      <UButton
        v-if="!picking"
        :label="t('common.save')"
        icon="i-lucide-check"
        :loading="saving"
        data-testid="task-save"
        @click="save"
      />
    </template>

    <!-- A new task starts from a preset -->
    <div
      v-if="picking"
      class="flex flex-col gap-3 max-w-4xl"
      data-testid="task-presets"
    >
      <p class="text-sm text-muted">
        {{ t('tasks.pickPreset') }}
      </p>
      <div class="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          v-for="p in TASK_PRESETS"
          :key="p.id"
          type="button"
          class="tile flex flex-col items-start gap-2 p-4 text-start cursor-pointer"
          @click="applyPreset(p.id)"
        >
          <UIcon
            :name="p.icon"
            class="size-6 text-primary"
          />
          <span class="font-bold text-highlighted">{{ t(`tasks.preset.${p.id}`) }}</span>
          <span class="text-xs text-muted">{{ t(`tasks.presetHelp.${p.id}`) }}</span>
        </button>
        <button
          type="button"
          class="tile flex flex-col items-start gap-2 p-4 text-start cursor-pointer"
          @click="picking = false"
        >
          <UIcon
            name="i-lucide-file-plus-2"
            class="size-6 text-muted"
          />
          <span class="font-bold text-highlighted">{{ t('tasks.blank') }}</span>
          <span class="text-xs text-muted">{{ t('tasks.blankHelp') }}</span>
        </button>
      </div>
    </div>

    <form
      v-else
      class="grid lg:grid-cols-[1fr_22rem] gap-5 max-w-6xl items-start"
      @submit.prevent="save"
    >
      <div class="flex flex-col gap-5 min-w-0">
        <UCard :ui="{ body: 'flex flex-col gap-4' }">
          <div class="grid sm:grid-cols-[1fr_12rem] gap-3">
            <UFormField :label="t('tasks.title')">
              <UInput
                v-model="form.title"
                class="w-full"
                data-testid="task-title"
              />
            </UFormField>
            <UFormField
              :label="t('tasks.exam')"
              :help="t('tasks.examHelp')"
            >
              <USelect
                v-model="form.exam"
                :items="examItems"
                class="w-full"
              />
            </UFormField>
          </div>
          <UFormField :label="t('tasks.instructions')">
            <BuilderRichEditor v-model="form.instructions" />
          </UFormField>
          <div class="flex flex-col gap-2">
            <div class="flex items-center gap-2">
              <span class="text-sm font-medium">{{ t('tasks.attachments') }}</span>
              <label class="cursor-pointer">
                <UButton
                  as="span"
                  :label="t('tasks.addFiles')"
                  icon="i-lucide-paperclip"
                  size="xs"
                  color="neutral"
                  variant="outline"
                  :loading="uploading"
                />
                <input
                  type="file"
                  multiple
                  class="hidden"
                  @change="attach"
                >
              </label>
            </div>
            <div
              v-for="(f, i) in form.attachments"
              :key="f.url"
              class="flex items-center gap-2 text-sm"
            >
              <UIcon
                :name="(f.type ?? '').startsWith('image/') ? 'i-lucide-image' : (f.type ?? '').startsWith('audio/') ? 'i-lucide-audio-lines' : 'i-lucide-file'"
                class="size-4 text-muted"
              />
              <span class="truncate flex-1">{{ f.name }}</span>
              <UButton
                icon="i-lucide-x"
                size="xs"
                color="neutral"
                variant="ghost"
                :aria-label="t('common.remove')"
                @click="form.attachments.splice(i, 1)"
              />
            </div>
          </div>
        </UCard>

        <!-- What students hand in -->
        <UCard :ui="{ header: 'font-bold', body: 'flex flex-col gap-4' }">
          <template #header>
            {{ t('tasks.handIn') }}
          </template>
          <div class="rounded-lg ring ring-default p-3 flex flex-col gap-3">
            <USwitch
              v-model="form.response.text.on"
              :label="t('tasks.textAnswer')"
              :description="t('tasks.textAnswerHelp')"
              data-testid="resp-text"
            />
            <div
              v-if="form.response.text.on"
              class="grid grid-cols-2 gap-3"
            >
              <UFormField :label="t('tasks.minWords')">
                <UInputNumber
                  v-model="form.response.text.minWords as number"
                  :min="1"
                  class="w-full"
                />
              </UFormField>
              <UFormField :label="t('tasks.maxWords')">
                <UInputNumber
                  v-model="form.response.text.maxWords as number"
                  :min="1"
                  class="w-full"
                />
              </UFormField>
            </div>
          </div>
          <div class="rounded-lg ring ring-default p-3 flex flex-col gap-3">
            <USwitch
              v-model="form.response.voice.on"
              :label="t('tasks.voiceAnswer')"
              :description="t('tasks.voiceAnswerHelp')"
              data-testid="resp-voice"
            />
            <template v-if="form.response.voice.on">
              <div class="grid grid-cols-2 gap-3">
                <UFormField :label="t('tasks.maxSeconds')">
                  <UInputNumber
                    v-model="form.response.voice.maxSeconds"
                    :min="10"
                    :max="600"
                    class="w-full"
                  />
                </UFormField>
                <UFormField :label="t('tasks.prepSeconds')">
                  <UInputNumber
                    v-model="form.response.voice.prepSeconds as number"
                    :min="0"
                    :max="300"
                    class="w-full"
                  />
                </UFormField>
              </div>
              <div class="flex flex-col gap-2">
                <p class="text-xs text-muted">
                  {{ t('tasks.promptsHelp') }}
                </p>
                <div
                  v-for="(_, i) in form.response.voice.prompts"
                  :key="i"
                  class="flex items-center gap-2"
                >
                  <UInput
                    v-model="form.response.voice.prompts[i]"
                    :placeholder="t('tasks.promptN', { n: i + 1 })"
                    class="flex-1"
                  />
                  <UButton
                    icon="i-lucide-x"
                    size="xs"
                    color="neutral"
                    variant="ghost"
                    :aria-label="t('common.remove')"
                    @click="form.response.voice.prompts.splice(i, 1)"
                  />
                </div>
                <UButton
                  :label="t('tasks.addPrompt')"
                  icon="i-lucide-plus"
                  size="xs"
                  variant="soft"
                  class="self-start"
                  :disabled="form.response.voice.prompts.length >= 8"
                  @click="addPrompt"
                />
              </div>
            </template>
          </div>
          <div class="rounded-lg ring ring-default p-3 flex flex-col gap-3">
            <USwitch
              v-model="form.response.files.on"
              :label="t('tasks.fileAnswer')"
              :description="t('tasks.fileAnswerHelp')"
              data-testid="resp-files"
            />
            <div
              v-if="form.response.files.on"
              class="grid grid-cols-3 gap-3"
            >
              <UFormField :label="t('tasks.maxFiles')">
                <UInputNumber
                  v-model="form.response.files.maxFiles"
                  :min="1"
                  :max="10"
                  class="w-full"
                />
              </UFormField>
              <UFormField :label="t('tasks.maxSize')">
                <UInputNumber
                  v-model="form.response.files.maxSizeMb"
                  :min="1"
                  :max="50"
                  class="w-full"
                />
              </UFormField>
              <UFormField :label="t('tasks.fileKinds')">
                <USelect
                  v-model="form.response.files.kinds"
                  :items="kindsItems"
                  class="w-full"
                />
              </UFormField>
            </div>
          </div>
        </UCard>
      </div>

      <!-- How it is marked -->
      <UCard
        class="lg:sticky lg:top-4"
        :ui="{ header: 'font-bold', body: 'flex flex-col gap-4' }"
      >
        <template #header>
          {{ t('tasks.marking') }}
        </template>
        <URadioGroup
          v-model="form.marking.mode"
          :items="modeItems"
          variant="card"
          data-testid="mark-mode"
        />
        <UFormField
          v-if="usesAi"
          :label="t('tasks.rubricLabel')"
          :help="t(`tasks.rubricHelp.${form.marking.rubric}`)"
        >
          <USelect
            v-model="form.marking.rubric"
            :items="rubricItems"
            class="w-full"
            data-testid="mark-rubric"
          />
        </UFormField>
        <div
          v-if="usesAi && form.marking.rubric === 'CUSTOM'"
          class="flex flex-col gap-2"
        >
          <p class="text-sm font-medium">
            {{ t('tasks.criteria') }}
          </p>
          <div
            v-for="(c, i) in form.marking.criteria"
            :key="i"
            class="rounded-lg ring ring-default p-2 flex flex-col gap-1.5"
          >
            <div class="flex items-center gap-1.5">
              <UInput
                v-model="c.name"
                :placeholder="t('tasks.criterionName')"
                size="sm"
                class="flex-1"
              />
              <UInputNumber
                v-model="c.weight"
                :min="1"
                :max="10"
                size="sm"
                class="w-20"
                :aria-label="t('tasks.weight')"
              />
              <UButton
                icon="i-lucide-x"
                size="xs"
                color="neutral"
                variant="ghost"
                :aria-label="t('common.remove')"
                @click="form.marking.criteria.splice(i, 1)"
              />
            </div>
            <UInput
              v-model="c.description"
              :placeholder="t('tasks.criterionWhat')"
              size="sm"
            />
          </div>
          <UButton
            :label="t('tasks.addCriterion')"
            icon="i-lucide-plus"
            size="xs"
            variant="soft"
            class="self-start"
            :disabled="form.marking.criteria.length >= 8"
            @click="addCriterion"
          />
        </div>
        <UFormField
          v-if="usesAi && (form.marking.rubric === 'KEY_POINTS' || form.marking.rubric === 'CUSTOM')"
          :label="t('tasks.keyPoints')"
          :help="t('tasks.keyPointsHelp')"
        >
          <UTextarea
            v-model="keyPointsText"
            :rows="3"
            class="w-full"
          />
        </UFormField>
        <UFormField
          v-if="usesAi && (form.marking.rubric === 'KEY_POINTS' || form.marking.rubric === 'CUSTOM')"
          :label="t('tasks.modelAnswer')"
        >
          <UTextarea
            v-model="form.marking.modelAnswer"
            :rows="3"
            class="w-full"
          />
        </UFormField>
        <div class="grid grid-cols-2 gap-3">
          <UFormField
            :label="t('tasks.scaleLabel')"
            :help="scaleHint(form.marking.scale)"
          >
            <USelect
              v-model="form.marking.scale"
              :items="scaleItems"
              class="w-full"
            />
          </UFormField>
          <UFormField :label="t('tasks.passMark')">
            <UInputNumber
              v-model="form.marking.passMark"
              :min="0"
              :max="100"
              :format-options="{ style: 'unit', unit: 'percent' }"
              class="w-full"
            />
          </UFormField>
        </div>
        <UFormField
          v-if="usesAi && form.marking.mode !== 'AI_ONLY'"
          :label="t('tasks.showAiLabel')"
        >
          <USelect
            v-model="form.marking.showAi"
            :items="showAiItems"
            class="w-full"
          />
        </UFormField>
        <USwitch
          v-if="usesAi && form.response.files.on"
          v-model="form.marking.readPhotos"
          :label="t('tasks.readPhotos')"
          :description="t('tasks.readPhotosHelp')"
        />
        <div class="grid grid-cols-2 gap-3">
          <UFormField :label="t('tasks.resubmissions')">
            <USelect
              v-model="resub"
              :items="resubItems"
              class="w-full"
            />
          </UFormField>
          <UFormField :label="t('tasks.late')">
            <USwitch
              v-model="form.marking.allowLate"
              :label="t('tasks.allowLate')"
              class="mt-1.5"
            />
          </UFormField>
        </div>
      </UCard>
    </form>
  </AppPage>
</template>
