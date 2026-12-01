<script setup lang="ts">
import { downloadBlob } from '~/services/http'

/**
 * Student-side attachment renderer:
 * - Image attachments render directly inline as viewable images with a click-to-zoom lightbox
 *   (and a Blob download button in the corner/lightbox).
 * - Non-image files render as Blob download buttons (never opening raw storage URLs).
 */
export interface AttachmentItem {
  name: string
  url: string
  size?: number | null
  type?: string | null
}

const props = withDefaults(defineProps<{
  files: AttachmentItem[]
  /** Returns the authenticated API endpoint URL that streams `files[index]` as a Blob. */
  downloadUrl: (index: number) => string
  /** Compact mode for submission history cards. */
  compact?: boolean
}>(), { compact: false })

const { t } = useI18n()
const toast = useToast()

const AUDIO_EXT_RE = /\.(?:mp3|m4a|wav|ogg|webm|aac|flac)$/i
const isImg = (f: AttachmentItem) => !!f.type?.startsWith('image/') || isImageFile(f)
const isAud = (f: AttachmentItem) => !isImg(f) && (!!f.type?.startsWith('audio/') || AUDIO_EXT_RE.test(f.name) || AUDIO_EXT_RE.test((f.url ?? '').split(/[?#]/)[0] ?? ''))

const indexed = computed(() => props.files.map((file, index) => ({ file, index })))
const images = computed(() => indexed.value.filter(i => isImg(i.file)))
const audios = computed(() => indexed.value.filter(i => isAud(i.file)))
const documents = computed(() => indexed.value.filter(i => !isImg(i.file) && !isAud(i.file)))

const downloadingIdx = ref<number | null>(null)
const lightbox = ref<{ file: AttachmentItem, index: number } | null>(null)
const lightboxOpen = computed({
  get: () => !!lightbox.value,
  set: (v: boolean) => { if (!v) lightbox.value = null }
})

const sizeText = (n?: number | null) => (n == null ? '' : n > 1_048_576 ? `${(n / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`)

async function onDownload(index: number, name: string) {
  if (downloadingIdx.value === index) return
  downloadingIdx.value = index
  try {
    await downloadBlob(props.downloadUrl(index), name)
  } catch (e) {
    toast.add({ title: t('res.notLoaded'), description: errorMessage(e), color: 'error' })
  } finally {
    downloadingIdx.value = null
  }
}
</script>

<template>
  <div class="flex flex-col gap-3">
    <!-- Inline Image Views -->
    <div
      v-if="images.length"
      class="grid gap-3"
      :class="compact
        ? (images.length === 1 ? 'grid-cols-1 max-w-sm' : 'grid-cols-2 sm:grid-cols-3')
        : (images.length === 1 ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2')"
      data-testid="attachment-image-gallery"
    >
      <figure
        v-for="item in images"
        :key="`${item.file.url}-${item.index}`"
        class="group relative overflow-hidden rounded-xl ring ring-default bg-elevated/40 flex flex-col"
      >
        <button
          type="button"
          class="relative w-full overflow-hidden bg-elevated/60 cursor-zoom-in focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          :aria-label="item.file.name"
          @click="lightbox = item"
        >
          <img
            :src="mediaUrl(item.file.url)"
            :alt="item.file.name"
            loading="lazy"
            class="w-full object-contain transition-transform duration-200 group-hover:scale-[1.01]"
            :class="compact ? 'max-h-48' : 'max-h-96'"
          >
        </button>
        <figcaption class="flex items-center justify-between gap-2 px-3 py-1.5 border-t border-default bg-default text-xs">
          <span class="truncate text-toned font-medium">{{ item.file.name }}</span>
          <div class="flex items-center gap-1 shrink-0">
            <span
              v-if="sizeText(item.file.size)"
              class="text-muted tabular-nums"
            >{{ sizeText(item.file.size) }}</span>
            <UButton
              type="button"
              icon="i-lucide-download"
              size="xs"
              color="neutral"
              variant="ghost"
              :loading="downloadingIdx === item.index"
              :aria-label="t('sit.download')"
              @click="onDownload(item.index, item.file.name)"
            />
          </div>
        </figcaption>
      </figure>
    </div>

    <!-- Inline Audio Players + Blob Download -->
    <div
      v-if="audios.length"
      class="flex flex-col gap-2"
    >
      <div
        v-for="item in audios"
        :key="`${item.file.url}-${item.index}`"
        class="flex items-center gap-2"
      >
        <AudioPlayer
          :src="mediaUrl(item.file.url)"
          :compact="compact"
          class="flex-1 min-w-0"
        />
        <UButton
          type="button"
          icon="i-lucide-download"
          size="xs"
          color="neutral"
          variant="outline"
          :loading="downloadingIdx === item.index"
          :aria-label="t('sit.download')"
          @click="onDownload(item.index, item.file.name)"
        />
      </div>
    </div>

    <!-- Non-Image File Blob Downloads -->
    <div
      v-if="documents.length"
      :class="compact ? 'flex flex-wrap gap-1.5' : 'flex flex-col gap-2'"
    >
      <UButton
        v-for="item in documents"
        :key="`${item.file.url}-${item.index}`"
        type="button"
        :size="compact ? 'xs' : 'md'"
        color="neutral"
        variant="outline"
        :icon="compact ? 'i-lucide-paperclip' : 'i-lucide-file-text'"
        trailing-icon="i-lucide-download"
        :loading="downloadingIdx === item.index"
        :label="sizeText(item.file.size) ? `${item.file.name} (${sizeText(item.file.size)})` : item.file.name"
        :block="!compact"
        :ui="compact ? undefined : { base: 'justify-between' }"
        data-testid="attachment-file-download"
        @click="onDownload(item.index, item.file.name)"
      />
    </div>

    <!-- Fullscreen Image Lightbox -->
    <UModal
      v-model:open="lightboxOpen"
      :title="lightbox?.file.name"
      :ui="{ content: 'max-w-4xl' }"
    >
      <template #body>
        <div
          v-if="lightbox"
          class="flex flex-col items-center gap-3"
        >
          <img
            :src="mediaUrl(lightbox.file.url)"
            :alt="lightbox.file.name"
            class="max-h-[75dvh] w-auto max-w-full rounded-lg object-contain"
          >
        </div>
      </template>
      <template #footer>
        <div class="flex justify-end w-full">
          <UButton
            v-if="lightbox"
            type="button"
            :label="t('sit.download')"
            icon="i-lucide-download"
            color="neutral"
            variant="outline"
            :loading="downloadingIdx === lightbox.index"
            @click="onDownload(lightbox.index, lightbox.file.name)"
          />
        </div>
      </template>
    </UModal>
  </div>
</template>
