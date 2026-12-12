<script setup lang="ts">
import type { DropdownMenuItem, NavigationMenuItem } from '@nuxt/ui'

// The student app: tests, live mocks, courses, results, words. Teachers and admins have panels of their
// own (layouts/teacher.vue, layouts/admin.vue) and never see this one. Online classes show once the
// student is in a class; test packs are a tab of /tests.
const { me, loggedIn, rewardCredits } = useMe()
const { live } = useLiveMock()
const { t } = useI18n()
const { locale, languages, choose } = useLanguage()
const colorMode = useColorMode()
const route = useRoute()

const hasGroup = computed(() => (me.value?.classes?.length ?? 0) > 0)

const mainNav = computed<NavigationMenuItem[]>(() => [
  ...(loggedIn.value ? [{ label: t('nav.dashboard'), icon: 'i-lucide-layout-dashboard', to: '/dashboard' }] : []),
  { label: t('nav.tests'), icon: 'i-lucide-clipboard-list', to: '/tests' },
  { label: t('nav.live'), icon: 'i-lucide-trophy', to: '/live', badge: live.value ? { label: t('nav.liveBadge'), color: 'error' as const, variant: 'subtle' as const, size: 'sm' as const } : undefined },
  ...(loggedIn.value ? [{ label: t('arena.nav'), icon: 'i-lucide-audio-lines', to: '/speaking' }] : []),
  { label: t('nav.courses'), icon: 'i-lucide-graduation-cap', to: '/courses' },
  { label: t('discover.nav'), icon: 'i-lucide-sparkles', to: '/discover' },
  { label: t('predictions.nav'), icon: 'i-lucide-crown', to: '/predictions', badge: { label: 'Premium', color: 'warning' as const, variant: 'subtle' as const, size: 'sm' as const } },
  ...(loggedIn.value ? [{ label: t('nav.groups'), icon: 'i-lucide-users', to: '/groups' }] : []),
  ...(loggedIn.value ? [{ label: t('nav.results'), icon: 'i-lucide-chart-column', to: '/results' }, { label: t('mistakes.nav'), icon: 'i-lucide-notebook-pen', to: '/mistakes' }, { label: t('tutor.nav'), icon: 'i-lucide-sparkles', to: '/tutor' }, { label: t('nav.words'), icon: 'i-lucide-book-open-text', to: '/words' }] : []),
  ...(loggedIn.value && hasGroup.value ? [{ label: t('nav.online'), icon: 'i-lucide-video', to: '/online' }] : []),
  { label: t('nav.earn'), icon: 'i-lucide-gift', to: '/earn', badge: rewardCredits.value ? { label: String(rewardCredits.value), color: 'primary' as const, variant: 'subtle' as const, size: 'sm' as const } : undefined }
])

const nearestTo = computed(() => mainNav.value
  .map(i => String(i.to))
  .filter(to => route.path === to || (to !== '/' && route.path.startsWith(`${to}/`)))
  .sort((a, b) => b.length - a.length)[0])
const mark = (items: NavigationMenuItem[]) => items.map((i) => {
  if (i.children?.length) {
    const children = i.children.map(c => ({ ...c, active: typeof c.to === 'string' && route.path === c.to }))
    const anyActive = children.some(c => c.active)
    return { ...i, defaultOpen: anyActive || i.defaultOpen, active: anyActive, children }
  }
  return { ...i, active: String(i.to) === nearestTo.value || route.path === String(i.to) }
})

const supportItem = computed<NavigationMenuItem>(() => ({
  label: t('nav.support'),
  icon: 'i-lucide-life-buoy',
  children: [
    { label: t('nav.reportFeedback'), icon: 'i-lucide-message-square-warning', to: '/support' },
    { label: t('nav.telegramSupport'), icon: 'i-simple-icons-telegram', to: 'https://t.me/javlon_developer', target: '_blank' }
  ]
}))

const bottomLinks = computed<NavigationMenuItem[]>(() => [
  supportItem.value,
  ...(loggedIn.value
    ? [{ label: t('nav.profile'), icon: 'i-lucide-user', to: '/profile' }, { label: t('nav.settings'), icon: 'i-lucide-settings', to: '/settings' }]
    : [])
])

// Phone bottom tab bar: focused strictly on learner flows.
const tabBar = computed(() => [
  ...(loggedIn.value ? [{ label: t('nav.dashboard'), icon: 'i-lucide-layout-dashboard', to: '/dashboard' }] : []),
  { label: t('nav.tests'), icon: 'i-lucide-clipboard-list', to: '/tests' },
  ...(loggedIn.value ? [{ label: t('discover.nav'), icon: 'i-lucide-sparkles', to: '/discover' }] : [{ label: t('nav.courses'), icon: 'i-lucide-graduation-cap', to: '/courses' }]),
  ...(loggedIn.value
    ? [{ label: t('nav.resultsShort'), icon: 'i-lucide-chart-column', to: '/results' }]
    : [{ label: t('nav.signIn'), icon: 'i-lucide-log-in', to: `/login?next=${encodeURIComponent(route.fullPath)}` }])
])
const tabActive = (to: string) => (to === '/' ? route.path === '/' : route.path === to.split('?')[0] || route.path.startsWith(`${to}/`))
// Phones: "More" (a bottom sheet) holds the other pages; it is lit on any page the tabs do not cover.
const moreOpen = ref(false)
const moreActive = computed(() => moreOpen.value || !tabBar.value.some(tab => tabActive(tab.to)))

const displayName = computed(() => me.value?.name || accountHandle(me.value) || t('nav.account'))

