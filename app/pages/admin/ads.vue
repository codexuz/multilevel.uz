<script setup lang="ts">
import { uploadFile } from '~/services/http'

/**
 * Ads: sponsor cards (labelled "Ad") and our own promotions, each with its picture, heading, link,
 * dates, the places it shows and who it shows to. One ad per page at most, a cap on how many times
 * a person sees it a day, and views and clicks per ad for the advertiser (with a CSV report).
 */
definePageMeta({ middleware: 'admin' })
useSeoMeta({ title: 'Ads', robots: 'noindex' })

const toast = useToast()
const { confirm } = useDialogs()
const { data: list, refresh, status } = await useFetch<AdminAd[]>('/api/admin/ads', { default: () => [] })

const STATUS = {
  RUNNING: { label: 'Running', color: 'success' },
  SCHEDULED: { label: 'Scheduled', color: 'info' },
  NOWHERE: { label: 'No places', color: 'warning' },
  PAUSED: { label: 'Paused', color: 'neutral' },
  ENDED: { label: 'Ended', color: 'neutral' }
} as const
const statusOf = (a: AdminAd) => STATUS[adStatus(a)]
const RANK = ['RUNNING', 'SCHEDULED', 'NOWHERE', 'PAUSED', 'ENDED']
/** Running ads first, then by priority, newest first. */
const ads = computed(() => [...list.value].sort((x, y) =>
  RANK.indexOf(adStatus(x)) - RANK.indexOf(adStatus(y)) || y.priority - x.priority || y.createdAt.localeCompare(x.createdAt)))

const nf = (n: number) => n.toLocaleString('en-US')
const rate = (clicks: number, views: number) => (views ? `${((clicks / views) * 100).toFixed(1)}%` : '—')
const placeLabel = (k: string) => AD_PLACEMENTS.find(p => p.key === k)?.label ?? k
const day = (d: string | null) => d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : null

/** Who an ad is for, in a few words. */
function whoOf(a: AdminAd) {
  const parts: string[] = []
  parts.push(a.audiences.length ? a.audiences.map(k => AD_AUDIENCES.find(x => x.key === k)?.label ?? k).join(', ') : 'Everyone')
  if (a.exams.length) parts.push(a.exams.map(e => e === 'IELTS' ? 'IELTS' : 'Multilevel').join(' + '))
  if (a.locales.length) parts.push(a.locales.map(l => l.toUpperCase()).join('/'))
  if (a.buyers === 'FREE') parts.push('not bought')
  if (a.buyers === 'PAYING') parts.push('buyers')
  return parts.join(' · ')
}
function datesOf(a: AdminAd) {
  const s = day(a.startsAt)
  const e = day(a.endsAt)
  if (s && e) return `${s} – ${e}`
  if (s) return `From ${s}`
  if (e) return `Until ${e}`
  return 'No end date'
}

const totals = computed(() => {
  const all = list.value
  return {
    running: all.filter(a => adStatus(a) === 'RUNNING').length,
    views: all.reduce((n, a) => n + a.views, 0),
    clicks: all.reduce((n, a) => n + a.clicks, 0)
  }
})

// Turning an ad on and off from its card
const busy = ref<string | null>(null)
async function setActive(a: AdminAd, active: boolean) {
  busy.value = a.id
  try {
    await $fetch(`/api/admin/ads/${a.id}`, { method: 'PATCH', body: { active } })
    await refresh()
  } catch (e) {
    toast.add({ title: 'Not saved', description: errorMessage(e), color: 'error' })
  } finally {
    busy.value = null
  }
}

async function remove(a: AdminAd) {
  if (!await confirm({ title: 'Delete this ad?', description: `“${a.title}” and its numbers will be gone. To stop it but keep the numbers, pause it instead.`, confirmLabel: 'Delete', color: 'error' })) return
  try {
    await $fetch(`/api/admin/ads/${a.id}`, { method: 'DELETE' })
    if (statsId.value === a.id) statsId.value = null
    toast.add({ title: 'Ad deleted', color: 'success' })
    await refresh()
  } catch (e) {
    toast.add({ title: 'Not deleted', description: errorMessage(e), color: 'error' })
  }
}

