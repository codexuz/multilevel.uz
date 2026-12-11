<script setup lang="ts">
import type { ContentKind } from '#shared/utils/authoring'

/**
 * Sets a deck, a grammar topic or a dictation to groups as homework (one dialog for all): the groups, a due date
 * and a note. Below, where it is already set, with how many have done it, each to take back.
 */
const open = defineModel<boolean>('open', { default: false })
const props = defineProps<{
  kind: ContentKind
  id: string
  title: string
  /** Why it cannot be set yet (too few cards or questions), shown instead of the form. */
  blocked?: string | null
}>()
const emit = defineEmits<{ assigned: [] }>()
const { t, locale } = useI18n()
const toast = useToast()
const { confirm } = useDialogs()

interface Homework { id: string, group: { id: string, name: string }, dueAt: string | null, note: string | null, createdAt: string, students: number, done: number, averagePercent: number | null }
interface Group { id: string, name: string, archived: boolean, students: number }
const groups = ref<Group[] | null>(null)
const homework = ref<Homework[]>([])
const loadingHomework = ref(false)
async function loadGroups() {
  try {
    groups.value = (await $fetch<{ classes: Group[] }>('/api/classes')).classes
  } catch {
    groups.value = []
  }
}
async function refreshHomework() {
  loadingHomework.value = true
  try {
    homework.value = (await $fetch<{ homework: Homework[] }>('/api/teacher/library/homework', { query: { kind: props.kind, id: props.id } })).homework
  } catch {
    homework.value = []
  } finally {
    loadingHomework.value = false
  }
}

const active = computed(() => (groups.value ?? []).filter(g => !g.archived))
const picked = ref<string[]>([])
const due = ref('')
const note = ref('')
const saving = ref(false)

watch(open, async (o) => {
  if (!o) return
  picked.value = []
  due.value = defaultDue()
  note.value = ''
  await Promise.all([groups.value ? null : loadGroups(), refreshHomework()])
}, { immediate: true })

/** A week from now, at 23:00 local time, in the form a datetime-local input takes. */
function defaultDue() {
  const d = new Date(Date.now() + 7 * 86_400_000)
  d.setHours(23, 0, 0, 0)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}
function toggle(id: string) {
  picked.value = picked.value.includes(id) ? picked.value.filter(x => x !== id) : [...picked.value, id]
}
const setTo = computed(() => new Set(homework.value.map(h => h.group.id)))

async function assign() {
  if (!picked.value.length) return
  saving.value = true
  try {
    await $fetch('/api/teacher/library/assign', {
      method: 'POST',
      body: { kind: props.kind, id: props.id, groupIds: picked.value, dueAt: due.value ? new Date(due.value).toISOString() : null, note: note.value }
    })
    toast.add({ title: t('authoring.assign.done', { n: picked.value.length }, picked.value.length), color: 'success', icon: 'i-lucide-check' })
    picked.value = []
    await refreshHomework()
    emit('assigned')
  } catch (e) {
    toast.add({ title: t('authoring.assign.failed'), description: errorMessage(e), color: 'error' })
  } finally {
    saving.value = false
  }
}

