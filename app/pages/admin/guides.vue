<script setup lang="ts">
import { uploadFile } from '~/services/http'

/**
 * Video guides: short how-to videos for the student app and the Teacher panel. Each guide is a
 * YouTube, Vimeo or video-file link (or an uploaded video) and the pages it shows on; a page with
 * guides gets a glowing "Watch guide" button until they are watched.
 */
definePageMeta({ middleware: 'admin' })
const { t } = useI18n()
useSeoMeta({ title: () => t('guide.admin.title'), robots: 'noindex' })

const toast = useToast()
const { confirm } = useDialogs()
const { data: guides, refresh } = await useFetch<VideoGuide[]>('/api/admin/guides', { default: () => [] })

const AREAS: { area: GuideArea, label: string, icon: string }[] = [
  { area: 'student', label: 'guide.admin.studentPages', icon: 'i-lucide-graduation-cap' },
  { area: 'teacher', label: 'guide.admin.teacherPages', icon: 'i-lucide-presentation' }
]
const pagesOf = (area: GuideArea) => GUIDE_PAGES.filter(p => p.area === area)

function kindOf(url: string) {
  if (youtubeId(url)) return 'YouTube'
  if (videoEmbed(url)) return 'Vimeo'
  if (isVideoFile(url)) return t('guide.admin.kindFile')
  return t('guide.admin.video')
}
const thumb = (url: string) => {
  const id = youtubeId(url)
  return id ? `https://i.ytimg.com/vi/${id}/mqdefault.jpg` : null
}
/** A guide's pages, grouped by part, for its chips. */
const chipsOf = (g: VideoGuide) => AREAS
  .map(a => ({ ...a, pages: GUIDE_PAGES.filter(p => p.area === a.area && g.pages.includes(p.key)) }))
  .filter(a => a.pages.length)

// The editor
interface Draft { id: string | null, title: string, url: string, pages: string[] }
const draft = ref<Draft | null>(null)
const saving = ref(false)
const progress = ref<number | null>(null)
const showPreview = ref(false)

function openNew() {
  draft.value = { id: null, title: '', url: '', pages: [] }
  showPreview.value = false
}
function openEdit(g: VideoGuide) {
  draft.value = { id: g.id, title: g.title ?? '', url: g.url, pages: [...g.pages] }
  showPreview.value = false
}
const draftUrl = computed(() => draft.value ? cleanGuideUrl(draft.value.url) : null)
const badLink = computed(() => !!draft.value?.url.trim() && !draftUrl.value)

function toggle(key: string, on: boolean) {
  const d = draft.value
  if (!d) return
  d.pages = on ? [...new Set([...d.pages, key])] : d.pages.filter(k => k !== key)
}
function setArea(area: GuideArea, on: boolean) {
  const d = draft.value
  if (!d) return
  const keys = pagesOf(area).map(p => p.key)
  d.pages = on ? [...new Set([...d.pages, ...keys])] : d.pages.filter(k => !keys.includes(k))
}
const countIn = (area: GuideArea) => draft.value ? pagesOf(area).filter(p => draft.value!.pages.includes(p.key)).length : 0

async function save() {
  const d = draft.value
  if (!d || !draftUrl.value) return
  saving.value = true
  try {
    const body = { title: d.title, url: d.url, pages: d.pages }
    if (d.id) await $fetch(`/api/admin/guides/${d.id}`, { method: 'PATCH', body })
    else await $fetch('/api/admin/guides', { method: 'POST', body })
    toast.add({ title: t(d.id ? 'guide.admin.saved' : 'guide.admin.created'), color: 'success' })
    draft.value = null
    await refresh()
  } catch (e) {
    toast.add({ title: t('common.notSaved'), description: errorMessage(e), color: 'error' })
  } finally {
    saving.value = false
  }
}

async function remove(g: VideoGuide) {
  if (!await confirm({ title: t('guide.admin.removeConfirm'), description: g.title ?? undefined, confirmLabel: t('guide.admin.remove'), color: 'error' })) return
  try {
    await $fetch(`/api/admin/guides/${g.id}`, { method: 'DELETE' })
    if (preview.value === g.id) preview.value = null
    toast.add({ title: t('guide.admin.removed'), color: 'success' })
    await refresh()
  } catch (e) {
    toast.add({ title: t('common.notSaved'), description: errorMessage(e), color: 'error' })
  }
}

// Watching a guide in its card
const preview = ref<string | null>(null)

