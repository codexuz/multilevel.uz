<script setup lang="ts">
// Decks and grammar topics now live together in the library.
definePageMeta({ middleware: 'teacher', layout: 'teacher' })
await navigateTo('/teacher/library?kind=DECK', { replace: true, redirectCode: 301 })
</script>

<template>
  <div />
</template>
