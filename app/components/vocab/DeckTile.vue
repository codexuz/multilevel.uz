<script setup lang="ts">
/**
 * A vocabulary deck a teacher set, as one tile: My words (Decks) and a group's Vocabulary tab show
 * the same thing. The title opens the deck; Memorize and Play are the two ways to study it.
 */
defineProps<{
  deck: {
    id: string
    title: string
    topic?: string | null
    teacher?: string | null
    level?: string | null
    cards: number
    known: number
    toPlay: number
  }
}>()
const { t } = useI18n()
</script>

<template>
  <UCard
    :ui="{ body: 'p-4 sm:p-5 flex flex-col gap-3 h-full' }"
    data-testid="deck-tile"
  >
    <NuxtLink
      :to="`/words/decks/${deck.id}`"
      class="flex items-start gap-3 group"
    >
      <span class="grid place-items-center size-11 rounded-lg bg-primary/10 text-primary shrink-0">
        <UIcon
          name="i-lucide-layers"
          class="size-6"
        />
      </span>
      <div class="min-w-0 flex-1">
        <p class="font-extrabold text-highlighted truncate group-hover:text-primary transition-colors">
          {{ deck.title }}
        </p>
        <p class="text-xs text-muted truncate">
          {{ [deck.topic, deck.teacher].filter(Boolean).join(' · ') || t('words.deckKnown', { n: deck.known, total: deck.cards }) }}
        </p>
      </div>
      <UBadge
        v-if="deck.level"
        :label="deck.level"
        color="neutral"
        variant="subtle"
        size="sm"
      />
    </NuxtLink>
    <div>
      <div class="flex justify-between text-xs font-bold text-muted mb-1 tabular-nums">
        <span>{{ t('words.deckKnown', { n: deck.known, total: deck.cards }) }}</span>
        <span v-if="deck.toPlay">{{ t('words.deckToPlay', { n: deck.toPlay }, deck.toPlay) }}</span>
      </div>
      <div class="h-3 rounded-full bg-accented/70 overflow-hidden">
        <div
          class="h-full rounded-full bg-correct transition-[width] duration-500"
          :style="{ width: `${deck.cards ? Math.round(deck.known / deck.cards * 100) : 0}%` }"
        />
      </div>
    </div>
    <div class="grid grid-cols-2 gap-2 mt-auto">
      <UButton
        :to="`/words/decks/${deck.id}/learn`"
        :label="t('deckStudy.memorize')"
        icon="i-lucide-brain"
        color="neutral"
        variant="outline"
        :disabled="!deck.cards"
        class="justify-center"
      />
      <UButton
        :to="`/words/play?deck=${deck.id}`"
        :label="t('deckStudy.startPlaying')"
        icon="i-lucide-gamepad-2"
        :disabled="!deck.cards"
        class="justify-center"
      />
    </div>
  </UCard>
</template>
