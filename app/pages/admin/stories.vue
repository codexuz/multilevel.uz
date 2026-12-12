<script setup lang="ts">
import { uploadFile } from '~/services/http'

/**
 * Stories for the student and teacher home pages: each is a ring with a run of photo and video
 * slides (with captions and links), shown to the people it targets between its dates. The list is
 * the row's order; stories a person has not seen yet always come first for them.
 */
definePageMeta({ middleware: 'admin' })
useSeoMeta({ title: 'Stories', robots: 'noindex' })

const toast = useToast()
const { confirm } = useDialogs()
const { data: list, refresh, status } = await useFetch<AdminStory[]>('/api/admin/stories', { default: () => [] })

const STATUS = {
  LIVE: { label: 'Live', color: 'success' },
  SCHEDULED: { label: 'Scheduled', color: 'info' },
  EMPTY: { label: 'No slides', color: 'warning' },
  PAUSED: { label: 'Paused', color: 'neutral' },
  ENDED: { label: 'Ended', color: 'neutral' }
} as const
const statusOf = (s: AdminStory) => STATUS[storyStatus(s)]
const nf = (n: number) => n.toLocaleString('en-US')
const day = (d: string | null) => d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : null

function whoOf(s: AdminStory) {
  const parts = [s.audiences.length === 1 ? (s.audiences[0] === 'student' ? 'Students' : 'Teachers') : 'Students and teachers']
  if (s.exams.length) parts.push(s.exams.map(e => e === 'IELTS' ? 'IELTS' : 'Multilevel').join(' + '))
  if (s.locales.length) parts.push(s.locales.map(l => l.toUpperCase()).join('/'))
  return parts.join(' · ')
}
function datesOf(s: { startsAt: string | null, endsAt: string | null }) {
  const a = day(s.startsAt)
  const b = day(s.endsAt)
  if (a && b) return `${a} – ${b}`
  if (a) return `From ${a}`
  if (b) return `Until ${b}`
  return 'No end date'
}
const slidesLabel = (s: AdminStory) => {
  const v = s.slides.filter(x => x.kind === 'VIDEO').length
  const p = s.slides.length - v
  return [p && `${p} photo${p === 1 ? '' : 's'}`, v && `${v} video${v === 1 ? '' : 's'}`].filter(Boolean).join(', ')
}

// The row's order
const moving = ref(false)
async function move(i: number, by: -1 | 1) {
  const ids = list.value.map(s => s.id)
  const j = i + by
  if (j < 0 || j >= ids.length) return
  ;[ids[i], ids[j]] = [ids[j]!, ids[i]!]
  list.value = ids.map(id => list.value.find(s => s.id === id)!)
  moving.value = true
  try {
    await $fetch('/api/admin/stories/order', { method: 'PUT', body: { ids } })
  } catch (e) {
    toast.add({ title: 'Order not saved', description: errorMessage(e), color: 'error' })
    await refresh()
  } finally {
    moving.value = false
  }
}

const busy = ref<string | null>(null)
async function setActive(s: AdminStory, active: boolean) {
  busy.value = s.id
  try {
    await $fetch(`/api/admin/stories/${s.id}`, { method: 'PATCH', body: { active } })
    await refresh()
  } catch (e) {
    toast.add({ title: 'Not saved', description: errorMessage(e), color: 'error' })
  } finally {
    busy.value = null
  }
}
async function remove(s: AdminStory) {
  if (!await confirm({ title: 'Delete this story?', description: `“${s.title}” and who saw it will be gone. To take it down but keep the numbers, pause it instead.`, confirmLabel: 'Delete', color: 'error' })) return
  try {
    await $fetch(`/api/admin/stories/${s.id}`, { method: 'DELETE' })
    toast.add({ title: 'Story deleted', color: 'success' })
    await refresh()
  } catch (e) {
    toast.add({ title: 'Not deleted', description: errorMessage(e), color: 'error' })
  }
}

// Watching stories as people will
const preview = ref<StoryCard[] | null>(null)
const asCard = (s: { id: string, title: string, coverUrl: string | null, slides: StorySlide[], updatedAt?: string }): StoryCard =>
  ({ id: s.id, title: s.title || 'Story', coverUrl: s.coverUrl, slides: s.slides, seen: [], updatedAt: s.updatedAt ?? new Date().toISOString() })
