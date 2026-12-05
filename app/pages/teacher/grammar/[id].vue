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
  <div
    v-if="topic"
    class="px-3 sm:px-5 py-4"
  >
    <AuthoringGrammarStudio
      :topic="topic"
      @refresh="refresh()"
      @replace="topic = $event"
    />
  </div>
</template>
