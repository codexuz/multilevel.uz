<script setup lang="ts">
import { uploadFile } from '~/services/http'

/**
 * Results and certificates for the landing page: a learner's result poster or certificate photo,
 * their name and score, in two rows that scroll past on the home page. Upload several posters at
 * once (each becomes a card named after its file, to fill in), put them in order, hide or delete.
 * Only with the learner's permission: the page says these are real learners.
 */
definePageMeta({ middleware: 'admin' })
useSeoMeta({ title: 'Results & certificates', robots: 'noindex' })

interface Story { id: string, name: string, photoUrl: string | null, avatarUrl: string | null, exam: 'IELTS' | 'MULTILEVEL', before: string | null, after: string, period: string | null, quote: string | null, locales: string[], active: boolean, sortOrder: number }

const toast = useToast()
const { confirm } = useDialogs()
const { data: list, refresh, status } = await useFetch<Story[]>('/api/admin/success-stories', { default: () => [] })

// ─── upload several posters at once ───────────────────────────────────────────────────────────
const bulk = ref<{ done: number, of: number } | null>(null)
const nameFromFile = (f: string) => f.replace(/\.[a-z0-9]+$/i, '').replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Learner'
async function onBulk(e: Event) {
  const input = e.target as HTMLInputElement
  const files = [...(input.files ?? [])]
  input.value = ''
  const ok = files.filter(f => f.size <= 8 * 1024 * 1024)
  if (ok.length < files.length) toast.add({ title: 'Some files are over 8 MB', color: 'error' })
  if (!ok.length) return
  bulk.value = { done: 0, of: ok.length }
  for (const f of ok.reverse()) {
    try {
      const up = await uploadFile(f, { purpose: 'success-photo' })
      await $fetch('/api/admin/success-stories', { method: 'POST', body: { name: nameFromFile(f.name), photoUrl: up.url, exam: 'MULTILEVEL', after: '', locales: [] } })
    } catch (err) {
      toast.add({ title: `${f.name} did not upload`, description: errorMessage(err), color: 'error' })
    }
    if (bulk.value) bulk.value.done++
  }
  bulk.value = null
  await refresh()
}

// ─── one card's form ──────────────────────────────────────────────────────────────────────────
const empty = (): Omit<Story, 'id' | 'sortOrder'> & { id?: string } => ({ name: '', photoUrl: null, avatarUrl: null, exam: 'MULTILEVEL', before: '', after: '', period: '', quote: '', locales: [], active: true })
const draft = ref<ReturnType<typeof empty> | null>(null)
const saving = ref(false)
const uploading = ref<number | null>(null)
function edit(s?: Story) {
  draft.value = s ? { ...s, before: s.before ?? '', period: s.period ?? '', quote: s.quote ?? '', locales: [...s.locales] } : empty()
}
async function onPhoto(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file || !draft.value) return
  if (file.size > 8 * 1024 * 1024) {
    toast.add({ title: 'The picture is over 8 MB', color: 'error' })
    return
  }
  uploading.value = 0
  try {
    const up = await uploadFile(file, { purpose: 'success-photo', onProgress: n => (uploading.value = n) })
    if (draft.value) draft.value.photoUrl = up.url
  } catch (err) {
    toast.add({ title: 'Upload failed', description: errorMessage(err), color: 'error' })
  } finally {
    uploading.value = null
  }
}
const avatarUploading = ref(false)
async function onAvatar(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file || !draft.value) return
  avatarUploading.value = true
  try {
    const up = await uploadFile(file, { purpose: 'success-photo' })
    if (draft.value) draft.value.avatarUrl = up.url
  } catch (err) {
    toast.add({ title: 'Upload failed', description: errorMessage(err), color: 'error' })
  } finally {
    avatarUploading.value = false
  }
}
async function save() {
  const d = draft.value
  if (!d) return
  saving.value = true
  try {
    const body = { name: d.name, photoUrl: d.photoUrl, avatarUrl: d.avatarUrl, exam: d.exam, period: d.period, quote: d.quote, locales: d.locales, active: d.active }
    if (d.id) await $fetch(`/api/admin/success-stories/${d.id}`, { method: 'PATCH', body })
    else await $fetch('/api/admin/success-stories', { method: 'POST', body })
    draft.value = null
    await refresh()
    toast.add({ title: 'Saved', color: 'success' })
  } catch (e) {
    toast.add({ title: 'Not saved', description: errorMessage(e), color: 'error' })
  } finally {
    saving.value = false
  }
}

