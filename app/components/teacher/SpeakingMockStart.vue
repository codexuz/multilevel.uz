<script setup lang="ts">
/**
 * Starting a Speaking mock exam: the candidate's name, typed by the teacher, and the test whose
 * Multilevel Speaking they sit (the teacher's last choice comes first). Then the exam opens.
 */
const open = defineModel<boolean>('open', { default: false })
const { t } = useI18n()
const toast = useToast()

interface TestRow { id: string, title: string, access: string, visibility?: string | null, sections: { skill: string, items: number }[] }
const LAST_TEST = 'speaking-mock-last-test'

const name = ref('')
const testId = ref<string | undefined>(undefined)
const searchTerm = ref('')
const term = ref('')
let timer: ReturnType<typeof setTimeout> | undefined
watch(searchTerm, (v) => {
  clearTimeout(timer)
  timer = setTimeout(() => (term.value = v.trim()), 250)
})

const { data: tests, status: testsState } = useFetch<{ items: TestRow[] }>('/api/tests', {
  query: computed(() => ({ exam: 'MULTILEVEL', skill: 'SPEAKING', includeOwn: '1', limit: 60, search: term.value || undefined })),
  immediate: false,
  watch: [term, open],
  server: false
})
// Remember the chosen test's title, so it still reads right when a search hides it.
const chosen = ref<TestRow | null>(null)
const testItems = computed(() => {
  const list = (tests.value?.items ?? []).filter(x => x.sections.some(s => s.skill === 'SPEAKING' && s.items))
  if (chosen.value && !list.some(x => x.id === chosen.value!.id)) list.unshift(chosen.value)
  return list.map(x => ({
    label: x.title,
    value: x.id,
    icon: x.visibility === 'PRIVATE' ? 'i-lucide-lock' : 'i-lucide-mic-vocal',
    suffix: x.access === 'PREMIUM' ? 'Premium' : undefined
  }))
})
watch([tests, testId], () => {
  const hit = tests.value?.items.find(x => x.id === testId.value)
  if (hit) chosen.value = hit
})

watch(open, (v) => {
  if (!v) return
  name.value = ''
  try {
    testId.value = localStorage.getItem(LAST_TEST) || testId.value
  } catch { /* private mode */ }
})

const nameOk = computed(() => name.value.replace(/\s+/g, ' ').trim().length >= 2)
const starting = ref(false)
async function start() {
  if (!nameOk.value || !testId.value || starting.value) return
  starting.value = true
  try {
    const { id } = await $fetch<{ id: string }>('/api/teacher/speaking-mocks', { method: 'POST', body: { candidateName: name.value, testId: testId.value } })
    try {
      localStorage.setItem(LAST_TEST, testId.value)
    } catch { /* private mode */ }
    open.value = false
    await navigateTo(`/teacher/speaking-mock/${id}/run`)
  } catch (e) {
    toast.add({ title: t('speakingMock.notStarted'), description: errorMessage(e), color: 'error' })
  } finally {
    starting.value = false
  }
}
</script>

<template>
  <UModal
    v-model:open="open"
    :title="t('speakingMock.new')"
    :description="t('speakingMock.newText')"
  >
    <template #body>
      <form
        id="speaking-mock-start"
        class="flex flex-col gap-4"
        @submit.prevent="start"
      >
        <UFormField
          :label="t('speakingMock.candidateName')"
          :help="t('speakingMock.candidateHelp')"
          required
        >
          <UInput
            v-model="name"
            :placeholder="t('speakingMock.candidatePlaceholder')"
            autocomplete="off"
            maxlength="80"
            autofocus
            class="w-full"
            data-testid="mock-name"
          />
        </UFormField>
        <UFormField
          :label="t('speakingMock.test')"
          :help="t('speakingMock.testHelp')"
          required
        >
          <USelectMenu
            v-model="testId"
            v-model:search-term="searchTerm"
            :items="testItems"
            value-key="value"
            :loading="testsState === 'pending'"
            ignore-filter
            :placeholder="t('speakingMock.pickTest')"
            :search-input="{ placeholder: t('speakingMock.searchTests') }"
            class="w-full"
            data-testid="mock-test"
          >
            <template #empty>
              {{ testsState === 'pending' ? t('common.loading') : t('speakingMock.noTests') }}
            </template>
          </USelectMenu>
        </UFormField>
        <div class="flex items-start gap-2.5 rounded-lg bg-elevated/60 px-3 py-2.5 text-sm text-muted">
          <UIcon
            name="i-lucide-info"
            class="size-4 shrink-0 mt-0.5 text-info"
          />
          <p>{{ t('speakingMock.rulesNote') }}</p>
        </div>
      </form>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton
          :label="t('common.cancel')"
          color="neutral"
          variant="ghost"
          @click="open = false"
        />
        <UButton
          type="submit"
          form="speaking-mock-start"
          :label="t('speakingMock.startExam')"
          icon="i-lucide-mic"
          :loading="starting"
          :disabled="!nameOk || !testId"
          data-testid="mock-start"
        />
      </div>
    </template>
  </UModal>
</template>
