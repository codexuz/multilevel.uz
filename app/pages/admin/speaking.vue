<script setup lang="ts">
/**
 * Live Speaking moderation: the reports students sent (dismiss, pause the student, hide a recording,
 * lift a pause) and the topic bank (add, edit, set a day's Daily Topic, turn off).
 */
definePageMeta({ middleware: 'admin', layout: 'admin' })
useSeoMeta({ title: 'Live Speaking', robots: 'noindex' })

interface Person { id: string, name: string, email: string | null, bannedUntil: string | null, reports: number }
interface Report {
  id: string
  reason: string
  details: string | null
  status: string
  resolution: string | null
  createdAt: string
  resolvedAt: string | null
  reporter: Person
  reported: Person
  room: { id: string, title: string, kind: string } | null
  entry: { id: string, audioRef: string, hidden: boolean } | null
}
interface Topic {
  id: string
  title: string
  prompt: string
  category: string
  level: string
  followUps: string[]
  words: string[]
  imageUrl: string | null
  dailyOn: string | null
  active: boolean
}

const toast = useToast()
const tab = ref('reports')
const status = ref('OPEN')
const { data: reports, refresh: refreshReports } = await useFetch<Report[]>('/api/admin/speaking/reports', { query: { status } })
const { data: topics, refresh: refreshTopics } = await useFetch<Topic[]>('/api/admin/speaking/topics')

