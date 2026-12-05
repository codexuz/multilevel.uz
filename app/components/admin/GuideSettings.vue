<script setup lang="ts">
import { uploadFile } from '~/services/http'

/**
 * Platform settings: the video guide of each main page of the student app. Paste a YouTube, Vimeo or
 * video-file link, or upload a video (saved at once); the page then shows a glowing "Watch guide"
 * button that opens it.
 */
const { t } = useI18n()
const toast = useToast()
const { data: guides, refresh } = await useFetch<VideoGuide[]>('/api/guides', { key: 'admin-video-guides', default: () => [] })

const PAGES: { page: GuidePage, label: string, icon: string, path: string }[] = [
  { page: 'tests', label: 'nav.tests', icon: 'i-lucide-clipboard-list', path: '/tests' },
  { page: 'results', label: 'nav.results', icon: 'i-lucide-chart-column', path: '/results' },
  { page: 'words', label: 'nav.words', icon: 'i-lucide-book-open-text', path: '/words' },
  { page: 'discover', label: 'discover.nav', icon: 'i-lucide-sparkles', path: '/discover' }
]

interface Draft { url: string, title: string }
const drafts = reactive<Record<GuidePage, Draft>>({ tests: { url: '', title: '' }, results: { url: '', title: '' }, words: { url: '', title: '' }, discover: { url: '', title: '' } })
const saved = (p: GuidePage) => guides.value?.find(g => g.page === p) ?? null
watch(guides, (list) => {
  for (const { page } of PAGES) {
    const g = list?.find(x => x.page === page)
    drafts[page] = { url: g?.url ?? '', title: g?.title ?? '' }
  }
}, { immediate: true })

const dirty = (p: GuidePage) => drafts[p].url.trim() !== (saved(p)?.url ?? '') || drafts[p].title.trim() !== (saved(p)?.title ?? '')
const validUrl = (p: GuidePage) => !!cleanGuideUrl(drafts[p].url)
/** What the link is, for the line under it. */
function kindOf(url: string) {
  if (youtubeId(url)) return 'YouTube'
  if (videoEmbed(url)) return 'Vimeo'
  if (isVideoFile(url)) return t('guide.admin.kindFile')
  return null
}

const busy = ref<GuidePage | null>(null)
const progress = ref<number | null>(null)
const preview = ref<GuidePage | null>(null)

async function save(p: GuidePage) {
  busy.value = p
  try {
    await $fetch(`/api/admin/guides/${p}`, { method: 'PUT', body: { url: drafts[p].url, title: drafts[p].title } })
    await refresh()
    toast.add({ title: t('guide.admin.saved'), color: 'success' })
  } catch (e) {
    toast.add({ title: t('common.notSaved'), description: errorMessage(e), color: 'error' })
  } finally {
    busy.value = null
  }
}
async function remove(p: GuidePage) {
  busy.value = p
  try {
    await $fetch(`/api/admin/guides/${p}`, { method: 'DELETE' })
    if (preview.value === p) preview.value = null
    await refresh()
    toast.add({ title: t('guide.admin.removed'), color: 'success' })
  } catch (e) {
    toast.add({ title: t('common.notSaved'), description: errorMessage(e), color: 'error' })
  } finally {
    busy.value = null
  }
}

const fileInput = ref<HTMLInputElement | null>(null)
const uploadFor = ref<GuidePage | null>(null)
function pickFile(p: GuidePage) {
  uploadFor.value = p
  fileInput.value?.click()
}
async function onFile(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  const p = uploadFor.value
  if (!file || !p) return
  if (file.size > 100 * 1024 * 1024) {
    toast.add({ title: t('guide.admin.tooBig'), color: 'error' })
    return
  }
  busy.value = p
  progress.value = 0
  try {
    const up = await uploadFile(file, { purpose: 'guide-video', onProgress: n => (progress.value = n) })
    drafts[p].url = up.url
    progress.value = null
    busy.value = null
    await save(p)
  } catch (err) {
    toast.add({ title: t('guide.admin.uploadFailed'), description: errorMessage(err), color: 'error' })
  } finally {
    busy.value = null
    progress.value = null
  }
}
</script>

