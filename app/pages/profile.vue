<script setup lang="ts">
import type { Order } from '~/utils/billing'
import { uploadFile } from '~/services/http'

const { t } = useI18n()

/**
 * Who is signed in, their plan, their goals, and how their marked sections have gone. On a phone,
 * where there is no sidebar, also the account's settings, the staff pages, and logging out.
 */
useSeoMeta({ title: () => t('nav.profile'), robots: 'noindex' })
const { me, isPremium, rewardCredits, refresh } = useMe()
// Today's AI checks left (Writing and Speaking, two each a day).
const { data: ai } = useFetch<{ allowances: Record<'writing' | 'speaking' | 'analysis', { left: number | null, limit: number | null }> | null }>('/api/ai/status', { key: 'ai-status' })
const aiLeft = computed(() => {
  const a = ai.value?.allowances
  if (!a || a.writing.left == null) return '—'
  return t('profile.aiLeft', { writing: a.writing.left, speaking: a.speaking.left ?? 0 })
})
const toast = useToast()
const { data: purchases } = await useFetch<Order[]>('/api/me/orders', { default: () => [] })

// ─── Edit profile (display name & avatar image) ───
const editOpen = ref(false)
const editName = ref('')
const editAvatar = ref<string | null>(null)
const uploadingAvatar = ref(false)
const savingProfile = ref(false)
const avatarInput = ref<HTMLInputElement | null>(null)

function openEditProfile() {
  editName.value = me.value?.name || ''
  editAvatar.value = me.value?.avatarUrl || null
  editOpen.value = true
}

async function onPickAvatar(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  if (!file.type.startsWith('image/') || file.type === 'image/svg+xml') {
    toast.add({ title: t('profile.invalidPhoto'), color: 'warning' })
    return
  }
  if (file.size > 5 * 1024 * 1024) {
    toast.add({ title: t('profile.photoTooLarge'), color: 'warning' })
    return
  }
  uploadingAvatar.value = true
  try {
    const uploaded = await uploadFile(file, { purpose: 'avatar' })
    editAvatar.value = uploaded.url
  } catch (err) {
    toast.add({ title: t('profile.uploadFailed'), description: errorMessage(err), color: 'error' })
  } finally {
    uploadingAvatar.value = false
  }
}

async function saveProfile() {
  const trimmed = editName.value.replace(/\s+/g, ' ').trim()
  if (trimmed.length < 2 || trimmed.length > 80) {
    toast.add({ title: t('profile.nameLengthError'), color: 'warning' })
    return
  }
  savingProfile.value = true
  try {
    await $fetch('/api/me', {
      method: 'PATCH',
      body: { name: trimmed, avatarUrl: editAvatar.value }
    })
    await refresh()
    editOpen.value = false
    toast.add({ title: t('profile.updated'), color: 'success' })
  } catch (err) {
    toast.add({ title: t('common.notSaved'), description: errorMessage(err), color: 'error' })
  } finally {
    savingProfile.value = false
  }
}

const { data } = await useFetch<{ items: { skill: string, exam?: string, score: number | null, band?: number | null, status: string }[], total: number }>('/api/me/attempts', { query: { limit: 100 } })
// The exam shown: IELTS results are bands, Multilevel ones scores out of 75.
const { exam } = useExam()
const ielts = computed(() => exam.value === 'IELTS')
const best = computed(() => {
  const out: Partial<Record<'LISTENING' | 'READING' | 'WRITING' | 'SPEAKING', number>> = {}
  for (const a of data.value?.items ?? []) {
    const value = ielts.value ? a.band : a.score
    if (value != null && (a.exam ?? 'MULTILEVEL') === exam.value) out[a.skill as keyof typeof out] = Math.max(out[a.skill as keyof typeof out] ?? 0, value)
  }
  return out
})
/** The radar draws on the 0–75 scale: bands are stretched to it. */
const radar = computed(() => (ielts.value ? Object.fromEntries(Object.entries(best.value).map(([k, v]) => [k, Math.round((v / 9) * 75)])) : best.value))
/** The level across the skills taken: from the average of their best scores (IELTS: the overall band). */
const overall = computed(() => {
  const scores = Object.values(best.value)
  if (!scores.length) return null
  const mean = scores.reduce((a, b) => a + b, 0) / scores.length
  return ielts.value ? bandCefr(roundToHalfBand(mean)) : cefrOf(mean)
})
const overallBandNow = computed(() => (ielts.value ? overallBand((['LISTENING', 'READING', 'WRITING', 'SPEAKING'] as const).map(s => best.value[s])) : null))

