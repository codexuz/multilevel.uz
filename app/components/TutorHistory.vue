<script setup lang="ts">
/** The tutor's past chats (pages/tutor.vue): open one, or delete it. */
defineProps<{ chats: { id: string, title: string, updatedAt: string }[], current: string | null }>()
const emit = defineEmits<{ open: [id: string], remove: [id: string] }>()
const { t } = useI18n()
</script>

<template>
  <p
    v-if="!chats.length"
    class="px-2 py-3 text-sm text-muted"
  >
    {{ t('tutor.noHistory') }}
  </p>
  <ul
    v-else
    class="flex flex-col gap-0.5"
  >
    <li
      v-for="c in chats"
      :key="c.id"
      class="group relative"
    >
      <button
        type="button"
        class="w-full text-start rounded-lg ps-3 pe-9 py-2 text-sm transition focus-visible:outline-2 focus-visible:outline-primary"
        :class="c.id === current ? 'bg-primary/10 text-primary font-medium' : 'text-toned hover:bg-elevated'"
        @click="emit('open', c.id)"
      >
        <span class="block truncate">{{ c.title }}</span>
        <ClientOnly><span class="block text-xs text-dimmed font-normal">{{ relativeTime(c.updatedAt) }}</span></ClientOnly>
      </button>
      <UButton
        icon="i-lucide-trash-2"
        size="xs"
        color="neutral"
        variant="ghost"
        class="absolute end-1.5 top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 max-lg:opacity-100"
        :aria-label="t('tutor.deleteChat')"
        @click="emit('remove', c.id)"
      />
    </li>
  </ul>
</template>