<template>
  <UCard
    :ui="{ body: 'p-5 flex flex-col gap-4' }"
    data-testid="guide-settings"
  >
    <div>
      <h3 class="font-semibold text-highlighted flex items-center gap-2">
        <UIcon
          name="i-lucide-circle-play"
          class="size-5 text-primary"
        />
        {{ t('guide.admin.title') }}
      </h3>
      <p class="text-xs text-muted mt-1">
        {{ t('guide.admin.text') }}
      </p>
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

    <div class="grid lg:grid-cols-2 gap-3">
      <div
        v-for="p in PAGES"
        :key="p.page"
        class="rounded-xl ring ring-default p-3.5 flex flex-col gap-2.5"
        :data-testid="`guide-row-${p.page}`"
      >
        <div class="flex items-center gap-2">
          <UIcon
            :name="p.icon"
            class="size-4 text-primary"
          />
          <NuxtLink
            :to="p.path"
            class="text-sm font-semibold text-highlighted hover:underline"
          >{{ t(p.label) }}</NuxtLink>
          <UBadge
            :label="saved(p.page) ? t('guide.admin.on') : t('guide.admin.off')"
            :color="saved(p.page) ? 'success' : 'neutral'"
            variant="subtle"
            size="sm"
            class="ms-auto"
          />
        </div>

        <UFormField
          :label="t('guide.admin.link')"
          :error="drafts[p.page].url.trim() && !validUrl(p.page) ? t('guide.admin.badLink') : undefined"
          :hint="drafts[p.page].url.trim() && validUrl(p.page) ? kindOf(drafts[p.page].url) ?? undefined : undefined"
          size="sm"
        >
          <div class="flex gap-2">
            <UInput
              v-model="drafts[p.page].url"
              type="url"
              inputmode="url"
              placeholder="https://youtu.be/…"
              class="flex-1 min-w-0"
              :disabled="busy === p.page"
              :data-testid="`guide-url-${p.page}`"
            />
            <UButton
              icon="i-lucide-upload"
              :label="progress !== null && uploadFor === p.page ? `${progress}%` : t('guide.admin.upload')"
              color="neutral"
              variant="outline"
              :loading="busy === p.page && progress !== null"
              :disabled="busy !== null"
              @click="pickFile(p.page)"
            />
          </div>
        </UFormField>

        <UFormField
          :label="t('guide.admin.heading')"
          size="sm"
        >
          <UInput
            v-model="drafts[p.page].title"
            :placeholder="t('guide.titleFor', { page: t(p.label) })"
            maxlength="120"
            class="w-full"
            :disabled="busy === p.page"
          />
        </UFormField>

        <div class="flex items-center gap-2">
          <UButton
            :label="t('common.save')"
            size="sm"
            :loading="busy === p.page && progress === null"
            :disabled="!dirty(p.page) || !validUrl(p.page) || busy !== null"
            :data-testid="`guide-save-${p.page}`"
            @click="save(p.page)"
          />
          <UButton
            v-if="saved(p.page)"
            :label="preview === p.page ? t('guide.admin.hide') : t('guide.admin.preview')"
            :icon="preview === p.page ? 'i-lucide-eye-off' : 'i-lucide-eye'"
            size="sm"
            color="neutral"
            variant="ghost"
            @click="preview = preview === p.page ? null : p.page"
          />
          <UButton
            v-if="saved(p.page)"
            :label="t('guide.admin.remove')"
            icon="i-lucide-trash-2"
            size="sm"
            color="error"
            variant="ghost"
            class="ms-auto"
            :disabled="busy !== null"
            @click="remove(p.page)"
          />
        </div>

        <MediaVideoPlayer
          v-if="preview === p.page && saved(p.page)"
          :key="saved(p.page)!.url"
          :src="saved(p.page)!.url"
          :title="saved(p.page)!.title"
        />
      </div>
    </div>
  </UCard>
</template>