// The editor
interface Draft {
  id: string | null
  kind: AdKind
  advertiser: string
  title: string
  body: string
  imageUrl: string
  linkUrl: string
  ctaLabel: string
  placements: string[]
  audiences: string[]
  exams: string[]
  locales: string[]
  buyers: AdBuyers
  startsAt: string
  endsAt: string
  active: boolean
  priority: number
  dailyCap: number
}
const draft = ref<Draft | null>(null)
const saving = ref(false)
const uploading = ref<number | null>(null)

/** A date as a datetime-local input takes it, in local time. */
function toLocalInput(d: string | null) {
  if (!d) return ''
  const x = new Date(d)
  x.setMinutes(x.getMinutes() - x.getTimezoneOffset())
  return x.toISOString().slice(0, 16)
}

function openNew() {
  draft.value = {
    id: null,
    kind: 'SPONSOR',
    advertiser: '',
    title: '',
    body: '',
    imageUrl: '',
    linkUrl: '',
    ctaLabel: '',
    placements: ['dashboard', 'tests', 'result'],
    audiences: [],
    exams: [],
    locales: [],
    buyers: 'ALL',
    startsAt: '',
    endsAt: '',
    active: true,
    priority: 0,
    dailyCap: 3
  }
}
function openEdit(a: AdminAd) {
  draft.value = {
    id: a.id,
    kind: a.kind,
    advertiser: a.advertiser ?? '',
    title: a.title,
    body: a.body ?? '',
    imageUrl: a.imageUrl ?? '',
    linkUrl: a.linkUrl,
    ctaLabel: a.ctaLabel ?? '',
    placements: [...a.placements],
    audiences: [...a.audiences],
    exams: [...a.exams],
    locales: [...a.locales],
    buyers: a.buyers,
    startsAt: toLocalInput(a.startsAt),
    endsAt: toLocalInput(a.endsAt),
    active: a.active,
    priority: a.priority,
    dailyCap: a.dailyCap
  }
}

function toggleIn(key: 'placements' | 'audiences' | 'exams' | 'locales', value: string, on: boolean) {
  const d = draft.value
  if (!d) return
  d[key] = on ? [...new Set([...d[key], value])] : d[key].filter(v => v !== value)
}

const linkOk = computed(() => !!draft.value && !!cleanAdLink(draft.value.linkUrl))
const badLink = computed(() => !!draft.value?.linkUrl.trim() && !linkOk.value)
const badImage = computed(() => {
  const v = draft.value?.imageUrl.trim()
  if (!v) return false
  const c = cleanAdLink(v)
  return !c || c.startsWith('/')
})
const badDates = computed(() => {
  const d = draft.value
  return !!d?.startsAt && !!d.endsAt && new Date(d.endsAt) <= new Date(d.startsAt)
})
const canSave = computed(() => !!draft.value?.title.trim() && linkOk.value && !badImage.value && !badDates.value)

const previewAd = computed(() => {
  const d = draft.value!
  const link = cleanAdLink(d.linkUrl)
  return {
    kind: d.kind,
    title: d.title.trim() || 'Your heading',
    body: d.body.trim() || null,
    imageUrl: badImage.value ? null : d.imageUrl.trim() || null,
    ctaLabel: d.ctaLabel.trim() || null,
    external: link ? isExternalAdLink(link) : true
  }
})

async function save() {
  const d = draft.value
  if (!d || !canSave.value) return
  saving.value = true
  try {
    const body = {
      ...d,
      id: undefined,
      startsAt: d.startsAt ? new Date(d.startsAt).toISOString() : null,
      endsAt: d.endsAt ? new Date(d.endsAt).toISOString() : null
    }
    if (d.id) await $fetch(`/api/admin/ads/${d.id}`, { method: 'PATCH', body })
    else await $fetch('/api/admin/ads', { method: 'POST', body })
    toast.add({ title: d.id ? 'Ad saved' : 'Ad created', color: 'success' })
    draft.value = null
    await refresh()
  } catch (e) {
    toast.add({ title: 'Not saved', description: errorMessage(e), color: 'error' })
  } finally {
    saving.value = false
  }
}