const when = (d: string) => localeDate(d, 'en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const REASONS: Record<string, string> = { RUDE: 'Rude', HARASSMENT: 'Harassment', INAPPROPRIATE: 'Inappropriate', SPAM: 'Spam', NOT_ENGLISH: 'Not English', OTHER: 'Other' }

async function resolve(r: Report, action: 'DISMISS' | 'BAN' | 'HIDE' | 'UNBAN', days?: number) {
  try {
    await $fetch(`/api/admin/speaking/reports/${r.id}`, { method: 'POST', body: { action, days } })
    toast.add({ title: action === 'DISMISS' ? 'Report dismissed' : action === 'BAN' ? `${r.reported.name} paused for ${days} day(s)` : action === 'HIDE' ? 'Recording hidden' : 'Pause lifted', color: 'success' })
    await refreshReports()
  } catch (e: any) {
    toast.add({ title: e?.data?.message || 'Could not save', color: 'error' })
  }
}
const banItems = (r: Report) => [[1, 7, 30, 365].map(d => ({ label: d === 365 ? '1 year' : `${d} day${d > 1 ? 's' : ''}`, onSelect: () => resolve(r, 'BAN', d) }))]

// Topics
const category = ref('ALL')
const shownTopics = computed(() => (topics.value ?? []).filter(x => category.value === 'ALL' || x.category === category.value))
const editing = ref<Partial<Topic> & { followText?: string, wordText?: string } | null>(null)
const saving = ref(false)
function edit(x?: Topic) {
  editing.value = x
    ? { ...x, followText: x.followUps.join('\n'), wordText: x.words.join(', ') }
    : { title: '', prompt: '', category: 'DISCUSSION', level: 'B1', followText: '', wordText: '', active: true, dailyOn: null }
}
async function saveTopic() {
  const e = editing.value!
  const body = {
    title: e.title, prompt: e.prompt, category: e.category, level: e.level, active: e.active,
    followUps: (e.followText ?? '').split('\n').map(s => s.trim()).filter(Boolean),
    words: (e.wordText ?? '').split(',').map(s => s.trim()).filter(Boolean),
    dailyOn: e.dailyOn || ''
  }
  saving.value = true
  try {
    if (e.id) await $fetch(`/api/admin/speaking/topics/${e.id}`, { method: 'PATCH', body })
    else await $fetch('/api/admin/speaking/topics', { method: 'POST', body })
    editing.value = null
    await refreshTopics()
  } catch (err: any) {
    toast.add({ title: err?.data?.message || 'Could not save', color: 'error' })
  } finally {
    saving.value = false
  }
}
async function toggle(x: Topic) {
  await $fetch(`/api/admin/speaking/topics/${x.id}`, { method: 'PATCH', body: { active: !x.active } })
  await refreshTopics()
}
const categoryItems = [{ label: 'All', value: 'ALL' }, ...ROOM_CATEGORY_IDS.map(c => ({ label: c.charAt(0) + c.slice(1).toLowerCase(), value: c }))]
</script>

<template>
  <AppPage
    title="Live Speaking"
    icon="i-lucide-audio-lines"
    wide
  >
    <div class="flex flex-col gap-5 w-full max-w-6xl">
      <UTabs
        v-model="tab"
        :items="[{ label: 'Reports', value: 'reports', icon: 'i-lucide-flag' }, { label: 'Topics', value: 'topics', icon: 'i-lucide-messages-square' }]"
        :content="false"
        class="w-fit"
      />

      <template v-if="tab === 'reports'">
        <UTabs
          v-model="status"
          :items="[{ label: 'Open', value: 'OPEN' }, { label: 'Actioned', value: 'ACTIONED' }, { label: 'Dismissed', value: 'DISMISSED' }, { label: 'All', value: 'ALL' }]"
          :content="false"
          size="sm"
          class="w-fit"
        />
        <div
          v-if="!reports?.length"
          class="rounded-xl border border-dashed border-default py-12 text-center text-muted"
        >
          No reports here.
        </div>
        <UCard
          v-for="r in reports"
          :key="r.id"
          :ui="{ body: 'p-4 sm:p-5 flex flex-col gap-3' }"
          :data-testid="`report-${r.id}`"
        >
          <div class="flex flex-wrap items-start gap-3">
            <UBadge
              :label="REASONS[r.reason] ?? r.reason"
              color="error"
              variant="subtle"
            />
            <div class="flex-1 min-w-0">
              <p class="font-semibold text-highlighted">
                {{ r.reported.name }}
                <span class="text-xs font-normal text-muted">{{ r.reported.email }} · {{ r.reported.reports }} report(s) in total</span>
              </p>
              <p class="text-sm text-muted">
                Reported by {{ r.reporter.name }} · {{ when(r.createdAt) }}
                <template v-if="r.room">
                  · in {{ r.room.kind === 'MATCH' ? 'a Quick Match' : `room “${r.room.title}”` }}
                </template>
                <template v-else-if="r.entry">
                  · on a Daily Topic answer
                </template>
              </p>
            </div>
            <UBadge
              v-if="r.reported.bannedUntil"
              :label="`Paused until ${when(r.reported.bannedUntil)}`"
              color="warning"
              variant="subtle"
              icon="i-lucide-ban"
            />
            <UBadge
              :label="r.status"
              :color="r.status === 'OPEN' ? 'info' : 'neutral'"
              variant="outline"
            />
          </div>
          <p
            v-if="r.details"
            class="text-sm rounded-lg bg-elevated/60 px-3 py-2"
          >
            {{ r.details }}
          </p>
          <AudioPlayer
            v-if="r.entry"
            :src="r.entry.audioRef"
            compact
          />
          <p
            v-if="r.resolution"
            class="text-sm text-muted"
          >
            Outcome: {{ r.resolution }}
          </p>
          <div class="flex flex-wrap gap-2">
            <UButton
              v-if="r.status === 'OPEN'"
              label="Dismiss"
              color="neutral"
              variant="outline"
              size="sm"
              @click="resolve(r, 'DISMISS')"
            />
            <UDropdownMenu :items="banItems(r)">
              <UButton
                label="Pause student"
                icon="i-lucide-ban"
                color="error"
                variant="soft"
                size="sm"
                trailing-icon="i-lucide-chevron-down"
              />
            </UDropdownMenu>
            <UButton
              v-if="r.entry && !r.entry.hidden"
              label="Hide recording"
              icon="i-lucide-eye-off"
              color="warning"
              variant="soft"
              size="sm"
              @click="resolve(r, 'HIDE')"
            />
            <UButton
              v-if="r.reported.bannedUntil"
              label="Lift pause"
              icon="i-lucide-undo-2"
              color="neutral"
              variant="ghost"
              size="sm"
              @click="resolve(r, 'UNBAN')"
            />
          </div>
        </UCard>
      </template>

      <template v-else>
        <div class="flex flex-wrap items-center justify-between gap-3">
          <UTabs
            v-model="category"
            :items="categoryItems"
            :content="false"
            size="sm"
          />
          <UButton
            label="Add topic"
            icon="i-lucide-plus"
            @click="edit()"
          />
        </div>
        <UCard :ui="{ body: 'p-0 divide-y divide-default' }">
          <div
            v-for="x in shownTopics"
            :key="x.id"
            class="flex items-start gap-3 px-4 py-3"
            :class="x.active ? '' : 'opacity-50'"
          >
            <UIcon
              :name="categoryIcon(x.category)"
              class="size-5 text-primary mt-0.5 shrink-0"
            />
            <div class="flex-1 min-w-0">
              <p class="font-medium text-highlighted">
                {{ x.title }}
                <UBadge
                  :label="x.level"
                  color="neutral"
                  variant="outline"
                  size="sm"
                  class="ms-1"
                />
                <UBadge
                  v-if="x.dailyOn"
                  :label="`Daily · ${x.dailyOn}`"
                  color="warning"
                  variant="subtle"
                  size="sm"
                  class="ms-1"
                />
              </p>
              <p class="text-sm text-muted line-clamp-1">
                {{ x.prompt }}
              </p>
            </div>
            <USwitch
              :model-value="x.active"
              @update:model-value="toggle(x)"
            />
            <UButton
              icon="i-lucide-pencil"
              color="neutral"
              variant="ghost"
              size="sm"
              aria-label="Edit"
              @click="edit(x)"
            />
          </div>
        </UCard>
      </template>
    </div>

    <UModal
      :open="!!editing"
      :title="editing?.id ? 'Edit topic' : 'New topic'"
      :ui="{ content: 'max-w-xl', footer: 'justify-end' }"
      @update:open="(v: boolean) => !v && (editing = null)"
    >
      <template #body>
        <div
          v-if="editing"
          class="flex flex-col gap-4"
        >
          <div class="grid sm:grid-cols-3 gap-3">
            <UFormField
              label="Title"
              class="sm:col-span-3"
            >
              <UInput
                v-model="editing.title"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Category">
              <USelect
                v-model="editing.category"
                :items="[...ROOM_CATEGORY_IDS] as string[]"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Level">
              <USelect
                v-model="editing.level"
                :items="[...ARENA_LEVELS] as string[]"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Daily Topic on">
              <UInput
                :model-value="editing.dailyOn ?? ''"
                type="date"
                class="w-full"
                @update:model-value="(v: string) => editing && (editing.dailyOn = v || null)"
              />
            </UFormField>
          </div>
          <UFormField label="Question">
            <UTextarea
              v-model="editing.prompt"
              :rows="2"
              autoresize
              class="w-full"
            />
          </UFormField>
          <UFormField
            label="Follow-up questions"
            hint="One per line"
          >
            <UTextarea
              v-model="editing.followText"
              :rows="3"
              autoresize
              class="w-full"
            />
          </UFormField>
          <UFormField
            label="Words to use"
            hint="Comma-separated (vocabulary rooms)"
          >
            <UInput
              v-model="editing.wordText"
              class="w-full"
            />
          </UFormField>
        </div>
      </template>
      <template #footer>
        <UButton
          label="Cancel"
          color="neutral"
          variant="ghost"
          @click="editing = null"
        />
        <UButton
          label="Save"
          :loading="saving"
          :disabled="!editing?.title || !editing?.prompt"
          @click="saveTopic"
        />
      </template>
    </UModal>
  </AppPage>
</template>
