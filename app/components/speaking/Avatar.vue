<script setup lang="ts">
/** A student's initials in a circle; a ring glows with their voice while they speak. */
const props = withDefaults(defineProps<{
  name: string
  initials?: string
  level?: number
  size?: 'sm' | 'md' | 'lg' | 'xl'
  dim?: boolean
}>(), { initials: undefined, level: 0, size: 'md' })

const hues = ['bg-primary/15 text-primary', 'bg-info/15 text-info', 'bg-success/15 text-success', 'bg-warning/15 text-warning', 'bg-secondary/15 text-secondary', 'bg-error/15 text-error']
const tone = computed(() => hues[[...props.name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 3) % hues.length])
const letters = computed(() => props.initials || props.name.split(/\s+/).map(p => p[0]).join('').slice(0, 2).toUpperCase())
const sizes = { sm: 'size-8 text-xs', md: 'size-11 text-sm', lg: 'size-16 text-lg', xl: 'size-24 text-2xl' }
const speaking = computed(() => props.level > 0.08)
</script>

<template>
  <span
    class="relative inline-grid place-items-center rounded-full font-bold shrink-0 transition-[box-shadow,opacity] duration-150"
    :class="[sizes[size], tone, dim ? 'opacity-50' : '']"
    :style="speaking ? { boxShadow: `0 0 0 ${2 + Math.round(level * 6)}px color-mix(in oklab, var(--ui-success) 70%, transparent)` } : undefined"
    :data-speaking="speaking || undefined"
  >
    {{ letters }}
  </span>
</template>
