<script setup lang="ts">
import { uploadFile } from '~/services/http'

/**
 * Certificates for the landing page: learners' result posters and certificate photos, which drift
 * past in two rows on the home page. Upload several at once (each named after its file, to correct),
 * put them in order, hide or delete. Only with the learner's permission.
 */
definePageMeta({ middleware: 'admin' })
useSeoMeta({ title: 'Certificates', robots: 'noindex' })

interface Certificate { id: string, name: string, photoUrl: string | null, exam: 'IELTS' | 'MULTILEVEL', locales: string[], active: boolean, sortOrder: number }

const toast = useToast()
const { confirm } = useDialogs()
const { data: list, refresh, status } = await useFetch<Certificate[]>('/api/admin/success-stories', { default: () => [] })
const shown = computed(() => list.value.filter(s => s.active && s.photoUrl).length)
const MAX = 8 * 1024 * 1024

// ─── upload several at once ───────────────────────────────────────────────────────────────────
const bulk = ref<{ done: number, of: number } | null>(null)
const nameFromFile = (f: string) => f.replace(/\.[a-z0-9]+$/i, '').replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Learner'
async function onBulk(e: Event) {
  const input = e.target as HTMLInputElement
  const files = [...(input.files ?? [])]
  input.value = ''
  const ok = files.filter(f => f.size <= MAX)
  if (ok.length < files.length) toast.add({ title: 'Some files are over 8 MB', color: 'error' })
  if (!ok.length) return
  bulk.value = { done: 0, of: ok.length }
  // Last file first: each new one goes to the front, so they end up in the order picked.
  for (const f of ok.reverse()) {
    try {
      const up = await uploadFile(f, { purpose: 'success-photo' })
      await $fetch('/api/admin/success-stories', { method: 'POST', body: { name: nameFromFile(f.name), photoUrl: up.url, exam: 'MULTILEVEL', locales: [] } })
    } catch (err) {
      toast.add({ title: `${f.name} did not upload`, description: errorMessage(err), color: 'error' })
    }
    if (bulk.value) bulk.value.done++
  }
  bulk.value = null
  await refresh()
}

// ─── one certificate ──────────────────────────────────────────────────────────────────────────
type Draft = Omit<Certificate, 'id' | 'sortOrder'> & { id?: string }
const draft = ref<Draft | null>(null)
const saving = ref(false)
const uploading = ref<number | null>(null)
const photoInput = ref<HTMLInputElement>()
const bulkInput = ref<HTMLInputElement>()
function edit(s?: Certificate) {
  draft.value = s ? { ...s, locales: [...s.locales] } : { name: '', photoUrl: null, exam: 'MULTILEVEL', locales: [], active: true }
}
async function onPhoto(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file || !draft.value) return
  if (file.size > MAX) {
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
async function save() {
  const d = draft.value
  if (!d) return
  saving.value = true
  try {
    const body = { name: d.name, photoUrl: d.photoUrl, exam: d.exam, locales: d.locales, active: d.active }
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
async function setActive(s: Certificate, active: boolean) {
  s.active = active
  try {
    await $fetch(`/api/admin/success-stories/${s.id}`, { method: 'PATCH', body: { active } })
  } catch (e) {
    s.active = !active
    toast.add({ title: errorMessage(e), color: 'error' })
  }
}
async function remove(s: Certificate) {
  if (!await confirm({ title: `Delete ${s.name}'s certificate?`, description: 'It leaves the home page at once.', confirmLabel: 'Delete', color: 'error' })) return
  try {
    await $fetch(`/api/admin/success-stories/${s.id}`, { method: 'DELETE' })
    await refresh()
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
  }
}
const LOCALES = [{ label: 'O‘zbekcha', value: 'uz' }, { label: 'Русский', value: 'ru' }, { label: 'English', value: 'en' }]
</script>

<template>
  <AppPage
    title="Certificates"
    icon="i-lucide-award"
  >
    <template #actions>
      <UButton
        icon="i-lucide-images"
        label="Upload certificates"
        :loading="!!bulk"
        @click="bulkInput?.click()"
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
        Learners' result posters and certificates, drifting past in two rows on the home page. Portrait pictures (3:4) look best. Pick several at once; each takes its file's name as the learner's name, so correct it if needed. Only put up learners who said yes.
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
          No certificates yet
        </p>
        <p class="text-sm text-muted max-w-sm">
          Upload a few and the home page shows a "Real results" section with them.
        </p>
        <UButton
          icon="i-lucide-images"
          label="Upload certificates"
          @click="bulkInput?.click()"
        />
      </div>

      <ul class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
        <li
          v-for="(s, i) in list"
          :key="s.id"
          class="rounded-2xl ring ring-default bg-default overflow-hidden flex flex-col"
          :class="s.active ? '' : 'opacity-60'"
        >
          <button
            type="button"
            class="relative aspect-[3/4] bg-elevated overflow-hidden"
            :aria-label="`Edit ${s.name}`"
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
              class="size-full grid place-items-center text-xs text-warning"
            >No picture: not shown</span>
          </button>
          <div class="p-3 flex flex-col gap-2">
            <div class="min-w-0">
              <p class="font-semibold text-sm text-highlighted truncate">
                {{ s.name }}
              </p>
              <p class="text-xs text-muted truncate">
                {{ s.exam === 'IELTS' ? 'IELTS' : 'Multilevel' }}<template v-if="s.locales.length">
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
      title="Certificate"
      :ui="{ content: 'max-w-xl' }"
      @update:open="v => !v && (draft = null)"
    >
      <template #body>
        <div
          v-if="draft"
          class="grid sm:grid-cols-[11rem_1fr] gap-5"
        >
          <div class="flex flex-col gap-2">
            <button
              type="button"
              class="relative aspect-[3/4] rounded-xl overflow-hidden bg-elevated ring ring-default grid place-items-center text-dimmed"
              aria-label="Change picture"
              @click="photoInput?.click()"
            >
              <img
                v-if="draft.photoUrl"
                :src="draft.photoUrl"
                alt=""
                class="absolute inset-0 size-full object-cover"
              >
              <UIcon
                v-else
                name="i-lucide-image-plus"
                class="size-8"
              />
              <span
                v-if="uploading != null"
                class="absolute inset-0 bg-black/50 grid place-items-center text-white text-sm font-semibold"
              >{{ uploading }}%</span>
            </button>
            <UButton
              :label="draft.photoUrl ? 'Change picture' : 'Upload picture'"
              icon="i-lucide-upload"
              color="neutral"
              variant="soft"
              size="sm"
              block
              @click="photoInput?.click()"
            />
            <input
              ref="photoInput"
              type="file"
              accept="image/png,image/jpeg,image/webp"
              class="hidden"
              @change="onPhoto"
            >
          </div>
          <div class="flex flex-col gap-4">
            <UFormField
              label="Learner's name"
              hint="read out to screen readers"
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
            :disabled="!draft?.name.trim() || !draft?.photoUrl"
            @click="save"
          />
        </div>
      </template>
    </UModal>
  </AppPage>
</template>