const fileInput = ref<HTMLInputElement | null>(null)
async function onFile(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file || !draft.value) return
  if (file.size > 5 * 1024 * 1024) {
    toast.add({ title: 'The picture is over 5 MB', color: 'error' })
    return
  }
  uploading.value = 0
  try {
    const up = await uploadFile(file, { purpose: 'ad-image', onProgress: n => (uploading.value = n) })
    if (draft.value) draft.value.imageUrl = up.url
  } catch (err) {
    toast.add({ title: 'Upload failed', description: errorMessage(err), color: 'error' })
  } finally {
    uploading.value = null
  }
}

// One ad's numbers
interface AdStats { ad: AdminAd, rows: { day: string, placement: string, views: number, clicks: number }[], reach: number, clickers: number }
const statsId = ref<string | null>(null)
const stats = ref<AdStats | null>(null)
const statsLoading = ref(false)
watch(statsId, async (id) => {
  stats.value = null
  if (!id) return
  statsLoading.value = true
  try {
    const res = await $fetch<AdStats>(`/api/admin/ads/${id}/stats`)
    if (statsId.value === id) stats.value = res
  } catch (e) {
    toast.add({ title: 'Could not load the numbers', description: errorMessage(e), color: 'error' })
  } finally {
    statsLoading.value = false
  }
})

