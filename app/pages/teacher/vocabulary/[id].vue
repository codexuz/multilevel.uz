<script setup lang="ts">
import type { VocabCard, VocabDeck } from '~/utils/vocab'

/** A vocabulary deck, written in the authoring studio (components/authoring/DeckStudio.vue). */
definePageMeta({ middleware: 'teacher', layout: 'teacher' })
const { t } = useI18n()
const route = useRoute()
const id = computed(() => String(route.params.id))

interface FullDeck extends VocabDeck { cards: VocabCard[] }
const { data: deck, refresh, error } = await useFetch<FullDeck>(() => `/api/vocab/decks/${id.value}`)
if (error.value) throw createError({ statusCode: 404, message: t('vocab.notFound'), fatal: true })
const { data: meta } = await useFetch<{ categories: string[] }>('/api/vocab/decks', { default: () => ({ categories: [] }), transform: r => ({ categories: r.categories }) })
useSeoMeta({ title: () => deck.value?.title ?? t('vocab.title'), robots: 'noindex' })
const categories = computed(() => [...new Set([...meta.value.categories, ...(deck.value?.category ? [deck.value.category] : [])])])
</script>

<template>
  <div
    v-if="deck"
    class="px-3 sm:px-5 py-4"
  >
    <AuthoringDeckStudio
      :deck="deck"
      :categories="categories"
      @refresh="refresh()"
    />
  </div>
</template>
