<script setup lang="ts">
import type { EditableTopic } from '~/components/authoring/GrammarStudio.vue'

/** A grammar topic, written in the authoring studio (components/authoring/GrammarStudio.vue). */
definePageMeta({ middleware: 'teacher', layout: 'teacher' })
const { t } = useI18n()
const route = useRoute()
const id = computed(() => String(route.params.id ?? ''))
const { data: topic, refresh, error } = await useFetch<EditableTopic>(() => `/api/teacher/grammar/${id.value}`)
if (error.value) throw createError({ statusCode: 404, message: t('grammar.notFound'), fatal: true })
useSeoMeta({ title: () => topic.value?.title ?? t('grammar.teacherTitle'), robots: 'noindex' })
</script>

<template>
  <UDashboardPanel
    v-if="topic"
    id="grammar-studio"
    :ui="{ body: 'p-0 sm:p-0 lg:p-0 pb-0 lg:pb-0 gap-0 sm:gap-0 lg:overflow-hidden' }"
  >
    <template #body>
      <AuthoringGrammarStudio
        :topic="topic"
        @refresh="refresh()"
        @replace="topic = $event"
      />
    </template>
  </UDashboardPanel>
</template>