/** Every day from the first view to today (at most 90), with views and clicks summed over places. */
const daily = computed(() => {
  const rows = stats.value?.rows ?? []
  if (!rows.length) return []
  const by = new Map<string, { views: number, clicks: number }>()
  for (const r of rows) {
    const d = by.get(r.day) ?? { views: 0, clicks: 0 }
    d.views += r.views
    d.clicks += r.clicks
    by.set(r.day, d)
  }
  const keys = [...by.keys()].sort()
  const out: { day: string, views: number, clicks: number }[] = []
  const end = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`)
  const start = new Date(`${keys[0]}T00:00:00Z`)
  if (end.getTime() - start.getTime() > 89 * 864e5) start.setTime(end.getTime() - 89 * 864e5)
  for (const d = new Date(start); d <= end; d.setUTCDate(d.getUTCDate() + 1)) {
    const k = d.toISOString().slice(0, 10)
    out.push({ day: k, ...(by.get(k) ?? { views: 0, clicks: 0 }) })
  }
  return out
})
const dayLabel = (k: string) => new Date(`${k}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const byPlace = computed(() => {
  const by = new Map<string, { views: number, clicks: number }>()
  for (const r of stats.value?.rows ?? []) {
    const p = by.get(r.placement) ?? { views: 0, clicks: 0 }
    p.views += r.views
    p.clicks += r.clicks
    by.set(r.placement, p)
  }
  return [...by.entries()].map(([key, v]) => ({ key, ...v })).sort((a, b) => b.views - a.views)
})
</script>

<template>
  <AppPage
    title="Ads"
    icon="i-lucide-megaphone"
  >
    <template #actions>
      <UButton
        label="New ad"
        icon="i-lucide-plus"
        data-testid="ad-new"
        @click="openNew"
      />
    </template>

    <div class="flex flex-col gap-4 max-w-5xl w-full">
      <p class="text-sm text-muted max-w-2xl">
        Sponsor cards and our own promotions. A page shows one ad at most, never on exam screens, reviews, sign-in or onboarding. Views count once half the card has been on screen for a second; clicks go through a counting link. Admins are not counted.
      </p>

      <div
        v-if="list.length"
        class="grid grid-cols-3 gap-3 max-w-xl"
      >
        <StatTile
          label="Running"
          :value="totals.running"
          icon="i-lucide-radio"
        />
        <StatTile
          label="Views"
          :value="nf(totals.views)"
          icon="i-lucide-eye"
        />
        <StatTile
          label="Clicks"
          :value="nf(totals.clicks)"
          icon="i-lucide-mouse-pointer-click"
        />
      </div>

      <UEmpty
        v-if="!list.length && status !== 'pending'"
        icon="i-lucide-megaphone"
        title="No ads yet"
        description="Make an ad, pick where it shows and who sees it."
        :actions="[{ label: 'New ad', icon: 'i-lucide-plus', onClick: openNew }]"
      />

      <UCard
        v-for="a in ads"
        :key="a.id"
        :ui="{ body: 'p-3 sm:p-4' }"
        :data-testid="`ad-card-${a.id}`"
      >
        <div class="flex gap-3 sm:gap-4 items-start">
          <div class="shrink-0 size-14 sm:size-16 rounded-lg overflow-hidden bg-elevated ring ring-default grid place-items-center">
            <img
              v-if="a.imageUrl"
              :src="a.imageUrl"
              alt=""
              loading="lazy"
              class="size-full object-cover"
            >
            <UIcon
              v-else
              name="i-lucide-megaphone"
              class="size-5 text-dimmed"
            />
          </div>

          <div class="flex-1 min-w-0 flex flex-col gap-1.5">
            <div class="flex items-start gap-2">
              <div class="flex-1 min-w-0">
                <p class="font-semibold text-highlighted leading-snug break-words">
                  {{ a.title }}
                </p>
                <p class="text-xs text-muted truncate">
                  {{ a.kind === 'HOUSE' ? 'Our promotion' : (a.advertiser || 'Sponsor') }} · {{ datesOf(a) }}
                </p>
              </div>
              <UBadge
                :label="statusOf(a).label"
                :color="statusOf(a).color"
                variant="subtle"
                size="sm"
                class="shrink-0"
                data-testid="ad-status"
              />
            </div>

            <div class="flex flex-wrap items-center gap-1">
              <UBadge
                v-for="p in a.placements"
                :key="p"
                :label="placeLabel(p)"
                color="primary"
                variant="soft"
                size="sm"
              />
              <span
                v-if="!a.placements.length"
                class="text-xs text-warning"
              >Shows nowhere: pick places</span>
            </div>
            <p class="text-xs text-muted">
              {{ whoOf(a) }} · priority {{ a.priority }} · {{ a.dailyCap ? `${a.dailyCap}× a day per person` : 'no daily cap' }}
            </p>

            <div class="flex flex-wrap items-center gap-x-4 gap-y-2 pt-1">
              <dl class="flex gap-4 text-sm tabular-nums">
                <div>
                  <dt class="text-[11px] text-dimmed uppercase tracking-wide">
                    Views
                  </dt>
                  <dd
                    class="font-semibold text-highlighted"
                    data-testid="ad-views"
                  >
                    {{ nf(a.views) }}
                  </dd>
                </div>
                <div>
                  <dt class="text-[11px] text-dimmed uppercase tracking-wide">
                    Clicks
                  </dt>
                  <dd
                    class="font-semibold text-highlighted"
                    data-testid="ad-clicks"
                  >
                    {{ nf(a.clicks) }}
                  </dd>
                </div>
                <div>
                  <dt class="text-[11px] text-dimmed uppercase tracking-wide">
                    Click rate
                  </dt>
                  <dd class="font-semibold text-highlighted">
                    {{ rate(a.clicks, a.views) }}
                  </dd>
                </div>
                <div>
                  <dt class="text-[11px] text-dimmed uppercase tracking-wide">
                    People
                  </dt>
                  <dd class="font-semibold text-highlighted">
                    {{ nf(a.reach) }}
                  </dd>
                </div>
              </dl>

              <div class="flex items-center gap-1 ms-auto">
                <USwitch
                  :model-value="a.active"
                  :loading="busy === a.id"
                  :aria-label="a.active ? 'Pause' : 'Turn on'"
                  class="me-2"
                  :data-testid="`ad-active-${a.id}`"
                  @update:model-value="v => setActive(a, !!v)"
                />
                <UButton
                  icon="i-lucide-chart-column"
                  size="sm"
                  color="neutral"
                  variant="ghost"
                  aria-label="Numbers"
                  :data-testid="`ad-stats-${a.id}`"
                  @click="statsId = a.id"
                />
                <UButton
                  icon="i-lucide-pencil"
                  size="sm"
                  color="neutral"
                  variant="ghost"
                  aria-label="Edit"
                  :data-testid="`ad-edit-${a.id}`"
                  @click="openEdit(a)"
                />
                <UButton
                  icon="i-lucide-trash-2"
                  size="sm"
                  color="error"
                  variant="ghost"
                  aria-label="Delete"
                  @click="remove(a)"
                />
              </div>
            </div>
          </div>
        </div>
      </UCard>
    </div>

    <input
      ref="fileInput"
      type="file"
      accept="image/png,image/jpeg,image/webp,image/gif"
      class="sr-only"
      tabindex="-1"
      aria-hidden="true"
      @change="onFile"
    >

    <UModal
      :open="!!draft"
      :title="draft?.id ? 'Edit ad' : 'New ad'"
      :ui="{ content: 'sm:max-w-4xl' }"
      @update:open="v => !v && (draft = null)"
    >
      <template #body>
        <form
          v-if="draft"
          id="ad-form"
          class="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] items-start"
          data-testid="ad-form"
          @submit.prevent="save"
        >
          <div class="grid gap-5 min-w-0">
            <UFormField label="Kind">
              <URadioGroup
                v-model="draft.kind"
                orientation="horizontal"
                :items="[{ label: 'Sponsor ad (labelled “Ad”)', value: 'SPONSOR' }, { label: 'Our own promotion', value: 'HOUSE' }]"
              />
            </UFormField>

            <UFormField
              v-if="draft.kind === 'SPONSOR'"
              label="Advertiser"
              help="For the reports; people don't see it."
            >
              <UInput
                v-model="draft.advertiser"
                maxlength="80"
                class="w-full"
                data-testid="ad-advertiser"
              />
            </UFormField>

            <UFormField
              label="Heading"
              required
            >
              <UInput
                v-model="draft.title"
                :maxlength="AD_TITLE_MAX"
                class="w-full"
                data-testid="ad-title"
              />
            </UFormField>

            <UFormField
              label="Text"
              :hint="`${draft.body.length}/${AD_BODY_MAX}`"
            >
              <UTextarea
                v-model="draft.body"
                :maxlength="AD_BODY_MAX"
                :rows="2"
                autoresize
                class="w-full"
                data-testid="ad-body"
              />
            </UFormField>

            <div class="grid gap-5 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
              <UFormField
                label="Link"
                required
                :error="badLink ? 'https://… or a page of the site like /packs/…' : undefined"
              >
                <UInput
                  v-model="draft.linkUrl"
                  inputmode="url"
                  placeholder="https://…"
                  class="w-full"
                  data-testid="ad-link-input"
                />
              </UFormField>
              <UFormField
                label="Button"
                help="Default: “Learn more”"
              >
                <UInput
                  v-model="draft.ctaLabel"
                  :maxlength="AD_CTA_MAX"
                  class="w-full"
                  data-testid="ad-cta"
                />
              </UFormField>
            </div>

            <UFormField
              label="Picture"
              help="Square works best. PNG, JPEG, WebP or GIF, up to 5 MB."
              :error="badImage ? 'Give a full https link' : undefined"
            >
              <div class="flex gap-2">
                <UInput
                  v-model="draft.imageUrl"
                  inputmode="url"
                  placeholder="https://…"
                  class="flex-1 min-w-0"
                  data-testid="ad-image"
                />
                <UButton
                  :label="uploading != null ? `${uploading}%` : 'Upload'"
                  icon="i-lucide-upload"
                  color="neutral"
                  variant="outline"
                  :loading="uploading != null"
                  @click="fileInput?.click()"
                />
                <UButton
                  v-if="draft.imageUrl"
                  icon="i-lucide-x"
                  color="neutral"
                  variant="ghost"
                  aria-label="Remove the picture"
                  @click="draft.imageUrl = ''"
                />
              </div>
            </UFormField>

            <fieldset class="grid gap-2">
              <legend class="text-sm font-medium text-highlighted mb-1">
                Where it shows
              </legend>
              <label
                v-for="p in AD_PLACEMENTS"
                :key="p.key"
                class="flex items-start gap-2.5 text-sm cursor-pointer"
              >
                <UCheckbox
                  :model-value="draft.placements.includes(p.key)"
                  class="mt-0.5"
                  :data-testid="`ad-place-${p.key}`"
                  @update:model-value="v => toggleIn('placements', p.key, !!v)"
                />
                <span class="min-w-0">
                  <span class="text-default">{{ p.label }}</span>
                  <span class="block text-xs text-dimmed">{{ p.where }}</span>
                </span>
              </label>
            </fieldset>

            <fieldset class="grid gap-3">
              <legend class="text-sm font-medium text-highlighted mb-1">
                Who sees it <span class="font-normal text-dimmed">(nothing ticked in a row means everyone)</span>
              </legend>
              <div class="flex flex-wrap gap-x-4 gap-y-1.5">
                <UCheckbox
                  v-for="a in AD_AUDIENCES"
                  :key="a.key"
                  :model-value="draft.audiences.includes(a.key)"
                  :label="a.label"
                  :data-testid="`ad-aud-${a.key}`"
                  @update:model-value="v => toggleIn('audiences', a.key, !!v)"
                />
              </div>
              <div class="flex flex-wrap gap-x-4 gap-y-1.5">
                <UCheckbox
                  v-for="e in AD_EXAMS"
                  :key="e"
                  :model-value="draft.exams.includes(e)"
                  :label="e === 'IELTS' ? 'IELTS' : 'Multilevel (CEFR)'"
                  :data-testid="`ad-exam-${e}`"
                  @update:model-value="v => toggleIn('exams', e, !!v)"
                />
                <UCheckbox
                  v-for="l in AD_LOCALES"
                  :key="l.key"
                  :model-value="draft.locales.includes(l.key)"
                  :label="l.label"
                  :data-testid="`ad-lang-${l.key}`"
                  @update:model-value="v => toggleIn('locales', l.key, !!v)"
                />
              </div>
              <USelect
                v-model="draft.buyers"
                :items="AD_BUYERS.map(b => ({ label: b.label, value: b.key }))"
                class="w-full sm:w-80"
                data-testid="ad-buyers"
              />
              <p
                v-if="draft.exams.length"
                class="text-xs text-dimmed"
              >
                Visitors not signed in have no exam, so an exam pick leaves them out.
              </p>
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
              >
                <UInput
                  v-model="draft.endsAt"
                  type="datetime-local"
                  class="w-full"
                />
              </UFormField>
              <UFormField
                label="Priority"
                help="0–10. Where two ads fit, the higher one shows."
              >
                <UInputNumber
                  v-model="draft.priority"
                  :min="0"
                  :max="10"
                  class="w-full"
                />
              </UFormField>
              <UFormField
                label="Times a day per person"
                help="0 = no cap."
              >
                <UInputNumber
                  v-model="draft.dailyCap"
                  :min="0"
                  :max="50"
                  class="w-full"
                  data-testid="ad-cap"
                />
              </UFormField>
            </div>

            <USwitch
              v-model="draft.active"
              label="On"
              description="Turned off, it shows nowhere but keeps its numbers."
            />
          </div>

          <div class="grid gap-2 lg:sticky lg:top-0">
            <p class="text-xs font-medium text-dimmed uppercase tracking-wide">
              Preview · wide
            </p>
            <div class="overflow-hidden">
              <AdBanner
                :ad="previewAd"
                no-hide
                class="w-[40rem] max-w-none [zoom:0.55]"
              />
            </div>
            <p class="text-xs font-medium text-dimmed uppercase tracking-wide mt-3">
              Preview · phone
            </p>
            <AdBanner
              :ad="previewAd"
              no-hide
              class="max-w-[22rem]"
              data-testid="ad-preview"
            />
          </div>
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
            form="ad-form"
            :label="draft?.id ? 'Save' : 'Create ad'"
            :loading="saving"
            :disabled="!canSave"
            data-testid="ad-save"
          />
        </div>
      </template>
    </UModal>

    <USlideover
      :open="!!statsId"
      :title="stats?.ad.title ?? 'Numbers'"
      :description="stats ? `${stats.ad.kind === 'HOUSE' ? 'Our promotion' : (stats.ad.advertiser || 'Sponsor')} · ${datesOf(stats.ad)}` : undefined"
      :ui="{ content: 'sm:max-w-xl' }"
      @update:open="v => !v && (statsId = null)"
    >
      <template #body>
        <div
          v-if="statsLoading && !stats"
          class="grid place-items-center py-16"
        >
          <UIcon
            name="i-lucide-loader-circle"
            class="size-6 animate-spin text-muted"
          />
        </div>
        <div
          v-else-if="stats"
          class="flex flex-col gap-6"
          data-testid="ad-stats"
        >
          <div class="grid grid-cols-2 gap-3">
            <StatTile
              label="Views"
              :value="nf(stats.ad.views)"
              icon="i-lucide-eye"
            />
            <StatTile
              label="Clicks"
              :value="nf(stats.ad.clicks)"
              icon="i-lucide-mouse-pointer-click"
            />
            <StatTile
              label="Click rate"
              :value="rate(stats.ad.clicks, stats.ad.views)"
              icon="i-lucide-percent"
            />
            <StatTile
              label="People"
              :value="nf(stats.reach)"
              icon="i-lucide-users"
            />
          </div>
          <p class="text-xs text-muted -mt-3">
            {{ nf(stats.clickers) }} {{ stats.clickers === 1 ? 'person' : 'people' }} clicked. A person counts once a day.
          </p>

          <template v-if="daily.length">
            <div>
              <h3 class="text-sm font-semibold text-highlighted mb-2">
                Views a day
              </h3>
              <VizBarChart
                :labels="daily.map(d => dayLabel(d.day))"
                :values="daily.map(d => d.views)"
                label="Views"
                :height="160"
              />
            </div>
            <div>
              <h3 class="text-sm font-semibold text-highlighted mb-2">
                Clicks a day
              </h3>
              <VizBarChart
                :labels="daily.map(d => dayLabel(d.day))"
                :values="daily.map(d => d.clicks)"
                label="Clicks"
                :height="120"
              />
            </div>

            <div>
              <h3 class="text-sm font-semibold text-highlighted mb-2">
                By place
              </h3>
              <table class="w-full text-sm tabular-nums">
                <thead>
                  <tr class="text-xs text-dimmed text-start">
                    <th class="text-start font-medium py-1.5">
                      Place
                    </th>
                    <th class="text-end font-medium py-1.5">
                      Views
                    </th>
                    <th class="text-end font-medium py-1.5">
                      Clicks
                    </th>
                    <th class="text-end font-medium py-1.5">
                      Rate
                    </th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-default">
                  <tr
                    v-for="p in byPlace"
                    :key="p.key"
                  >
                    <td class="py-1.5">
                      {{ placeLabel(p.key) }}
                    </td>
                    <td class="py-1.5 text-end">
                      {{ nf(p.views) }}
                    </td>
                    <td class="py-1.5 text-end">
                      {{ nf(p.clicks) }}
                    </td>
                    <td class="py-1.5 text-end text-muted">
                      {{ rate(p.clicks, p.views) }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </template>
          <p
            v-else
            class="text-sm text-muted"
          >
            No views yet.
          </p>

          <UButton
            :to="`/api/admin/ads/${stats.ad.id}/report.csv`"
            external
            download
            label="Download CSV report"
            icon="i-lucide-download"
            color="neutral"
            variant="outline"
            class="self-start"
            data-testid="ad-csv"
          />
        </div>
      </template>
    </USlideover>
  </AppPage>
</template>
