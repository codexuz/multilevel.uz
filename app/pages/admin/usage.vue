<script setup lang="ts">
/**
 * Usage: how long students and teachers spend in the app and where. Over the last 7, 30 or 90 days,
 * each figure beside the period before: time and people per day, time per feature and per page, and
 * the people who spend the most (each opens their own days, features and pages). A page counts while
 * it is open and in use; admins are not counted.
 */
definePageMeta({ middleware: 'admin' })
useSeoMeta({ title: 'Usage', robots: 'noindex' })

interface Pair { now: number, before: number }
interface Usage {
  days: number
  kpis: Record<'seconds' | 'users' | 'views' | 'perDay', Pair>
  daily: { day: string, seconds: number, users: number }[]
  features: { key: string, seconds: number, views: number, users: number }[]
  pages: { path: string, feature: string, seconds: number, views: number, users: number }[]
  users: { id: string, name: string, role: string, seconds: number, views: number, days: number, lastDay: string | null, topFeature: string }[]
}
interface PersonUsage {
  user: { id: string, name: string, email: string | null, role: string }
  days: number
  daily: { day: string, seconds: number }[]
  seconds: number
  activeDays: number
  features: { key: string, seconds: number, views: number }[]
  pages: { path: string, feature: string, seconds: number, views: number }[]
}

const days = ref(30)
const role = ref<'all' | 'student' | 'teacher'>('all')
const { data, status } = await useFetch<Usage>('/api/admin/usage', { query: { days, role } })

const RANGES = [{ label: '7 days', value: 7 }, { label: '30 days', value: 30 }, { label: '90 days', value: 90 }]
const ROLES = [{ label: 'Students and teachers', value: 'all' }, { label: 'Students', value: 'student' }, { label: 'Teachers', value: 'teacher' }]

/** 3 h 12 min, 45 min, under a minute. */
function dur(s: number) {
  if (s < 60) return s ? '<1 min' : '0'
  const m = Math.round(s / 60)
  if (m < 60) return `${m} min`
  const h = Math.floor(m / 60)
  return m % 60 ? `${h} h ${m % 60} min` : `${h} h`
}
const hours = (s: number) => `${(s / 3600).toLocaleString('en-US', { maximumFractionDigits: s < 36000 ? 1 : 0 })} h`
const num = (n: number) => n.toLocaleString('en-US')

const tiles = computed(() => {
  const k = data.value?.kpis
  if (!k) return []
  return [
    { label: 'Time in the app', icon: 'i-lucide-clock', ...k.seconds, fmt: hours },
    { label: 'People', icon: 'i-lucide-users', ...k.users, fmt: num },
    { label: 'Per person a day', icon: 'i-lucide-timer', ...k.perDay, fmt: (n: number) => `${n} min` },
    { label: 'Pages opened', icon: 'i-lucide-mouse-pointer-click', ...k.views, fmt: num }
  ]
})
function delta(p: Pair) {
  if (!p.before) return p.now ? { text: 'new', up: true } : null
  const pct = Math.round(((p.now - p.before) / p.before) * 100)
  return pct ? { text: `${pct > 0 ? '+' : ''}${pct}%`, up: pct > 0 } : null
}

const labels = computed(() => data.value?.daily.map(d => d.day) ?? [])
const featTop = computed(() => Math.max(1, ...(data.value?.features ?? []).map(f => f.seconds)))
const totalSeconds = computed(() => Math.max(1, data.value?.kpis.seconds.now ?? 0))
const roleLabel = (r: string) => (r === 'student' ? 'Student' : r === 'admin' ? 'Admin' : 'Teacher')
const dayLabel = (d: string | null) => (d ? localeDate(d, 'en-GB', { day: 'numeric', month: 'short' }) : '—')

// Pages: a search over the page names.
const pageSearch = ref('')
const shownPages = computed(() => {
  const q = pageSearch.value.trim().toLowerCase()
  const list = data.value?.pages ?? []
  return q ? list.filter(p => p.path.toLowerCase().includes(q) || usageFeature(p.feature).label.toLowerCase().includes(q)) : list
})