async function takeBack(h: Homework) {
  if (!await confirm({ title: t('authoring.assign.takeBack'), description: t('authoring.assign.takeBackText', { group: h.group.name }), confirmLabel: t('authoring.assign.takeBack'), color: 'error' })) return
  try {
    await $fetch(`/api/assignments/${h.id}`, { method: 'DELETE' })
    await refreshHomework()
    emit('assigned')
  } catch (e) {
    toast.add({ title: t('common.notSaved'), description: errorMessage(e), color: 'error' })
  }
}
const fmt = (d: string) => new Date(d).toLocaleString(locale.value, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
</script>

<template>
  <UModal
    v-model:open="open"
    :title="t('authoring.assign.title')"
    :description="title"
    :ui="{ content: 'sm:max-w-2xl' }"
  >
    <template #body>
      <div class="flex flex-col gap-6">
        <UAlert
          v-if="blocked"
          color="warning"
          variant="soft"
          icon="i-lucide-triangle-alert"
          :title="blocked"
        />
        <form
          v-else
          id="assign-form"
          class="flex flex-col gap-4"
          @submit.prevent="assign"
        >
          <fieldset class="flex flex-col gap-2">
            <legend class="text-sm font-medium text-default mb-2">
              {{ t('authoring.assign.groups') }}
            </legend>
            <div
              v-if="groups === null"
              class="grid sm:grid-cols-2 gap-2"
            >
              <USkeleton
                v-for="i in 4"
                :key="i"
                class="h-14 rounded-lg"
              />
            </div>
            <UEmpty
              v-else-if="!active.length"
              icon="i-lucide-users"
              :title="t('authoring.assign.noGroups')"
              :description="t('authoring.assign.noGroupsText')"
              :actions="[{ label: t('authoring.assign.makeGroup'), icon: 'i-lucide-plus', to: '/classes' }]"
              variant="naked"
            />
            <div
              v-else
              class="grid sm:grid-cols-2 gap-2 max-h-64 overflow-y-auto p-0.5"
            >
              <label
                v-for="g in active"
                :key="g.id"
                class="flex items-center gap-3 rounded-lg border-2 px-3 py-2.5 cursor-pointer transition-colors has-focus-visible:outline-2 has-focus-visible:outline-primary"
                :class="picked.includes(g.id) ? 'border-primary bg-primary/5' : 'border-default hover:border-accented'"
              >
                <input
                  type="checkbox"
                  class="sr-only"
                  :checked="picked.includes(g.id)"
                  :data-testid="`assign-group-${g.id}`"
                  @change="toggle(g.id)"
                >
                <span
                  class="grid place-items-center size-5 rounded-md border-2 shrink-0 transition-colors"
                  :class="picked.includes(g.id) ? 'bg-primary border-primary text-inverted' : 'border-accented'"
                >
                  <UIcon
                    v-if="picked.includes(g.id)"
                    name="i-lucide-check"
                    class="size-3.5"
                  />
                </span>
                <span class="min-w-0 flex-1">
                  <span class="block text-sm font-bold text-highlighted truncate">{{ g.name }}</span>
                  <span class="block text-xs text-muted">
                    {{ t('vocab.studentsN', { n: g.students }, g.students) }}<template v-if="setTo.has(g.id)"> · {{ t('authoring.assign.alreadySet') }}</template>
                  </span>
                </span>
              </label>
            </div>
          </fieldset>
          <div class="grid sm:grid-cols-[14rem_1fr] gap-3">
            <UFormField
              :label="t('authoring.assign.due')"
              :help="t('centre.dueHelp')"
            >
              <UInput
                v-model="due"
                type="datetime-local"
                class="w-full"
              />
            </UFormField>
            <UFormField :label="t('authoring.assign.note')">
              <UInput
                v-model="note"
                :maxlength="500"
                :placeholder="t('authoring.assign.notePlaceholder')"
                class="w-full"
              />
            </UFormField>
          </div>
        </form>

        <section
          v-if="homework.length"
          class="flex flex-col gap-2"
        >
          <h3 class="text-sm font-extrabold text-highlighted">
            {{ t('authoring.assign.current') }}
          </h3>
          <ul class="divide-y divide-default rounded-lg ring-1 ring-default">
            <li
              v-for="h in homework"
              :key="h.id"
              class="flex items-center gap-3 px-3 py-2.5"
            >
              <div class="min-w-0 flex-1">
                <NuxtLink
                  :to="`/classes/${h.group.id}`"
                  class="text-sm font-bold text-highlighted hover:text-primary truncate block"
                >{{ h.group.name }}</NuxtLink>
                <p class="text-xs text-muted">
                  {{ h.dueAt ? t('authoring.assign.dueOn', { at: fmt(h.dueAt) }) : t('authoring.assign.noDue') }}
                </p>
              </div>
              <div class="text-end shrink-0">
                <p class="text-sm font-bold tabular-nums text-highlighted">
                  {{ h.done }}/{{ h.students }}
                </p>
                <p class="text-xs text-muted tabular-nums">
                  {{ h.averagePercent == null ? t('authoring.assign.noScores') : t('authoring.assign.average', { n: h.averagePercent }) }}
                </p>
              </div>
              <UButton
                icon="i-lucide-x"
                color="neutral"
                variant="ghost"
                size="sm"
                :aria-label="t('authoring.assign.takeBackFrom', { group: h.group.name })"
                @click="takeBack(h)"
              />
            </li>
          </ul>
        </section>
      </div>
    </template>
    <template #footer>
      <div class="flex justify-end gap-2 w-full">
        <UButton
          :label="t('common.close')"
          color="neutral"
          variant="ghost"
          @click="open = false"
        />
        <UButton
          v-if="!blocked"
          type="submit"
          form="assign-form"
          icon="i-lucide-send"
          :label="picked.length > 1 ? t('authoring.assign.submitN', { n: picked.length }) : t('authoring.assign.submit')"
          :disabled="!picked.length"
          :loading="saving"
          data-testid="assign-submit"
        />
      </div>
    </template>
  </UModal>
</template>