// Uploading a video file into the editor
const fileInput = ref<HTMLInputElement | null>(null)
async function onFile(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file || !draft.value) return
  if (file.size > 100 * 1024 * 1024) {
    toast.add({ title: t('guide.admin.tooBig'), color: 'error' })
    return
  }
  progress.value = 0
  try {
    const up = await uploadFile(file, { purpose: 'guide-video', onProgress: n => (progress.value = n) })
    if (draft.value) draft.value.url = up.url
  } catch (err) {
    toast.add({ title: t('guide.admin.uploadFailed'), description: errorMessage(err), color: 'error' })
  } finally {
    progress.value = null
  }
}
</script>

<template>
  <AppPage
    :title="t('guide.admin.title')"
    icon="i-lucide-circle-play"
  >
    <template #actions>
      <UButton
        :label="t('guide.admin.new')"
        icon="i-lucide-plus"
        data-testid="guide-new"
        @click="openNew"
      />
    </template>

    <div class="flex flex-col gap-4 max-w-4xl w-full">
      <p class="text-sm text-muted max-w-2xl">
        {{ t('guide.admin.text') }}
      </p>

      <UEmpty
        v-if="!guides.length"
        icon="i-lucide-circle-play"
        :title="t('guide.admin.empty')"
        :description="t('guide.admin.emptyText')"
        :actions="[{ label: t('guide.admin.new'), icon: 'i-lucide-plus', onClick: openNew }]"
      />

      <UCard
        v-for="g in guides"
        :key="g.id"
        :ui="{ body: 'p-3 sm:p-4 flex flex-col gap-3' }"
        :data-testid="`guide-card-${g.id}`"
      >
        <div class="flex gap-3 sm:gap-4 items-start">
          <button
            type="button"
            class="relative shrink-0 w-28 sm:w-40 aspect-video rounded-lg overflow-hidden bg-elevated ring ring-default grid place-items-center group"
            :aria-label="t('guide.admin.preview')"
            @click="preview = preview === g.id ? null : g.id"
          >
            <img
              v-if="thumb(g.url)"
              :src="thumb(g.url)!"
              alt=""
              loading="lazy"
              class="absolute inset-0 size-full object-cover"
            >
            <span class="relative size-9 rounded-full bg-black/55 text-white grid place-items-center transition-transform group-hover:scale-110">
              <UIcon
                :name="preview === g.id ? 'i-lucide-x' : 'i-lucide-play'"
                class="size-4"
              />
            </span>
          </button>

          <div class="flex-1 min-w-0 flex flex-col gap-1.5">
            <div class="flex items-start gap-2">
              <p
                class="font-semibold text-highlighted leading-snug flex-1 min-w-0 break-words"
                :class="{ 'text-muted italic font-normal': !g.title }"
              >
                {{ g.title || t('guide.admin.untitled') }}
              </p>
              <div class="flex items-center -my-1 -me-1">
                <UButton
                  icon="i-lucide-pencil"
                  size="sm"
                  color="neutral"
                  variant="ghost"
                  :aria-label="t('guide.admin.edit')"
                  :data-testid="`guide-edit-${g.id}`"
                  @click="openEdit(g)"
                />
                <UButton
                  icon="i-lucide-trash-2"
                  size="sm"
                  color="error"
                  variant="ghost"
                  :aria-label="t('guide.admin.remove')"
                  @click="remove(g)"
                />
              </div>
            </div>
            <p class="text-xs text-muted flex items-center gap-1.5 min-w-0">
              <UBadge
                :label="kindOf(g.url)"
                color="neutral"
                variant="subtle"
                size="sm"
              />
              <span class="truncate">{{ g.url }}</span>
            </p>

            <p
              v-if="!g.pages.length"
              class="text-xs text-warning flex items-center gap-1"
            >
              <UIcon
                name="i-lucide-eye-off"
                class="size-3.5"
              />
              {{ t('guide.admin.nowhere') }}
            </p>
            <div
              v-for="a in chipsOf(g)"
              v-else
              :key="a.area"
              class="flex flex-wrap items-center gap-1"
            >
              <span class="text-[11px] font-medium text-dimmed uppercase tracking-wide me-1">{{ t(a.label) }}</span>
              <UBadge
                v-for="p in a.pages"
                :key="p.key"
                :label="t(p.label)"
                :icon="p.icon"
                color="primary"
                variant="soft"
                size="sm"
              />
            </div>
          </div>
        </div>

        <MediaVideoPlayer
          v-if="preview === g.id"
          :key="g.url"
          :src="g.url"
          class="rounded-lg overflow-hidden"
        />
      </UCard>
    </div>

    <input
      ref="fileInput"
      type="file"
      accept="video/mp4,video/webm,video/quicktime"
      class="sr-only"
      tabindex="-1"
      aria-hidden="true"
      @change="onFile"
    >

    <UModal
      :open="!!draft"
      :title="draft?.id ? t('guide.admin.edit') : t('guide.admin.createTitle')"
      :ui="{ content: 'sm:max-w-2xl' }"
      @update:open="v => !v && (draft = null)"
    >
      <template #body>
        <form
          v-if="draft"
          id="guide-form"
          class="grid gap-5"
          data-testid="guide-form"
          @submit.prevent="save"
        >
          <UFormField
            :label="t('guide.admin.link')"
            :error="badLink ? t('guide.admin.badLink') : undefined"
            required
          >
            <div class="flex gap-2">
              <UInput
                v-model="draft.url"
                type="url"
                inputmode="url"
                placeholder="https://youtu.be/…"
                class="flex-1 min-w-0"
                data-testid="guide-url"
              />
              <UButton
                :label="progress != null ? t('guide.admin.uploading', { n: progress }) : t('guide.admin.upload')"
                icon="i-lucide-upload"
                color="neutral"
                variant="outline"
                :loading="progress != null"
                @click="fileInput?.click()"
              />
            </div>
            <template #hint>
              <span
                v-if="draftUrl"
                class="text-xs"
              >{{ kindOf(draftUrl) }}</span>
            </template>
          </UFormField>

          <div v-if="draftUrl">
            <UButton
              :label="showPreview ? t('guide.admin.hide') : t('guide.admin.preview')"
              :icon="showPreview ? 'i-lucide-eye-off' : 'i-lucide-play'"
              size="sm"
              color="neutral"
              variant="soft"
              @click="showPreview = !showPreview"
            />
            <MediaVideoPlayer
              v-if="showPreview"
              :key="draftUrl"
              :src="draftUrl"
              class="mt-2 rounded-lg overflow-hidden"
            />
          </div>

          <UFormField
            :label="t('guide.admin.heading')"
            :help="t('guide.admin.headingHint')"
          >
            <UInput
              v-model="draft.title"
              :maxlength="GUIDE_TITLE_MAX"
              class="w-full"
              data-testid="guide-title"
            />
          </UFormField>

          <fieldset class="grid gap-4">
            <legend class="text-sm font-medium text-highlighted mb-2">
              {{ t('guide.admin.showOn') }}
            </legend>
            <div
              v-for="a in AREAS"
              :key="a.area"
              class="rounded-xl ring ring-default p-3"
              :data-testid="`guide-area-${a.area}`"
            >
              <div class="flex items-center gap-2 mb-2">
                <UIcon
                  :name="a.icon"
                  class="size-4 text-primary"
                />
                <span class="text-sm font-semibold text-highlighted">{{ t(a.label) }}</span>
                <span class="text-xs text-muted tabular-nums">{{ countIn(a.area) }}/{{ pagesOf(a.area).length }}</span>
                <div class="ms-auto flex gap-1">
                  <UButton
                    :label="t('guide.admin.all')"
                    size="xs"
                    color="neutral"
                    variant="ghost"
                    @click="setArea(a.area, true)"
                  />
                  <UButton
                    :label="t('guide.admin.none')"
                    size="xs"
                    color="neutral"
                    variant="ghost"
                    @click="setArea(a.area, false)"
                  />
                </div>
              </div>
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1">
                <label
                  v-for="p in pagesOf(a.area)"
                  :key="p.key"
                  class="flex items-center gap-2 py-1 text-sm cursor-pointer rounded-md"
                >
                  <UCheckbox
                    :model-value="draft.pages.includes(p.key)"
                    :data-testid="`guide-page-${p.key}`"
                    @update:model-value="v => toggle(p.key, !!v)"
                  />
                  <UIcon
                    :name="p.icon"
                    class="size-4 text-muted shrink-0"
                  />
                  <span class="text-default min-w-0">{{ t(p.label) }}</span>
                  <span class="text-xs text-dimmed font-mono ms-auto truncate">{{ p.path }}</span>
                </label>
              </div>
            </div>
          </fieldset>
        </form>
      </template>
      <template #footer>
        <div class="flex w-full items-center gap-2">
          <span
            v-if="draft && !draft.pages.length"
            class="text-xs text-warning max-sm:hidden"
          >{{ t('guide.admin.nowhere') }}</span>
          <div class="ms-auto flex gap-2">
            <UButton
              :label="t('common.cancel')"
              color="neutral"
              variant="ghost"
              @click="draft = null"
            />
            <UButton
              type="submit"
              form="guide-form"
              :label="t('common.save')"
              icon="i-lucide-check"
              :loading="saving"
              :disabled="!draftUrl || progress != null"
              data-testid="guide-save"
            />
          </div>
        </div>
      </template>
    </UModal>
  </AppPage>
</template>