// People: a search, and one person's own report in a panel.
const userSearch = ref('')
const shownUsers = computed(() => {
  const q = userSearch.value.trim().toLowerCase()
  const list = data.value?.users ?? []
  return q ? list.filter(u => u.name.toLowerCase().includes(q)) : list
})
const personId = ref<string | null>(null)
const person = ref<PersonUsage | null>(null)
const personLoading = ref(false)
watch([personId, days], async ([id]) => {
  person.value = null
  if (!id) return
  personLoading.value = true
  try {
    person.value = await $fetch<PersonUsage>(`/api/admin/usage/users/${id}`, { query: { days: days.value } })
  } catch (e) {
    useToast().add({ title: 'Could not load their usage', description: errorMessage(e), color: 'error' })
    personId.value = null
  } finally {
    personLoading.value = false
  }
})
const personTop = computed(() => Math.max(1, ...(person.value?.features ?? []).map(f => f.seconds)))
</script>

<template>
  <AppPage
    title="Usage"
    icon="i-lucide-activity"
  >
    <template #actions>
      <USelect
        v-model="role"
        :items="ROLES"
        class="w-48 max-sm:hidden"
        aria-label="Who"
      />
      <UTabs
        v-model="days"
        :items="RANGES"
        :content="false"
        size="sm"
      />
    </template>

    <div
      class="flex flex-col gap-4 w-full max-w-6xl transition-opacity"
      :class="status === 'pending' ? 'opacity-60' : ''"
      data-testid="usage-report"
    >
      <USelect
        v-model="role"
        :items="ROLES"
        class="w-full sm:hidden"
        aria-label="Who"
      />
      <p class="text-sm text-muted max-w-3xl">
        Time counts while a page is open and in use: touched in the last few minutes, or playing a recording or video (on test screens, up to 15 quiet minutes). Admins are not counted.
      </p>

      <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <UCard
          v-for="t in tiles"
          :key="t.label"
          variant="subtle"
          :ui="{ body: 'p-4' }"
        >
          <div class="flex items-center gap-1.5 text-sm text-muted">
            <UIcon
              :name="t.icon"
              class="size-4"
            />{{ t.label }}
          </div>
          <p class="text-2xl font-semibold text-highlighted tabular-nums mt-1">
            {{ t.fmt(t.now) }}
          </p>
          <p class="text-xs mt-0.5 flex items-center gap-1">
            <template v-if="delta(t)">
              <UIcon
                :name="delta(t)!.up ? 'i-lucide-trending-up' : 'i-lucide-trending-down'"
                :class="delta(t)!.up ? 'text-success' : 'text-error'"
                class="size-3.5"
              />
              <span :class="delta(t)!.up ? 'text-success' : 'text-error'">{{ delta(t)!.text }}</span>
            </template>
            <span class="text-dimmed truncate">{{ delta(t) ? 'vs' : 'same as' }} {{ t.fmt(t.before) }} before</span>
          </p>
        </UCard>
      </div>

      <div class="grid lg:grid-cols-2 gap-4">
        <UCard>
          <template #header>
            <h2 class="font-semibold text-highlighted">
              Time per day
            </h2>
            <p class="text-xs text-muted">
              Hours spent in the app, all people together.
            </p>
          </template>
          <VizBarChart
            v-if="data"
            :labels="labels"
            :values="data.daily.map(d => Math.round(d.seconds / 360) / 10)"
            label="Hours"
            :format="n => `${n} h`"
            :height="220"
          />
        </UCard>
        <UCard>
          <template #header>
            <h2 class="font-semibold text-highlighted">
              People per day
            </h2>
            <p class="text-xs text-muted">
              Students and teachers who used the app that day.
            </p>
          </template>
          <VizBarChart
            v-if="data"
            :labels="labels"
            :values="data.daily.map(d => d.users)"
            label="People"
            :height="220"
          />
        </UCard>
      </div>

      <UCard>
        <template #header>
          <h2 class="font-semibold text-highlighted">
            Features
          </h2>
          <p class="text-xs text-muted">
            Where the time goes. People: how many used it in these {{ days }} days.
          </p>
        </template>
        <div
          v-if="data?.features.length"
          class="viz grid md:grid-cols-2 gap-x-8 gap-y-3"
          data-testid="usage-features"
        >
          <div
            v-for="f in data.features"
            :key="f.key"
          >
            <div class="flex items-center justify-between gap-2 text-sm">
              <span class="flex items-center gap-1.5 text-toned min-w-0">
                <UIcon
                  :name="usageFeature(f.key).icon"
                  class="size-4 shrink-0 text-muted"
                />
                <span class="truncate">{{ usageFeature(f.key).label }}</span>
              </span>
              <span class="tabular-nums text-highlighted font-medium shrink-0">{{ dur(f.seconds) }}<span class="text-xs text-muted font-normal"> · {{ f.users }} {{ f.users === 1 ? 'person' : 'people' }} · {{ Math.round((f.seconds / totalSeconds) * 100) }}%</span></span>
            </div>
            <div class="h-2.5 mt-1 rounded-full bg-elevated overflow-hidden">
              <div
                class="h-full rounded-full"
                :style="{ width: `${Math.max(f.seconds ? 1.5 : 0, (f.seconds / featTop) * 100)}%`, background: 'var(--viz-s1)' }"
              />
            </div>
          </div>
        </div>
        <p
          v-else
          class="text-sm text-muted text-center py-6"
        >
          No time counted in these {{ days }} days yet.
        </p>
      </UCard>

      <UCard :ui="{ body: 'overflow-x-auto' }">
        <template #header>
          <div class="flex flex-wrap items-center gap-2 justify-between">
            <div>
              <h2 class="font-semibold text-highlighted">
                People
              </h2>
              <p class="text-xs text-muted">
                Who spends the most time. Open one to see their days, features and pages.
              </p>
            </div>
            <UInput
              v-model="userSearch"
              icon="i-lucide-search"
              placeholder="Find a person"
              class="w-full sm:w-56"
            />
          </div>
        </template>
        <table
          v-if="shownUsers.length"
          class="w-full text-sm tabular-nums"
          data-testid="usage-users"
        >
          <thead>
            <tr class="text-xs text-muted text-left">
              <th class="font-medium pb-2">
                Person
              </th>
              <th class="font-medium pb-2 text-right">
                Time
              </th>
              <th class="font-medium pb-2 text-right max-sm:hidden">
                Days
              </th>
              <th class="font-medium pb-2 ps-4 max-md:hidden">
                Most time in
              </th>
              <th class="font-medium pb-2 text-right max-sm:hidden">
                Last day
              </th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="u in shownUsers"
              :key="u.id"
              class="border-t border-default hover:bg-elevated/50 cursor-pointer"
              @click="personId = u.id"
            >
              <td class="py-2 pe-2">
                <button
                  type="button"
                  class="text-left font-medium text-highlighted hover:underline"
                  :data-testid="`usage-user-${u.id}`"
                  @click.stop="personId = u.id"
                >
                  {{ u.name }}
                </button>
                <span class="text-xs text-muted ms-1.5">{{ roleLabel(u.role) }}</span>
              </td>
              <td class="py-2 text-right text-highlighted whitespace-nowrap">
                {{ dur(u.seconds) }}
              </td>
              <td class="py-2 text-right text-toned max-sm:hidden">
                {{ u.days }}
              </td>
              <td class="py-2 ps-4 text-toned max-md:hidden">
                <span class="inline-flex items-center gap-1.5">
                  <UIcon
                    :name="usageFeature(u.topFeature).icon"
                    class="size-3.5 text-muted"
                  />{{ usageFeature(u.topFeature).label }}
                </span>
              </td>
              <td class="py-2 text-right text-toned whitespace-nowrap max-sm:hidden">
                {{ dayLabel(u.lastDay) }}
              </td>
            </tr>
          </tbody>
        </table>
        <p
          v-else
          class="text-sm text-muted text-center py-6"
        >
          {{ userSearch ? 'Nobody by that name among the top 100.' : 'Nobody yet.' }}
        </p>
      </UCard>

      <UCard :ui="{ body: 'overflow-x-auto' }">
        <template #header>
          <div class="flex flex-wrap items-center gap-2 justify-between">
            <div>
              <h2 class="font-semibold text-highlighted">
                Pages
              </h2>
              <p class="text-xs text-muted">
                The 50 pages with the most time. [slug] and [id] stand for any test, class or item.
              </p>
            </div>
            <UInput
              v-model="pageSearch"
              icon="i-lucide-search"
              placeholder="Find a page"
              class="w-full sm:w-56"
            />
          </div>
        </template>
        <table
          v-if="shownPages.length"
          class="w-full text-sm tabular-nums"
          data-testid="usage-pages"
        >
          <thead>
            <tr class="text-xs text-muted text-left">
              <th class="font-medium pb-2">
                Page
              </th>
              <th class="font-medium pb-2 text-right">
                Time
              </th>
              <th class="font-medium pb-2 text-right max-sm:hidden">
                Opened
              </th>
              <th class="font-medium pb-2 text-right">
                People
              </th>
              <th class="font-medium pb-2 text-right max-md:hidden">
                Per visit
              </th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="p in shownPages"
              :key="p.path"
              class="border-t border-default"
            >
              <td class="py-2 pe-2 min-w-0">
                <span class="font-mono text-xs text-highlighted break-all">{{ p.path }}</span>
                <span class="block text-xs text-muted">{{ usageFeature(p.feature).label }}</span>
              </td>
              <td class="py-2 text-right text-highlighted whitespace-nowrap">
                {{ dur(p.seconds) }}
              </td>
              <td class="py-2 text-right text-toned max-sm:hidden">
                {{ num(p.views) }}
              </td>
              <td class="py-2 text-right text-toned">
                {{ p.users }}
              </td>
              <td class="py-2 text-right text-toned whitespace-nowrap max-md:hidden">
                {{ p.views ? dur(Math.round(p.seconds / p.views)) : '—' }}
              </td>
            </tr>
          </tbody>
        </table>
        <p
          v-else
          class="text-sm text-muted text-center py-6"
        >
          {{ pageSearch ? 'No page matches.' : 'No pages yet.' }}
        </p>
      </UCard>
    </div>

    <USlideover
      :open="!!personId"
      :title="person?.user.name ?? 'Usage'"
      :description="person ? `${roleLabel(person.user.role)}${person.user.email ? ` · ${person.user.email}` : ''} · last ${days} days` : undefined"
      :ui="{ content: 'sm:max-w-xl' }"
      @update:open="v => !v && (personId = null)"
    >
      <template #body>
        <div
          v-if="person && !personLoading"
          class="flex flex-col gap-5"
          data-testid="usage-person"
        >
          <div class="grid grid-cols-2 gap-3">
            <UCard
              variant="subtle"
              :ui="{ body: 'p-3' }"
            >
              <p class="text-xs text-muted">
                Time in the app
              </p>
              <p class="text-xl font-semibold text-highlighted tabular-nums">
                {{ dur(person.seconds) }}
              </p>
            </UCard>
            <UCard
              variant="subtle"
              :ui="{ body: 'p-3' }"
            >
              <p class="text-xs text-muted">
                Days used
              </p>
              <p class="text-xl font-semibold text-highlighted tabular-nums">
                {{ person.activeDays }} <span class="text-sm text-muted font-normal">of {{ person.days }}</span>
              </p>
            </UCard>
          </div>
          <div>
            <h3 class="text-sm font-semibold text-highlighted mb-2">
              Minutes per day
            </h3>
            <VizBarChart
              :labels="person.daily.map(d => d.day)"
              :values="person.daily.map(d => Math.round(d.seconds / 60))"
              label="Minutes"
              :format="n => `${n} min`"
              :height="160"
            />
          </div>
          <div>
            <h3 class="text-sm font-semibold text-highlighted mb-2">
              Features
            </h3>
            <div class="viz grid gap-2.5">
              <div
                v-for="f in person.features"
                :key="f.key"
              >
                <div class="flex justify-between gap-2 text-sm">
                  <span class="flex items-center gap-1.5 text-toned min-w-0">
                    <UIcon
                      :name="usageFeature(f.key).icon"
                      class="size-4 shrink-0 text-muted"
                    />
                    <span class="truncate">{{ usageFeature(f.key).label }}</span>
                  </span>
                  <span class="tabular-nums text-highlighted font-medium shrink-0">{{ dur(f.seconds) }}</span>
                </div>
                <div class="h-2 mt-1 rounded-full bg-elevated overflow-hidden">
                  <div
                    class="h-full rounded-full"
                    :style="{ width: `${Math.max(f.seconds ? 1.5 : 0, (f.seconds / personTop) * 100)}%`, background: 'var(--viz-s1)' }"
                  />
                </div>
              </div>
            </div>
          </div>
          <div>
            <h3 class="text-sm font-semibold text-highlighted mb-2">
              Pages
            </h3>
            <ul class="grid gap-1.5 text-sm">
              <li
                v-for="p in person.pages"
                :key="p.path"
                class="flex items-baseline justify-between gap-3"
              >
                <span class="font-mono text-xs text-toned break-all">{{ p.path }}</span>
                <span class="tabular-nums text-highlighted shrink-0">{{ dur(p.seconds) }} <span class="text-xs text-muted">· {{ p.views }}×</span></span>
              </li>
            </ul>
          </div>
        </div>
        <div
          v-else
          class="grid gap-3"
        >
          <USkeleton class="h-20" />
          <USkeleton class="h-40" />
          <USkeleton class="h-32" />
        </div>
      </template>
    </USlideover>
  </AppPage>
</template>