/**
 * Linking Telegram or Google, so this account can also sign in with it. If that Telegram or
 * Google already has an account of its own, the user is offered to merge it into this one.
 */
const telegram = useTelegramLogin()
const googleAvailable = computed(() => !!telegram.providers.value?.google)
const route = useRoute()
onMounted(() => {
  if (route.query.google === 'connected') toast.add({ title: t('profile.googleConnected'), description: t('profile.googleConnectedText'), color: 'success' })
  if (route.query.google === 'other') toast.add({ title: t('profile.googleNot'), description: t('profile.googleNotText'), color: 'warning' })
  if (route.query.google) navigateTo({ query: {} }, { replace: true })
})
async function connectTelegram() {
  if (await telegram.start()) {
    await refresh()
    toast.add({ title: t('bot.connected'), description: t('profile.telegramConnectedText'), color: 'success' })
  }
}

// ─── On a phone: what the sidebar holds on a larger screen ───
const colorMode = useColorMode()
const dark = computed({
  get: () => colorMode.value === 'dark',
  set: (on: boolean) => { colorMode.preference = on ? 'dark' : 'light' }
})
const { confirm } = useDialogs()
async function logout() {
  if (!await confirm({ title: t('profile.logOutSure'), description: t('profile.logOutText'), confirmLabel: t('nav.logOut'), color: 'error' })) return
  await $fetch('/api/auth/logout', { method: 'POST' }).catch(() => {})
  reloadNuxtApp({ path: '/' })
}
const accountLinks = computed(() => [
  { label: t('nav.live'), description: t('profile.liveText'), icon: 'i-lucide-trophy', to: '/live' },
  { label: t('nav.earn'), icon: 'i-lucide-gift', to: '/earn' },
  { label: t('profile.devices'), description: t('profile.devicesText'), icon: 'i-lucide-monitor-smartphone', to: '/settings' }
])
</script>

