<script setup lang="ts">
import { uploadFile } from '~/services/http'

/**
 * Where a teacher finds a picture (server/utils/media.ts): Unsplash photos, their own upload, or one the
 * AI draws. Picking one closes the picker and hands back its address. Unsplash shows each
 * photographer's credit and is told when a photo is used, as its guidelines ask.
 */
const open = defineModel<boolean>('open', { default: false })
const props = defineProps<{
  /** What the picture is for, in the header ("Cover image", "Picture for this answer"). */
  title?: string
  /** A first search, e.g. the word on the card. */
  suggest?: string | null
  /** Wide pictures (backgrounds, covers) or square ones (cards, answers): the AI draws to fit. */
  shape?: 'wide' | 'square'
}>()
const emit = defineEmits<{ pick: [url: string] }>()
const { t } = useI18n()
const toast = useToast()

interface StockPhoto { id: string, thumb: string, url: string, alt: string, color: string | null, width: number, height: number, credit: { name: string, url: string }, downloadLocation: string }
type Source = 'photos' | 'upload' | 'ai'

const { data: sources } = useLazyFetch<{ unsplash: boolean, ai: boolean }>('/api/media/sources', { default: () => ({ unsplash: false, ai: false }), immediate: true, server: false })
const source = ref<Source>('photos')
watch(sources, (s) => {
  if (!s.unsplash && source.value === 'photos') source.value = 'upload'
}, { immediate: true })
const navItems = computed(() => [
  ...(sources.value.unsplash ? [{ value: 'photos' as const, label: t('authoring.media.photos'), icon: 'i-lucide-image' }] : []),
  { value: 'upload' as const, label: t('authoring.media.upload'), icon: 'i-lucide-upload' },
  ...(sources.value.ai ? [{ value: 'ai' as const, label: t('authoring.media.ai'), icon: 'i-lucide-wand-sparkles' }] : [])
])

// ---- Unsplash ----
const query = ref('')
const searched = ref('')
const page = ref(1)
const photos = ref<StockPhoto[]>([])
const totalPages = ref(0)
const loading = ref(false)
const failed = ref<string | null>(null)
async function search(reset = true) {
  if (!sources.value.unsplash) return
  if (reset) {
    page.value = 1
    photos.value = []
  }
  loading.value = true
  failed.value = null
  try {
    const r = await $fetch<{ results: StockPhoto[], totalPages: number }>('/api/media/unsplash', { query: { q: query.value.trim(), page: page.value } })
    searched.value = query.value.trim()
    photos.value = reset ? r.results : [...photos.value, ...r.results.filter(p => !photos.value.some(x => x.id === p.id))]
    totalPages.value = r.totalPages
  } catch (e) {
    failed.value = errorMessage(e)
  } finally {
    loading.value = false
  }
}
function more() {
  page.value++
  search(false)
}
watch([open, () => sources.value.unsplash], ([o, on]) => {
  if (!o) return
  if (props.suggest && !query.value) query.value = props.suggest
  if (on && !photos.value.length) search()
}, { immediate: true })

function pickPhoto(p: StockPhoto) {
  void $fetch('/api/media/unsplash/use', { method: 'POST', body: { downloadLocation: p.downloadLocation } }).catch(() => {})
  done(p.url)
}

// ---- upload ----
const fileInput = ref<HTMLInputElement>()
const uploading = ref(false)
const dragging = ref(false)
async function upload(file?: File | null) {
  if (!file) return
  if (!file.type.startsWith('image/') || file.type === 'image/svg+xml') {
    toast.add({ title: t('authoring.media.notAPicture'), color: 'warning' })
    return
  }
  uploading.value = true
  try {
    const up = await uploadFile(file, { purpose: 'course-image' })
    done(up.url)
  } catch (e) {
    toast.add({ title: t('courses.notUploaded'), description: errorMessage(e), color: 'error' })
  } finally {
    uploading.value = false
  }
}
function onDrop(e: DragEvent) {
  dragging.value = false
  upload(e.dataTransfer?.files?.[0])
}