function watchFrom(s: AdminStory) {
  const live = list.value.filter(x => storyStatus(x) === 'LIVE')
  preview.value = (live.some(x => x.id === s.id) ? live : [s]).map(asCard)
  previewStart.value = preview.value.findIndex(x => x.id === s.id)
}
const previewStart = ref(0)

// The editor
interface DraftSlide extends StorySlide { seconds: number }
interface Draft {
  id: string | null
  title: string
  cover: string
  slides: DraftSlide[]
  audiences: string[]
  exams: string[]
  locales: string[]
  startsAt: string
  endsAt: string
  active: boolean
}
const draft = ref<Draft | null>(null)
const saving = ref(false)
const uploading = ref<{ done: number, of: number, pct: number } | null>(null)
const pasted = ref('')

function toLocalInput(d: string | null) {
  if (!d) return ''
  const x = new Date(d)
  x.setMinutes(x.getMinutes() - x.getTimezoneOffset())
  return x.toISOString().slice(0, 16)
}
const toDraftSlide = (s: StorySlide): DraftSlide => ({ ...s, seconds: Math.round((s.duration || STORY_IMAGE_MS.default) / 1000) })

function openNew() {
  draft.value = { id: null, title: '', cover: '', slides: [], audiences: [], exams: [], locales: [], startsAt: '', endsAt: '', active: true }
  pasted.value = ''
}
function openEdit(s: AdminStory) {
  draft.value = {
    id: s.id,
    title: s.title,
    cover: s.cover ?? '',
    slides: s.slides.map(toDraftSlide),
    audiences: [...s.audiences],
    exams: [...s.exams],
    locales: [...s.locales],
    startsAt: toLocalInput(s.startsAt),
    endsAt: toLocalInput(s.endsAt),
    active: s.active
  }
  pasted.value = ''
}
function toggleIn(key: 'audiences' | 'exams' | 'locales', value: string, on: boolean) {
  const d = draft.value
  if (!d) return
  d[key] = on ? [...new Set([...d[key], value])] : d[key].filter(v => v !== value)
}

function addSlide(url: string, kind: StorySlideKind) {
  draft.value?.slides.push({ id: crypto.randomUUID(), kind, url, duration: kind === 'VIDEO' ? 0 : STORY_IMAGE_MS.default, seconds: STORY_IMAGE_MS.default / 1000, caption: null, linkUrl: null, linkLabel: null })
}
function addPasted() {
  const url = cleanStoryMedia(pasted.value)
  if (!url) {
    toast.add({ title: 'That is not a link to a photo or video', color: 'error' })
    return
  }
  addSlide(url, looksLikeVideo(url) ? 'VIDEO' : 'IMAGE')
  pasted.value = ''
}
function moveSlide(i: number, by: -1 | 1) {
  const s = draft.value?.slides
  if (!s || i + by < 0 || i + by >= s.length) return
  ;[s[i], s[i + by]] = [s[i + by]!, s[i]!]
}