// ─── order, on and off, delete ────────────────────────────────────────────────────────────────
async function move(i: number, by: -1 | 1) {
  const ids = list.value.map(s => s.id)
  const j = i + by
  if (j < 0 || j >= ids.length) return
  ;[ids[i], ids[j]] = [ids[j]!, ids[i]!]
  list.value = ids.map(id => list.value.find(s => s.id === id)!)
  try {
    await $fetch('/api/admin/success-stories/order', { method: 'PUT', body: { ids } })
  } catch (e) {
    toast.add({ title: 'Order not saved', description: errorMessage(e), color: 'error' })
    await refresh()
  }
}
async function setActive(s: Story, active: boolean) {
  s.active = active
  try {
    await $fetch(`/api/admin/success-stories/${s.id}`, { method: 'PATCH', body: { active } })
  } catch (e) {
    s.active = !active
    toast.add({ title: errorMessage(e), color: 'error' })
  }
}
async function remove(s: Story) {
  if (!await confirm({ title: `Delete ${s.name}?`, description: 'It leaves the home page at once.', confirmLabel: 'Delete', color: 'error' })) return
  try {
    await $fetch(`/api/admin/success-stories/${s.id}`, { method: 'DELETE' })
    await refresh()
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
  }
}
const shown = computed(() => list.value.filter(s => s.active).length)
const LOCALES = [{ label: 'O‘zbekcha', value: 'uz' }, { label: 'Русский', value: 'ru' }, { label: 'English', value: 'en' }]
</script>