// ---- the AI ----
const prompt = ref('')
const drawing = ref(false)
const drawnUrl = ref<string | null>(null)
watch(open, (o) => {
  if (o && !prompt.value && props.suggest) prompt.value = props.suggest
})
async function draw() {
  if (prompt.value.trim().length < 3) return
  drawing.value = true
  drawnUrl.value = null
  try {
    drawnUrl.value = (await $fetch<{ url: string }>('/api/media/draw', { method: 'POST', body: { prompt: prompt.value, shape: props.shape ?? 'wide' } })).url
  } catch (e) {
    toast.add({ title: t('authoring.media.drawFailed'), description: errorMessage(e), color: 'error' })
  } finally {
    drawing.value = false
  }
}

function done(url: string) {
  emit('pick', url)
  open.value = false
}
</script>

<template>
  <UModal
    v-model:open="open"
    :title="title ?? t('authoring.media.title')"
    :ui="{ content: 'sm:max-w-5xl', body: 'p-0 sm:p-0' }"
  >
    <template #body>
      <div class="grid sm:grid-cols-[13rem_1fr] min-h-[30rem] max-h-[75dvh]">
        <nav
          class="flex sm:flex-col gap-1 p-2 sm:p-3 border-b sm:border-b-0 sm:border-e border-default bg-elevated/40"
          :aria-label="t('authoring.media.sources')"
        >
          <button
            v-for="n in navItems"
            :key="n.value"
            type="button"
            class="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-bold text-start transition-colors focus-visible:outline-2 focus-visible:outline-primary cursor-pointer"
            :class="source === n.value ? 'bg-primary/10 text-primary' : 'text-toned hover:bg-elevated hover:text-highlighted'"
            :aria-current="source === n.value ? 'true' : undefined"
            @click="source = n.value"
          >
            <UIcon
              :name="n.icon"
              class="size-4 shrink-0"
            />
            {{ n.label }}
          </button>
        </nav>

        <!-- Unsplash -->
        <section
          v-if="source === 'photos'"
          class="flex flex-col min-h-0"
        >
          <form
            class="p-3 sm:p-4 flex items-center gap-2 border-b border-default"
            role="search"
            @submit.prevent="search()"
          >
            <UInput
              v-model="query"
              icon="i-lucide-search"
              :placeholder="t('authoring.media.searchPlaceholder')"
              class="flex-1"
              autofocus
              data-testid="media-search"
            />
            <UButton
              type="submit"
              :label="t('authoring.media.search')"
              :loading="loading && page === 1"
            />
          </form>
          <div class="flex items-center justify-between px-4 pt-3 text-xs text-muted">
            <span class="font-bold text-toned">{{ searched ? t('authoring.media.resultsFor', { q: searched }) : t('authoring.media.popular') }}</span>
            <span>{{ t('authoring.media.byUnsplash') }}</span>
          </div>
          <div class="flex-1 overflow-y-auto p-3 sm:p-4">
            <UAlert
              v-if="failed"
              color="error"
              variant="soft"
              icon="i-lucide-cloud-off"
              :title="failed"
              :actions="[{ label: t('authoring.media.retry'), onClick: () => search() }]"
            />
            <div
              v-else-if="loading && !photos.length"
              class="grid grid-cols-2 md:grid-cols-3 gap-2.5"
            >
              <USkeleton
                v-for="i in 9"
                :key="i"
                class="aspect-[4/3] rounded-lg"
              />
            </div>
            <UEmpty
              v-else-if="!photos.length"
              icon="i-lucide-image-off"
              :title="t('authoring.media.noPhotos')"
              variant="naked"
            />
            <template v-else>
              <ul class="grid grid-cols-2 md:grid-cols-3 gap-2.5">
                <li
                  v-for="p in photos"
                  :key="p.id"
                  class="group relative"
                >
                  <button
                    type="button"
                    class="block w-full aspect-[4/3] overflow-hidden rounded-lg bg-elevated cursor-pointer focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-primary"
                    :style="{ backgroundColor: p.color ?? undefined }"
                    :aria-label="p.alt || t('authoring.media.photoBy', { name: p.credit.name })"
                    data-testid="media-photo"
                    @click="pickPhoto(p)"
                  >
                    <img
                      :src="p.thumb"
                      :alt="p.alt"
                      loading="lazy"
                      class="size-full object-cover transition-transform duration-200 ease-out group-hover:scale-[1.03]"
                    >
                  </button>
                  <a
                    :href="p.credit.url"
                    target="_blank"
                    rel="noopener"
                    class="absolute bottom-1.5 start-1.5 max-w-[85%] truncate rounded-md bg-slate-950/70 px-1.5 py-0.5 text-[11px] font-semibold text-white opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
                  >{{ p.credit.name }}</a>
                </li>
              </ul>
              <div
                v-if="page < totalPages"
                class="flex justify-center pt-4"
              >
                <UButton
                  :label="t('authoring.media.more')"
                  color="neutral"
                  variant="outline"
                  :loading="loading"
                  @click="more"
                />
              </div>
            </template>
          </div>
        </section>

        <!-- Upload -->
        <section
          v-else-if="source === 'upload'"
          class="p-4 sm:p-6 flex"
        >
          <label
            class="flex-1 flex flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed p-8 text-center cursor-pointer transition-colors focus-within:outline-2 focus-within:outline-primary"
            :class="dragging ? 'border-primary bg-primary/5' : 'border-accented hover:border-primary hover:bg-elevated/50'"
            @dragover.prevent="dragging = true"
            @dragleave="dragging = false"
            @drop.prevent="onDrop"
          >
            <span class="grid place-items-center size-14 rounded-full bg-primary/10 text-primary">
              <UIcon
                :name="uploading ? 'i-lucide-loader-circle' : 'i-lucide-image-up'"
                class="size-7"
                :class="uploading && 'animate-spin'"
              />
            </span>
            <span class="font-extrabold text-highlighted">{{ uploading ? t('authoring.media.uploading') : t('authoring.media.dropHere') }}</span>
            <span class="text-sm text-muted">{{ t('authoring.media.uploadHint') }}</span>
            <input
              ref="fileInput"
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
              class="sr-only"
              :disabled="uploading"
              data-testid="media-upload"
              @change="upload(($event.target as HTMLInputElement).files?.[0]); ($event.target as HTMLInputElement).value = ''"
            >
          </label>
        </section>

        <!-- The AI -->
        <section
          v-else
          class="p-4 sm:p-6 flex flex-col gap-4"
        >
          <form
            class="flex flex-col gap-2"
            @submit.prevent="draw"
          >
            <UFormField
              :label="t('authoring.media.describe')"
              :hint="t('authoring.media.perDay')"
            >
              <UTextarea
                v-model="prompt"
                :rows="2"
                autoresize
                :maxlength="600"
                :placeholder="t('authoring.media.describePlaceholder')"
                class="w-full"
              />
            </UFormField>
            <div>
              <UButton
                type="submit"
                icon="i-lucide-wand-sparkles"
                :label="drawnUrl ? t('authoring.media.drawAgain') : t('authoring.media.draw')"
                :loading="drawing"
                :disabled="prompt.trim().length < 3"
              />
            </div>
          </form>
          <div
            class="flex-1 grid place-items-center rounded-xl bg-elevated/60 overflow-hidden min-h-56"
            :class="shape === 'square' ? 'aspect-square max-w-sm' : 'aspect-[3/2]'"
          >
            <USkeleton
              v-if="drawing"
              class="size-full"
            />
            <img
              v-else-if="drawnUrl"
              :src="drawnUrl"
              :alt="prompt"
              class="size-full object-cover"
            >
            <p
              v-else
              class="text-sm text-muted px-6 text-center"
            >
              {{ t('authoring.media.drawHint') }}
            </p>
          </div>
          <div
            v-if="drawnUrl && !drawing"
            class="flex justify-end"
          >
            <UButton
              icon="i-lucide-check"
              :label="t('authoring.media.useThis')"
              @click="done(drawnUrl)"
            />
          </div>
        </section>
      </div>
    </template>
  </UModal>
</template>