async function logout() {
  await $fetch('/api/auth/logout', { method: 'POST' }).catch(() => {})
  reloadNuxtApp({ path: '/' })
}

const userMenu = computed<DropdownMenuItem[][]>(() => [
  [{ type: 'label', label: displayName.value, avatar: { src: me.value?.avatarUrl ?? undefined, alt: displayName.value }, description: accountHandle(me.value) }],
  [
    { label: t('nav.profile'), icon: 'i-lucide-user', to: '/profile' },
    { label: t('nav.settings'), icon: 'i-lucide-settings', to: '/settings' },
    {
      label: t('lang.label'),
      icon: 'i-lucide-languages',
      children: languages.value.map(l => ({ label: l.name, type: 'checkbox' as const, checked: locale.value === l.code, onUpdateChecked: () => choose(l.code) }))
    },
    {
      label: colorMode.value === 'dark' ? t('nav.lightMode') : t('nav.darkMode'),
      icon: colorMode.value === 'dark' ? 'i-lucide-sun' : 'i-lucide-moon',
      onSelect: (e: Event) => {
        e.preventDefault()
        colorMode.preference = colorMode.value === 'dark' ? 'light' : 'dark'
      }
    }
  ],
  [{ label: t('nav.logOut'), icon: 'i-lucide-log-out', color: 'error', onSelect: () => logout() }]
])
</script>

<template>
  <UDashboardGroup
    unit="rem"
    storage="local"
  >
    <UDashboardSidebar
      id="main"
      collapsible
      resizable
      :default-size="15"
      :min-size="12"
      :max-size="20"
      :ui="{ footer: 'border-t border-default' }"
    >
      <template #header="{ collapsed }">
        <AppLogo
          :collapsed="collapsed"
          :to="loggedIn ? '/dashboard' : '/tests'"
        />
      </template>

      <template #default="{ collapsed }">
        <UNavigationMenu
          :collapsed="collapsed"
          :items="mark(mainNav)"
          orientation="vertical"
          tooltip
          popover
        />

        <UNavigationMenu
          :collapsed="collapsed"
          :items="mark(bottomLinks)"
          orientation="vertical"
          tooltip
          popover
          class="mt-auto"
        />
      </template>

      <template #footer="{ collapsed }">
        <UDropdownMenu
          v-if="loggedIn"
          :items="userMenu"
          :content="{ align: 'center', collisionPadding: 12 }"
          :ui="{ content: collapsed ? 'w-48' : 'w-(--reka-dropdown-menu-trigger-width)' }"
        >
          <UButton
            :avatar="{ src: me?.avatarUrl ?? undefined, alt: displayName }"
            :label="collapsed ? undefined : displayName"
            :trailing-icon="collapsed ? undefined : 'i-lucide-chevrons-up-down'"
            color="neutral"
            variant="ghost"
            block
            :square="collapsed"
            class="data-[state=open]:bg-elevated"
          />
        </UDropdownMenu>
        <div
          v-else
          class="w-full flex flex-col gap-2"
        >
          <UButton
            :to="`/login?next=${encodeURIComponent(route.fullPath)}`"
            icon="i-lucide-log-in"
            :label="collapsed ? undefined : t('nav.signIn')"
            :square="collapsed"
            block
          />
          <div
            v-if="!collapsed"
            class="flex items-center justify-center gap-1"
          >
            <LanguageSwitcher size="xs" />
            <UColorModeButton />
          </div>
        </div>
      </template>
    </UDashboardSidebar>

    <slot />

    <ClientOnly>
      <TelegramBotPrompt />
    </ClientOnly>

    <nav
      class="lg:hidden fixed inset-x-0 bottom-0 z-40 border-t border-default bg-default/95 backdrop-blur-xl pb-safe"
      :aria-label="t('nav.main')"
    >
      <div class="mx-auto max-w-lg grid grid-flow-col auto-cols-fr">
        <NuxtLink
          v-for="tab in tabBar"
          :key="tab.label"
          :to="tab.to"
          :aria-label="tab.label"
          :title="tab.label"
          class="relative flex flex-col items-center justify-center gap-1 h-14 transition-colors"
          :class="tabActive(tab.to) ? 'text-highlighted' : 'text-dimmed hover:text-toned'"
        >
          <UIcon
            :name="tab.icon"
            class="size-6"
          />
          <span
            class="h-0.5 w-5 rounded-full transition-colors"
            :class="tabActive(tab.to) ? 'bg-inverted' : 'bg-transparent'"
          />
        </NuxtLink>
        <button
          v-if="loggedIn"
          type="button"
          :aria-label="t('nav.more')"
          :title="t('nav.more')"
          :aria-expanded="moreOpen"
          class="relative flex flex-col items-center justify-center gap-1 h-14 transition-colors cursor-pointer"
          :class="moreActive ? 'text-highlighted' : 'text-dimmed hover:text-toned'"
          data-testid="tab-more"
          @click="moreOpen = true"
        >
          <UChip
            :show="!!rewardCredits || !!live"
            color="error"
            size="sm"
          >
            <UIcon
              name="i-lucide-layout-grid"
              class="size-6"
            />
          </UChip>
          <span
            class="h-0.5 w-5 rounded-full transition-colors"
            :class="moreActive ? 'bg-inverted' : 'bg-transparent'"
          />
        </button>
      </div>
    </nav>
    <MoreSheet
      v-if="loggedIn"
      v-model:open="moreOpen"
    />
  </UDashboardGroup>
</template>
