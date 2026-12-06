<script setup lang="ts">
import type { NavigationMenuItem } from '@nuxt/ui'

// The Teacher panel: a teacher's classes, online classes, courses, tests, results and students.
provide(PANEL_LAYOUT, 'teacher')
const { t } = useI18n()
const route = useRoute()
const { me } = useMe()
const inLibrary = computed(() => /^\/teacher\/(library|vocabulary|grammar)(\/|$)/.test(route.path))

const navItems = computed<NavigationMenuItem[]>(() => [
  { label: t('panel.dashboard'), icon: 'i-lucide-layout-dashboard', to: '/teacher' },
  { label: t('discover.nav'), icon: 'i-lucide-compass', to: '/discover' },
  { label: t('panel.myClasses'), icon: 'i-lucide-users', to: '/classes' },
  { label: t('nav.online'), icon: 'i-lucide-video', to: '/teacher/classes' },
  { label: t('nav.courses'), icon: 'i-lucide-graduation-cap', to: '/teacher/courses' },
  { label: t('authoring.library'), icon: 'i-lucide-library-big', to: '/teacher/library', active: inLibrary.value },
  { label: t('tasks.nav'), icon: 'i-lucide-clipboard-pen-line', to: '/teacher/tasks' },
  {
    label: t('panel.tests'),
    icon: 'i-lucide-clipboard-list',
    children: [
      { label: t('panel.myTests'), to: '/builder' },
      { label: t('panel.testLibrary'), to: '/tests' },
      { label: t('panel.mockSessions'), to: '/mocks' },
      ...(me.value?.speakingMocks ? [{ label: t('speakingMock.nav'), to: '/teacher/speaking-mock' }] : []),
      { label: t('panel.marking'), to: '/marking' }
    ]
  },
  { label: t('panel.results'), icon: 'i-lucide-chart-column', to: '/teacher/results' },
  { label: t('panel.students'), icon: 'i-lucide-user-round', to: '/teacher/students' },
  { label: t('panel.resources'), icon: 'i-lucide-folder-open', to: '/teacher/resources' }
])
</script>

<template>
  <PanelShell
    kind="teacher"
    :panel-label="t('panel.teacher')"
    home-to="/teacher"
    :nav-items="navItems"
  >
    <slot />
  </PanelShell>
</template>