const fileInput = ref<HTMLInputElement | null>(null)
const coverInput = ref<HTMLInputElement | null>(null)
const tooBig = (f: File) => f.size > (f.type.startsWith('video/') ? 50 : 10) * 1024 * 1024
async function onFiles(e: Event) {
  const input = e.target as HTMLInputElement
  const files = [...(input.files ?? [])].slice(0, STORY_MAX_SLIDES)
  input.value = ''
  if (!files.length || !draft.value) return
  const big = files.filter(tooBig)
  if (big.length) toast.add({ title: 'Too big to upload', description: `${big.map(f => f.name).join(', ')}: photos up to 10 MB, videos up to 50 MB.`, color: 'error' })
  const ok = files.filter(f => !tooBig(f))
  uploading.value = { done: 0, of: ok.length, pct: 0 }
  for (const f of ok) {
    try {
      const up = await uploadFile(f, { purpose: 'story-media', onProgress: n => uploading.value && (uploading.value.pct = n) })
      addSlide(up.url, f.type.startsWith('video/') ? 'VIDEO' : 'IMAGE')
    } catch (err) {
      toast.add({ title: `${f.name} did not upload`, description: errorMessage(err), color: 'error' })
    }
    if (uploading.value) uploading.value = { ...uploading.value, done: uploading.value.done + 1, pct: 0 }
  }
  uploading.value = null
}
const coverUploading = ref<number | null>(null)
async function onCover(e: Event) {
  const input = e.target as HTMLInputElement
  const f = input.files?.[0]
  input.value = ''
  if (!f || !draft.value) return
  if (!f.type.startsWith('image/') || tooBig(f)) {
    toast.add({ title: 'Pick a picture up to 10 MB', color: 'error' })
    return
  }
  coverUploading.value = 0
  try {
    const up = await uploadFile(f, { purpose: 'story-media', onProgress: n => (coverUploading.value = n) })
    if (draft.value) draft.value.cover = up.url
  } catch (err) {
    toast.add({ title: 'Upload failed', description: errorMessage(err), color: 'error' })
  } finally {
    coverUploading.value = null
  }
}

const slidesOut = computed<StorySlide[]>(() => (draft.value?.slides ?? []).map(({ seconds, ...s }) => ({
  ...s,
  duration: s.kind === 'VIDEO' ? 0 : Math.max(3, Math.min(15, Number(seconds) || 5)) * 1000,
  linkUrl: s.linkUrl?.trim() || null,
  linkLabel: s.linkUrl?.trim() ? (s.linkLabel?.trim() || null) : null,
  caption: s.caption?.trim() || null
})))
const badLinks = computed(() => slidesOut.value.map(s => !!s.linkUrl && !cleanStoryLink(s.linkUrl)))
const badCover = computed(() => !!draft.value?.cover.trim() && !cleanStoryMedia(draft.value.cover))
const badDates = computed(() => {
  const d = draft.value
  return !!d?.startsAt && !!d.endsAt && new Date(d.endsAt) <= new Date(d.startsAt)
})
const canSave = computed(() => !!draft.value?.title.trim() && slidesOut.value.length > 0 && !badLinks.value.some(Boolean) && !badCover.value && !badDates.value)
const draftCover = computed(() => draft.value ? storyCoverOf(cleanStoryMedia(draft.value.cover), slidesOut.value) : null)

function previewDraft() {
  const d = draft.value
  if (!d || !slidesOut.value.length) return
  preview.value = [asCard({ id: d.id ?? 'draft', title: d.title, coverUrl: draftCover.value, slides: slidesOut.value })]
  previewStart.value = 0
}

