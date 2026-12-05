<script setup lang="ts">
/**
 * The solid shape on an answer tile (triangle, diamond, circle, square, in that order), so a tile is
 * never told apart by its colour alone.
 */
defineProps<{ index: number }>()
</script>

<template>
  <svg
    viewBox="0 0 24 24"
    aria-hidden="true"
    fill="currentColor"
  >
    <path
      v-if="index % 4 === 0"
      d="M12 3 22 20H2z"
    />
    <path
      v-else-if="index % 4 === 1"
      d="M12 2 22 12 12 22 2 12z"
    />
    <circle
      v-else-if="index % 4 === 2"
      cx="12"
      cy="12"
      r="9.5"
    />
    <rect
      v-else
      x="3"
      y="3"
      width="18"
      height="18"
      rx="1.5"
    />
  </svg>
</template>