<template>
  <AppPage
    :title="t('nav.profile')"
    icon="i-lucide-user"
  >
    <div class="flex flex-col gap-6 max-w-3xl">
      <div class="flex flex-wrap items-center justify-between gap-4">
        <div class="flex items-center gap-4 min-w-0">
          <button
            type="button"
            class="relative group rounded-full cursor-pointer focus-visible:outline-2 focus-visible:outline-primary shrink-0"
            :aria-label="t('profile.editProfile')"
            @click="openEditProfile"
          >
            <UAvatar
              :src="me?.avatarUrl || undefined"
              :alt="me?.name || 'User'"
              size="xl"
            />
            <span class="absolute -bottom-0.5 -end-0.5 size-6 rounded-full bg-primary text-white grid place-items-center ring-2 ring-default group-hover:scale-105 transition-transform">
              <UIcon
                name="i-lucide-camera"
                class="size-3.5"
              />
            </span>
          </button>
          <div class="min-w-0">
            <h1 class="text-2xl font-bold text-highlighted truncate">
              {{ me?.name || t('profile.defaultName') }}
            </h1>
            <p class="text-muted text-sm truncate">
              {{ accountHandle(me) }}
            </p>
          </div>
        </div>
        <UButton
          :label="t('profile.editProfile')"
          icon="i-lucide-pencil"
          color="neutral"
          variant="outline"
          size="sm"
          data-testid="edit-profile-btn"
          @click="openEditProfile"
        />
      </div>

      <UModal
        v-model:open="editOpen"
        :title="t('profile.editProfile')"
        :ui="{ content: 'max-w-md', footer: 'justify-end' }"
      >
        <template #body>
          <form
            id="edit-profile-form"
            class="flex flex-col gap-5"
            @submit.prevent="saveProfile"
          >
            <div class="flex items-center gap-4">
              <UAvatar
                :src="editAvatar || undefined"
                :alt="editName || me?.name || 'User'"
                size="3xl"
              />
              <div class="flex flex-col gap-2">
                <input
                  ref="avatarInput"
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
                  class="hidden"
                  @change="onPickAvatar"
                >
                <div class="flex flex-wrap items-center gap-2">
                  <UButton
                    :label="t('profile.changePhoto')"
                    icon="i-lucide-upload"
                    color="neutral"
                    variant="outline"
                    size="sm"
                    :loading="uploadingAvatar"
                    @click="avatarInput?.click()"
                  />
                  <UButton
                    v-if="editAvatar"
                    :label="t('profile.removePhoto')"
                    icon="i-lucide-trash-2"
                    color="error"
                    variant="ghost"
                    size="sm"
                    :disabled="uploadingAvatar"
                    @click="editAvatar = null"
                  />
                </div>
                <p class="text-xs text-muted">
                  {{ t('profile.photoHint') }}
                </p>
              </div>
            </div>

            <UFormField
              :label="t('profile.nameLabel')"
              required
            >
              <UInput
                v-model="editName"
                :placeholder="t('profile.namePlaceholder')"
                :maxlength="80"
                class="w-full"
                data-testid="edit-profile-name"
              />
            </UFormField>
          </form>
        </template>
        <template #footer>
          <UButton
            :label="t('common.cancel')"
            color="neutral"
            variant="ghost"
            @click="editOpen = false"
          />
          <UButton
            type="submit"
            form="edit-profile-form"
            :label="t('common.save')"
            icon="i-lucide-check"
            :loading="savingProfile"
            :disabled="uploadingAvatar"
            data-testid="save-profile-btn"
          />
        </template>
      </UModal>

      <!-- Your level, as SmallTalk2Me shows it -->
      <UCard>
        <div class="flex items-center justify-between gap-3 mb-2">
          <div class="flex items-center gap-2">
            <UBadge
              :label="overall ?? '—'"
              color="primary"
              variant="solid"
            />
            <span class="font-semibold text-highlighted">{{ t('profile.yourLevel') }}</span>
          </div>
          <span class="text-xs text-muted">{{ overallBandNow != null ? t('profile.overallBand', { band: fmtBand(overallBandNow) }) : t('profile.bestScore') }}</span>
        </div>
        <div class="grid sm:grid-cols-[1fr_1fr] gap-4 items-center">
          <LevelRadar :scores="radar" />
          <ul class="grid grid-cols-2 sm:grid-cols-1 gap-2">
            <li
              v-for="skill in (['LISTENING', 'READING', 'WRITING', 'SPEAKING'] as const)"
              :key="skill"
              class="flex items-center gap-3 rounded-lg bg-elevated px-3 py-2.5"
            >
              <img
                :src="SKILL_ART[skill]"
                alt=""
                class="size-7 shrink-0"
              >
              <div class="min-w-0">
                <p class="text-xs text-muted">
                  {{ skillLabel(skill) }}
                </p>
                <p class="font-semibold text-highlighted tabular-nums">
                  {{ best[skill] != null ? (ielts ? `${t('result.band')} ${fmtBand(best[skill])}` : `${best[skill]} / 75`) : t('common.notYet') }}
                </p>
              </div>
            </li>
          </ul>
        </div>
        <UButton
          to="/tests"
          :label="data?.total ? t('profile.another') : t('profile.first')"
          color="neutral"
          size="lg"
          block
          class="mt-4"
        />
      </UCard>

      <UCard>
        <template #header>
          <div class="flex items-center justify-between gap-2">
            <h2 class="font-semibold flex items-center gap-2">
              <UIcon
                name="i-lucide-sparkles"
                class="text-primary"
              />{{ t('profile.plan') }}
            </h2>
            <UButton
              to="/tests?view=packs"
              :label="t('nav.packs')"
              icon="i-lucide-package"
              size="sm"
              color="neutral"
              variant="outline"
            />
          </div>
        </template>
        <dl class="grid grid-cols-2 gap-4 text-sm">
          <div v-if="isPremium">
            <dt class="text-muted">
              Premium
            </dt><dd class="font-medium">
              {{ me?.premiumUntil ? t('profile.until', { date: formatDate(me.premiumUntil) }) : t('nav.on') }}
            </dd>
          </div>
          <div>
            <dt class="text-muted">
              {{ t('profile.aiToday') }}
            </dt><dd class="font-medium tabular-nums">
              {{ aiLeft }}
            </dd>
          </div>
          <div>
            <dt class="text-muted">
              {{ t('profile.explanationsToday') }}
            </dt><dd class="font-medium tabular-nums">
              {{ me?.explanations ? `${me.explanations.left} / ${me.explanations.limit}` : '—' }}
            </dd>
          </div>
          <div class="col-span-2 flex items-center justify-between gap-3 rounded-lg bg-elevated px-3 py-2.5">
            <div>
              <dt class="text-muted">
                {{ t('profile.credits') }}
              </dt><dd class="font-medium tabular-nums">
                {{ rewardCredits }} <span class="text-muted font-normal">· {{ t('profile.openPremium') }}</span>
              </dd>
            </div>
            <UButton
              to="/earn"
              :label="t('profile.earnMore')"
              icon="i-lucide-gift"
              size="sm"
              color="neutral"
              variant="outline"
            />
          </div>
        </dl>
        <template
          v-if="purchases?.length"
          #footer
        >
          <p class="text-xs font-medium text-muted mb-2">
            {{ t('profile.purchases') }}
          </p>
          <ul class="divide-y divide-default text-sm">
            <li
              v-for="o in purchases"
              :key="o.id"
              class="py-2 flex items-center gap-3"
            >
              <span class="flex-1 min-w-0 truncate">{{ o.planName }}</span>
              <span class="text-muted tabular-nums max-sm:hidden">{{ formatDate(o.paidAt || o.createdAt) }}</span>
              <span class="tabular-nums">{{ fmtUzs(o.amountUzs) }}</span>
              <UBadge
                :label="t(`orderStatus.${o.status}`)"
                :color="ORDER_STATUS[o.status].color"
                variant="subtle"
                size="sm"
              />
            </li>
          </ul>
        </template>
      </UCard>

      <UCard>
        <template #header>
          <h2 class="font-semibold">
            {{ t('profile.goals') }}
          </h2>
        </template>
        <dl class="grid grid-cols-2 gap-4 text-sm">
          <div>
            <dt class="text-muted">
              {{ t('profile.currentLevel') }}
            </dt><dd class="font-medium">
              {{ me?.currentLevel || '—' }}
            </dd>
          </div>
          <div>
            <dt class="text-muted">
              {{ t('plan.target') }}
            </dt><dd class="font-medium">
              {{ me?.exam === 'IELTS' ? (me?.targetBand != null ? `${t('result.band')} ${fmtBand(me.targetBand)}` : '—') : me?.targetLevel || (me?.targetScore != null ? `${me.targetScore} / 75` : '—') }}
            </dd>
          </div>
          <div>
            <dt class="text-muted">
              {{ t('profile.learningFor') }}
            </dt><dd class="font-medium">
              {{ me?.learningDuration ? t(`profile.duration.${me.learningDuration}`) : '—' }}
            </dd>
          </div>
          <div>
            <dt class="text-muted">
              {{ t('profile.sections') }}
            </dt><dd class="font-medium">
              {{ data?.total ?? 0 }}
            </dd>
          </div>
        </dl>
      </UCard>

      <UCard v-if="me?.email || me?.telegram || telegram.available.value || googleAvailable">
        <template #header>
          <h2 class="font-semibold">
            {{ t('profile.signIn') }}
          </h2>
        </template>
        <ul class="flex flex-col gap-3 text-sm">
          <li
            v-if="me?.email || googleAvailable"
            class="flex items-center gap-3"
          >
            <UIcon
              name="i-logos-google-icon"
              class="size-5 shrink-0"
            />
            <span class="flex-1 min-w-0 truncate">Google<template v-if="me?.email"> · {{ me.email }}</template></span>
            <UButton
              v-if="!me?.email"
              :label="t('profile.connect')"
              size="sm"
              color="neutral"
              variant="outline"
              @click="connectGoogle()"
            />
          </li>
          <li
            v-if="me?.telegram || telegram.available.value"
            class="flex items-center gap-3"
          >
            <UIcon
              name="i-logos-telegram"
              class="size-5 shrink-0"
            />
            <span class="flex-1 min-w-0 truncate">
              Telegram<template v-if="me?.telegram"> · {{ me.telegramUsername ? `@${me.telegramUsername}` : t('profile.connected') }}</template>
            </span>
            <UButton
              v-if="!me?.telegram"
              :label="t('profile.connect')"
              size="sm"
              color="neutral"
              variant="outline"
              :loading="telegram.busy.value"
              @click="connectTelegram"
            />
          </li>
        </ul>
        <p
          v-if="telegram.error.value"
          class="mt-3 text-sm text-error"
        >
          {{ telegram.error.value }}
        </p>
      </UCard>

      <ClassCodes />

      <!-- On a phone: settings, staff pages and logging out, which the sidebar holds elsewhere -->
      <div class="lg:hidden flex flex-col gap-4">
        <TelegramNotifySettings />
        <EmailNotifySettings />

        <UCard :ui="{ body: 'p-0 sm:p-0' }">
          <div class="divide-y divide-default">
            <NuxtLink
              v-for="l in accountLinks"
              :key="l.to"
              :to="l.to"
              class="flex items-center gap-3 px-4 py-3.5 active:bg-elevated"
            >
              <UIcon
                :name="l.icon"
                class="size-5 text-muted shrink-0"
              />
              <span class="flex-1 min-w-0">
                <span class="block font-medium text-highlighted">{{ l.label }}</span>
                <span
                  v-if="l.description"
                  class="block text-xs text-muted"
                >{{ l.description }}</span>
              </span>
              <UBadge
                v-if="l.to === '/earn' && rewardCredits"
                :label="String(rewardCredits)"
                color="primary"
                variant="subtle"
                size="sm"
              />
              <UIcon
                name="i-lucide-chevron-right"
                class="size-4 text-dimmed"
              />
            </NuxtLink>
            <div class="flex items-center gap-3 px-4 py-2.5">
              <UIcon
                name="i-lucide-languages"
                class="size-5 text-muted shrink-0"
              />
              <span class="flex-1 font-medium text-highlighted">{{ t('lang.label') }}</span>
              <LanguageSwitcher />
            </div>
            <label class="flex items-center gap-3 px-4 py-3.5">
              <UIcon
                :name="dark ? 'i-lucide-moon' : 'i-lucide-sun'"
                class="size-5 text-muted shrink-0"
              />
              <span class="flex-1 font-medium text-highlighted">{{ t('nav.darkMode') }}</span>
              <USwitch
                v-model="dark"
                :aria-label="t('nav.darkMode')"
              />
            </label>
          </div>
        </UCard>

        <UButton
          :label="t('nav.logOut')"
          icon="i-lucide-log-out"
          color="error"
          variant="soft"
          size="lg"
          block
          @click="logout"
        />
      </div>
    </div>
  </AppPage>
</template>