async function save() {
  const d = draft.value
  if (!d || !canSave.value) return
  saving.value = true
  try {
    const body = {
      title: d.title,
      coverUrl: d.cover.trim() || null,
      slides: slidesOut.value,
      audiences: d.audiences,
      exams: d.exams,
      locales: d.locales,
      startsAt: d.startsAt ? new Date(d.startsAt).toISOString() : null,
      endsAt: d.endsAt ? new Date(d.endsAt).toISOString() : null,
      active: d.active
    }
    if (d.id) await $fetch(`/api/admin/stories/${d.id}`, { method: 'PATCH', body })
    else await $fetch('/api/admin/stories', { method: 'POST', body })
    toast.add({ title: d.id ? 'Story saved' : 'Story published', color: 'success' })
    draft.value = null
    await refresh()
  } catch (e) {
    toast.add({ title: 'Not saved', description: errorMessage(e), color: 'error' })
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <AppPage
    title="Stories"
    icon="i-lucide-circle-dashed"
  >
    <template #actions>
      <UButton
        label="New story"
        icon="i-lucide-plus"
        data-testid="story-new"
        @click="openNew"
      />
    </template>

    <div class="flex flex-col gap-4 max-w-4xl w-full">
      <p class="text-sm text-muted max-w-2xl">
        Rings at the top of the student and teacher home pages that open full screen. A ring stays bright until someone has seen every slide; stories they have not seen come first, then the order below.
      </p>

      <UEmpty
        v-if="!list.length && status !== 'pending'"
        icon="i-lucide-circle-dashed"
        title="No stories yet"
        description="Add photos or videos, a caption and a link, and pick who sees it."
        :actions="[{ label: 'New story', icon: 'i-lucide-plus', onClick: openNew }]"
      />

      <ol
        v-else
        class="flex flex-col gap-3"
      >
        <li
          v-for="(s, i) in list"
          :key="s.id"
        >
          <UCard
            :ui="{ body: 'p-3 sm:p-4' }"
            :data-testid="`story-card-${s.id}`"
          >
            <div class="flex gap-3 sm:gap-4 items-start">
              <div class="flex flex-col -my-1 -ms-1">
                <UButton
                  icon="i-lucide-chevron-up"
                  size="xs"
                  color="neutral"
                  variant="ghost"
                  aria-label="Move up"
                  :disabled="i === 0 || moving"
                  @click="move(i, -1)"
                />
                <UButton
                  icon="i-lucide-chevron-down"
                  size="xs"
                  color="neutral"
                  variant="ghost"
                  aria-label="Move down"
                  :disabled="i === list.length - 1 || moving"
                  :data-testid="`story-down-${s.id}`"
                  @click="move(i, 1)"
                />
              </div>
              <button
                type="button"
                class="admin-ring shrink-0 grid size-14 sm:size-16 place-items-center rounded-full p-[2px]"
                :class="{ 'is-off': statusOf(s).color !== 'success' }"
                aria-label="Watch"
                @click="watchFrom(s)"
              >
                <span class="relative grid size-full place-items-center overflow-hidden rounded-full border-2 border-[var(--ui-bg)] bg-primary/10 text-primary font-semibold">
                  <img
                    v-if="s.coverUrl"
                    :src="s.coverUrl"
                    alt=""
                    loading="lazy"
                    class="absolute inset-0 size-full object-cover"
                  >
                  <template v-else>{{ s.title.slice(0, 1) }}</template>
                </span>
              </button>

              <div class="flex-1 min-w-0 flex flex-col gap-1">
                <div class="flex items-start gap-2">
                  <div class="flex-1 min-w-0">
                    <p class="font-semibold text-highlighted leading-snug break-words">
                      {{ s.title }}
                    </p>
                    <p class="text-xs text-muted">
                      {{ slidesLabel(s) }} · {{ datesOf(s) }}
                    </p>
                  </div>
                  <UBadge
                    :label="statusOf(s).label"
                    :color="statusOf(s).color"
                    variant="subtle"
                    size="sm"
                    class="shrink-0"
                    data-testid="story-status"
                  />
                </div>
                <p class="text-xs text-muted">
                  {{ whoOf(s) }}
                </p>
                <div class="flex flex-wrap items-center gap-x-4 gap-y-2 pt-1">
                  <dl class="flex gap-4 text-sm tabular-nums">
                    <div>
                      <dt class="text-[11px] text-dimmed uppercase tracking-wide">
                        Opened
                      </dt>
                      <dd
                        class="font-semibold text-highlighted"
                        data-testid="story-viewers"
                      >
                        {{ nf(s.viewers) }}
                      </dd>
                    </div>
                    <div>
                      <dt class="text-[11px] text-dimmed uppercase tracking-wide">
                        Saw it all
                      </dt>
                      <dd
                        class="font-semibold text-highlighted"
                        data-testid="story-completed"
                      >
                        {{ nf(s.completed) }}
                      </dd>
                    </div>
                    <div>
                      <dt class="text-[11px] text-dimmed uppercase tracking-wide">
                        Link taps
                      </dt>
                      <dd
                        class="font-semibold text-highlighted"
                        data-testid="story-taps"
                      >
                        {{ nf(s.taps) }}
                      </dd>
                    </div>
                  </dl>
                  <div class="flex items-center gap-1 ms-auto">
                    <USwitch
                      :model-value="s.active"
                      :loading="busy === s.id"
                      :aria-label="s.active ? 'Pause' : 'Turn on'"
                      class="me-2"
                      @update:model-value="v => setActive(s, !!v)"
                    />
                    <UButton
                      icon="i-lucide-play"
                      size="sm"
                      color="neutral"
                      variant="ghost"
                      aria-label="Watch"
                      :data-testid="`story-watch-${s.id}`"
                      @click="watchFrom(s)"
                    />
                    <UButton
                      icon="i-lucide-pencil"
                      size="sm"
                      color="neutral"
                      variant="ghost"
                      aria-label="Edit"
                      :data-testid="`story-edit-${s.id}`"
                      @click="openEdit(s)"
                    />
                    <UButton
                      icon="i-lucide-trash-2"
                      size="sm"
                      color="error"
                      variant="ghost"
                      aria-label="Delete"
                      @click="remove(s)"
                    />
                  </div>
                </div>
              </div>
            </div>
          </UCard>
        </li>
      </ol>
    </div>

    <input
      ref="fileInput"
      type="file"
      multiple
      accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm,video/quicktime"
      class="sr-only"
      tabindex="-1"
      aria-hidden="true"
      data-testid="story-files"
      @change="onFiles"
    >
    <input
      ref="coverInput"
      type="file"
      accept="image/png,image/jpeg,image/webp,image/gif"
      class="sr-only"
      tabindex="-1"
      aria-hidden="true"
      @change="onCover"
    >

    <UModal
      :open="!!draft"
      :title="draft?.id ? 'Edit story' : 'New story'"
      :ui="{ content: 'sm:max-w-3xl' }"
      @update:open="v => !v && (draft = null)"
    >
      <template #body>
        <form
          v-if="draft"
          id="story-form"
          class="grid gap-6"
          data-testid="story-form"
          @submit.prevent="save"
        >
          <div class="grid gap-5 sm:grid-cols-[auto_minmax(0,1fr)] items-start">
            <div class="flex flex-col items-center gap-1.5">
              <span class="admin-ring grid size-20 place-items-center rounded-full p-[2.5px]">
                <span class="relative grid size-full place-items-center overflow-hidden rounded-full border-[3px] border-[var(--ui-bg)] bg-primary/10 text-primary text-xl font-semibold">
                  <img
                    v-if="draftCover"
                    :src="draftCover"
                    alt=""
                    class="absolute inset-0 size-full object-cover"
                  >
                  <template v-else>{{ draft.title.slice(0, 1) || '?' }}</template>
                </span>
              </span>
              <span class="text-xs text-highlighted font-medium max-w-20 truncate">{{ draft.title || 'Name' }}</span>
            </div>
            <div class="grid gap-4">
              <UFormField
                label="Name under the ring"
                required
                :hint="`${draft.title.length}/${STORY_TITLE_MAX}`"
              >
                <UInput
                  v-model="draft.title"
                  :maxlength="STORY_TITLE_MAX"
                  placeholder="New tests"
                  class="w-full"
                  data-testid="story-title"
                />
              </UFormField>
              <UFormField
                label="Ring picture"
                help="Optional: the first photo is used when empty."
                :error="badCover ? 'Give a link to a picture' : undefined"
              >
                <div class="flex gap-2">
                  <UInput
                    v-model="draft.cover"
                    inputmode="url"
                    placeholder="https://…"
                    class="flex-1 min-w-0"
                    data-testid="story-cover"
                  />
                  <UButton
                    :label="coverUploading != null ? `${coverUploading}%` : 'Upload'"
                    icon="i-lucide-upload"
                    color="neutral"
                    variant="outline"
                    :loading="coverUploading != null"
                    @click="coverInput?.click()"
                  />
                </div>
              </UFormField>
            </div>
          </div>

          <fieldset class="grid gap-3">
            <legend class="flex w-full items-center gap-2 text-sm font-medium text-highlighted mb-2">
              Slides
              <span class="text-dimmed font-normal tabular-nums">{{ draft.slides.length }}/{{ STORY_MAX_SLIDES }}</span>
              <UButton
                v-if="draft.slides.length"
                label="Watch"
                icon="i-lucide-play"
                size="xs"
                color="neutral"
                variant="soft"
                class="ms-auto"
                data-testid="story-preview"
                @click="previewDraft"
              />
            </legend>

            <ol
              v-if="draft.slides.length"
              class="grid gap-3"
            >
              <li
                v-for="(sl, i) in draft.slides"
                :key="sl.id"
                class="grid grid-cols-[4.5rem_minmax(0,1fr)] sm:grid-cols-[5.5rem_minmax(0,1fr)] gap-3 rounded-xl ring ring-default p-3"
                :data-testid="`story-slide-${i}`"
              >
                <div class="relative aspect-[9/16] overflow-hidden rounded-lg bg-neutral-900">
                  <img
                    v-if="sl.kind === 'IMAGE'"
                    :src="sl.url"
                    alt=""
                    loading="lazy"
                    class="size-full object-cover"
                  >
                  <video
                    v-else
                    :src="`${sl.url}#t=0.1`"
                    muted
                    playsinline
                    preload="metadata"
                    class="size-full object-cover"
                  />
                  <span class="absolute top-1 start-1 rounded bg-black/60 px-1 text-[10px] font-semibold text-white tabular-nums">{{ i + 1 }}</span>
                  <UIcon
                    v-if="sl.kind === 'VIDEO'"
                    name="i-lucide-video"
                    class="absolute bottom-1 end-1 size-4 text-white drop-shadow"
                  />
                </div>
                <div class="grid gap-2.5 min-w-0">
                  <div class="flex items-center gap-2">
                    <span class="text-xs text-muted truncate flex-1 min-w-0">{{ sl.kind === 'VIDEO' ? 'Video · plays to its end (1 min at most)' : 'Photo' }}</span>
                    <UInputNumber
                      v-if="sl.kind === 'IMAGE'"
                      v-model="sl.seconds"
                      :min="3"
                      :max="15"
                      size="xs"
                      class="w-24"
                      :format-options="{ style: 'unit', unit: 'second', unitDisplay: 'narrow' }"
                      aria-label="Seconds on screen"
                    />
                    <div class="flex">
                      <UButton
                        icon="i-lucide-arrow-up"
                        size="xs"
                        color="neutral"
                        variant="ghost"
                        aria-label="Move up"
                        :disabled="i === 0"
                        @click="moveSlide(i, -1)"
                      />
                      <UButton
                        icon="i-lucide-arrow-down"
                        size="xs"
                        color="neutral"
                        variant="ghost"
                        aria-label="Move down"
                        :disabled="i === draft.slides.length - 1"
                        @click="moveSlide(i, 1)"
                      />
                      <UButton
                        icon="i-lucide-x"
                        size="xs"
                        color="error"
                        variant="ghost"
                        aria-label="Remove the slide"
                        @click="draft.slides.splice(i, 1)"
                      />
                    </div>
                  </div>
                  <UTextarea
                    :model-value="sl.caption ?? ''"
                    :maxlength="STORY_CAPTION_MAX"
                    :rows="1"
                    autoresize
                    placeholder="Caption (optional)"
                    class="w-full"
                    :data-testid="`story-caption-${i}`"
                    @update:model-value="v => (sl.caption = String(v))"
                  />
                  <div class="grid gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
                    <UFormField
                      :error="badLinks[i] ? 'https://… or a page like /tests' : undefined"
                      size="sm"
                    >
                      <UInput
                        :model-value="sl.linkUrl ?? ''"
                        inputmode="url"
                        placeholder="Link (optional): https://… or /tests"
                        class="w-full"
                        icon="i-lucide-link"
                        :data-testid="`story-link-${i}`"
                        @update:model-value="v => (sl.linkUrl = String(v))"
                      />
                    </UFormField>
                    <UFormField
                      v-if="sl.linkUrl?.trim()"
                      size="sm"
                    >
                      <UInput
                        :model-value="sl.linkLabel ?? ''"
                        :maxlength="STORY_LINK_LABEL_MAX"
                        placeholder="Button: “See more”"
                        class="w-full"
                        @update:model-value="v => (sl.linkLabel = String(v))"
                      />
                    </UFormField>
                  </div>
                </div>
              </li>
            </ol>

            <div
              class="rounded-xl border border-dashed border-accented p-4 flex flex-col sm:flex-row gap-3 sm:items-center"
              :class="{ 'opacity-60 pointer-events-none': draft.slides.length >= STORY_MAX_SLIDES }"
            >
              <UButton
                :label="uploading ? `Uploading ${uploading.done + 1} of ${uploading.of} · ${uploading.pct}%` : 'Add photos or videos'"
                icon="i-lucide-image-plus"
                :loading="!!uploading"
                class="shrink-0"
                data-testid="story-add"
                @click="fileInput?.click()"
              />
              <div class="flex gap-2 flex-1 min-w-0">
                <UInput
                  v-model="pasted"
                  inputmode="url"
                  placeholder="or paste a link to one"
                  class="flex-1 min-w-0"
                  data-testid="story-paste"
                  @keydown.enter.prevent="addPasted"
                />
                <UButton
                  label="Add"
                  color="neutral"
                  variant="outline"
                  :disabled="!pasted.trim()"
                  data-testid="story-paste-add"
                  @click="addPasted"
                />
              </div>
            </div>
            <p class="text-xs text-dimmed">
              Tall pictures (9:16) fill the screen; others sit on a blurred copy of themselves. Photos up to 10 MB, videos up to 50 MB.
            </p>
          </fieldset>

          <fieldset class="grid gap-3">
            <legend class="text-sm font-medium text-highlighted mb-1">
              Who sees it <span class="font-normal text-dimmed">(nothing ticked in a row means everyone)</span>
            </legend>
            <div class="flex flex-wrap gap-x-4 gap-y-1.5">
              <UCheckbox
                v-for="a in STORY_AUDIENCES"
                :key="a.key"
                :model-value="draft.audiences.includes(a.key)"
                :label="a.label"
                :data-testid="`story-aud-${a.key}`"
                @update:model-value="v => toggleIn('audiences', a.key, !!v)"
              />
            </div>
            <div class="flex flex-wrap gap-x-4 gap-y-1.5">
              <UCheckbox
                v-for="e in ['MULTILEVEL', 'IELTS']"
                :key="e"
                :model-value="draft.exams.includes(e)"
                :label="e === 'IELTS' ? 'IELTS' : 'Multilevel (CEFR)'"
                :data-testid="`story-exam-${e}`"
                @update:model-value="v => toggleIn('exams', e, !!v)"
              />
              <UCheckbox
                v-for="l in [{ key: 'uz', label: 'O‘zbekcha' }, { key: 'ru', label: 'Русский' }, { key: 'en', label: 'English' }]"
                :key="l.key"
                :model-value="draft.locales.includes(l.key)"
                :label="l.label"
                @update:model-value="v => toggleIn('locales', l.key, !!v)"
              />
            </div>
          </fieldset>

          <div class="grid gap-5 sm:grid-cols-2">
            <UFormField label="Starts">
              <UInput
                v-model="draft.startsAt"
                type="datetime-local"
                class="w-full"
              />
            </UFormField>
            <UFormField
              label="Ends"
              :error="badDates ? 'The end must come after the start' : undefined"
              help="Stories often run a day or a week."
            >
              <UInput
                v-model="draft.endsAt"
                type="datetime-local"
                class="w-full"
              />
            </UFormField>
          </div>

          <USwitch
            v-model="draft.active"
            label="On"
            description="Turned off, it shows to no one but keeps its numbers."
          />
        </form>
      </template>
      <template #footer>
        <div class="flex w-full items-center justify-end gap-2">
          <UButton
            label="Cancel"
            color="neutral"
            variant="ghost"
            @click="draft = null"
          />
          <UButton
            type="submit"
            form="story-form"
            :label="draft?.id ? 'Save' : 'Publish'"
            :loading="saving"
            :disabled="!canSave"
            data-testid="story-save"
          />
        </div>
      </template>
    </UModal>

    <StoryViewer
      v-if="preview"
      :stories="preview"
      :start="previewStart"
      preview
      @close="preview = null"
    />
  </AppPage>
</template>

<style scoped>
.admin-ring {
  background: conic-gradient(from 210deg, #f59e0b, #f43f5e, var(--ui-primary), #f59e0b);
}
.admin-ring.is-off {
  background: var(--ui-border-accented);
}
</style>