<template>
  <AppPage
    title="Results & certificates"
    icon="i-lucide-award"
  >
    <template #actions>
      <UButton
        icon="i-lucide-images"
        label="Upload posters"
        color="neutral"
        variant="soft"
        :loading="!!bulk"
        @click="($refs.bulkInput as HTMLInputElement).click()"
      />
      <UButton
        icon="i-lucide-plus"
        label="Add one"
        @click="edit()"
      />
      <input
        ref="bulkInput"
        type="file"
        accept="image/png,image/jpeg,image/webp"
        multiple
        class="hidden"
        @change="onBulk"
      >
    </template>

    <div class="flex flex-col gap-5">
      <p class="text-sm text-muted max-w-3xl">
        Learners' result posters and certificates, shown on the home page in two rows that scroll past. Upload posters in portrait (3:4 works best); the poster shows the score, so each card needs only the learner's name (taken from the file name; correct it) and the exam. Only put up learners who said yes.
        <span class="text-toned font-medium">{{ shown }} on the home page.</span>
      </p>
      <UProgress
        v-if="bulk"
        :model-value="bulk.done"
        :max="bulk.of"
        size="sm"
      />

      <div
        v-if="status !== 'pending' && !list.length"
        class="rounded-2xl border border-dashed border-accented py-14 flex flex-col items-center text-center gap-3"
      >
        <UIcon
          name="i-lucide-award"
          class="size-10 text-dimmed"
        />
        <p class="font-semibold text-highlighted">
          No results yet
        </p>
        <p class="text-sm text-muted max-w-sm">
          Upload a few posters and the home page shows a "Real results" section with them.
        </p>
      </div>

      <ul class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
        <li
          v-for="(s, i) in list"
          :key="s.id"
          class="group rounded-2xl ring ring-default bg-default overflow-hidden flex flex-col"
          :class="s.active ? '' : 'opacity-60'"
        >
          <button
            type="button"
            class="relative aspect-[3/4] bg-elevated overflow-hidden"
            @click="edit(s)"
          >
            <img
              v-if="s.photoUrl"
              :src="s.photoUrl"
              :alt="s.name"
              class="size-full object-cover"
              loading="lazy"
            >
            <span
              v-else
              class="size-full grid place-items-center text-center p-4 text-xs text-muted"
            >
              <span>
                <UIcon
                  name="i-lucide-quote"
                  class="size-6 text-dimmed mb-1"
                /><br>No poster: shown only as a quote card
              </span>
            </span>
          </button>
          <div class="p-3 flex flex-col gap-2">
            <div class="min-w-0">
              <p class="font-semibold text-sm text-highlighted truncate">
                {{ s.name }}
              </p>
              <p class="text-xs text-muted truncate">
                {{ s.exam === 'IELTS' ? 'IELTS' : 'Multilevel' }}
                <template v-if="s.locales.length">
                  · {{ s.locales.join('/').toUpperCase() }}
                </template>
              </p>
            </div>
            <div class="flex items-center gap-1">
              <USwitch
                :model-value="s.active"
                size="sm"
                :aria-label="`Show ${s.name}`"
                @update:model-value="setActive(s, $event)"
              />
              <span class="flex-1" />
              <UButton
                icon="i-lucide-chevron-left"
                size="xs"
                color="neutral"
                variant="ghost"
                :disabled="i === 0"
                aria-label="Earlier"
                @click="move(i, -1)"
              />
              <UButton
                icon="i-lucide-chevron-right"
                size="xs"
                color="neutral"
                variant="ghost"
                :disabled="i === list.length - 1"
                aria-label="Later"
                @click="move(i, 1)"
              />
              <UButton
                icon="i-lucide-trash-2"
                size="xs"
                color="error"
                variant="ghost"
                aria-label="Delete"
                @click="remove(s)"
              />
            </div>
          </div>
        </li>
      </ul>
    </div>

    <UModal
      :open="!!draft"
      :title="draft?.id ? 'Edit result' : 'Add a result'"
      :ui="{ content: 'max-w-2xl' }"
      @update:open="v => !v && (draft = null)"
    >
      <template #body>
        <div
          v-if="draft"
          class="grid sm:grid-cols-[12rem_1fr] gap-5"
        >
          <div class="flex flex-col gap-2">
            <div class="relative aspect-[3/4] rounded-xl overflow-hidden bg-elevated ring ring-default">
              <img
                v-if="draft.photoUrl"
                :src="draft.photoUrl"
                alt=""
                class="size-full object-cover"
              >
              <span
                v-else
                class="size-full grid place-items-center text-dimmed"
              >
                <UIcon
                  name="i-lucide-image"
                  class="size-8"
                />
              </span>
              <div
                v-if="uploading != null"
                class="absolute inset-0 bg-black/50 grid place-items-center text-white text-sm font-semibold"
              >
                {{ uploading }}%
              </div>
            </div>
            <UButton
              :label="draft.photoUrl ? 'Change poster' : 'Upload poster'"
              icon="i-lucide-upload"
              color="neutral"
              variant="soft"
              size="sm"
              block
              @click="($refs.photoInput as HTMLInputElement).click()"
            />
            <UButton
              v-if="draft.photoUrl"
              label="No poster"
              color="neutral"
              variant="link"
              size="xs"
              @click="draft.photoUrl = null"
            />
            <input
              ref="photoInput"
              type="file"
              accept="image/png,image/jpeg,image/webp"
              class="hidden"
              @change="onPhoto"
            >
            <p class="text-xs text-muted">
              Without a poster, it shows only as a quote card (if it has a quote).
            </p>
          </div>
          <div class="flex flex-col gap-4">
            <UFormField
              label="Learner's name"
              required
            >
              <UInput
                v-model="draft.name"
                class="w-full"
                maxlength="80"
              />
            </UFormField>
            <UFormField label="Exam">
              <UTabs
                v-model="draft.exam"
                :items="[{ label: 'Multilevel', value: 'MULTILEVEL' }, { label: 'IELTS', value: 'IELTS' }]"
                :content="false"
                size="sm"
              />
            </UFormField>
            <UFormField
              label="How long it took"
              hint="optional, e.g. 3 months"
            >
              <UInput
                v-model="draft.period!"
                class="w-full"
                maxlength="40"
              />
            </UFormField>
            <UFormField
              label="In their words"
              hint="optional: shown as a testimonial card"
            >
              <UTextarea
                v-model="draft.quote!"
                class="w-full"
                :rows="2"
                autoresize
                maxlength="400"
              />
            </UFormField>
            <UFormField
              v-if="draft.quote"
              label="Face photo"
              hint="optional, for the testimonial card"
            >
              <div class="flex items-center gap-3">
                <UAvatar
                  :src="draft.avatarUrl ?? undefined"
                  :alt="draft.name || '?'"
                  size="lg"
                />
                <UButton
                  :label="draft.avatarUrl ? 'Change' : 'Upload'"
                  icon="i-lucide-upload"
                  size="xs"
                  color="neutral"
                  variant="soft"
                  :loading="avatarUploading"
                  @click="($refs.avatarInput as HTMLInputElement).click()"
                />
                <UButton
                  v-if="draft.avatarUrl"
                  label="Remove"
                  size="xs"
                  color="neutral"
                  variant="link"
                  @click="draft.avatarUrl = null"
                />
                <input
                  ref="avatarInput"
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  class="hidden"
                  @change="onAvatar"
                >
              </div>
            </UFormField>
            <UFormField
              label="Show on"
              hint="none ticked: every language"
            >
              <UCheckboxGroup
                v-model="draft.locales"
                :items="LOCALES"
                orientation="horizontal"
              />
            </UFormField>
            <USwitch
              v-model="draft.active"
              label="On the home page"
            />
          </div>
        </div>
      </template>
      <template #footer>
        <div class="flex justify-end gap-2 w-full">
          <UButton
            label="Cancel"
            color="neutral"
            variant="ghost"
            @click="draft = null"
          />
          <UButton
            label="Save"
            :loading="saving"
            :disabled="!draft?.name.trim() || (!draft?.photoUrl && !draft?.quote?.trim())"
            @click="save"
          />
        </div>
      </template>
    </UModal>
  </AppPage>
</template>
