<script setup lang="ts">
/**
 * A picture a teacher sets on their content (a cover, a background, a card's or an answer's picture):
 * empty, it offers to add one from the media picker; set, it shows it with Change and Remove.
 */
const model = defineModel<string | null | undefined>({ default: null })
const props = withDefaults(defineProps<{
  label: string
  /** The media picker's first search. */
  suggest?: string | null
  shape?: 'wide' | 'square'
  /** A small square button (answer tiles, card corners) instead of a full slot. */
  compact?: boolean
  /** The label is said to screen readers only (the slot sits where its purpose is plain). */
  hideLabel?: boolean
  disabled?: boolean
}>(), { shape: 'wide', suggest: null })
const { t } = useI18n()
const open = ref(false)
const ratio = computed(() => props.shape === 'square' ? 'aspect-square' : 'aspect-[16/9]')
</script>

<template>
  <div>
    <!-- Compact: a thumbnail-sized button for tight spots -->
    <div
      v-if="compact"
      class="relative group/slot"
    >
      <button
        type="button"
        class="grid place-items-center size-12 rounded-lg overflow-hidden border-2 border-dashed transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50"
        :class="model ? 'border-transparent' : 'border-slate-300 text-slate-400 hover:border-slate-500 hover:text-slate-600'"
        :aria-label="model ? t('authoring.media.change', { what: label }) : t('authoring.media.add', { what: label })"
        :disabled="disabled"
        @click="open = true"
      >
        <img
          v-if="model"
          :src="model"
          alt=""
          class="size-full object-cover"
        >
        <UIcon
          v-else
          name="i-lucide-image-plus"
          class="size-5"
        />
      </button>
      <button
        v-if="model && !disabled"
        type="button"
        class="absolute -top-1.5 -end-1.5 grid place-items-center size-5 rounded-full bg-slate-900 text-white opacity-0 group-hover/slot:opacity-100 focus-visible:opacity-100 transition-opacity cursor-pointer"
        :aria-label="t('authoring.media.remove', { what: label })"
        @click="model = null"
      >
        <UIcon
          name="i-lucide-x"
          class="size-3"
        />
      </button>
    </div>

    <!-- Full slot -->
    <div
      v-else
      class="flex flex-col gap-1.5"
    >
      <span
        class="text-sm font-medium text-default"
        :class="hideLabel && 'sr-only'"
      >{{ label }}</span>
      <div
        v-if="model"
        class="relative overflow-hidden rounded-lg ring-1 ring-default bg-elevated"
        :class="ratio"
      >
        <img
          :src="model"
          alt=""
          class="size-full object-cover"
        >
        <div
          v-if="!disabled"
          class="absolute inset-x-0 bottom-0 flex justify-end gap-1.5 p-2 bg-gradient-to-t from-slate-950/70 to-transparent"
        >
          <UButton
            :label="t('authoring.media.changeShort')"
            icon="i-lucide-replace"
            size="xs"
            color="neutral"
            @click="open = true"
          />
          <UButton
            icon="i-lucide-trash-2"
            size="xs"
            color="neutral"
            :aria-label="t('authoring.media.remove', { what: label })"
            @click="model = null"
          />
        </div>
      </div>
      <button
        v-else
        type="button"
        class="flex flex-col items-center justify-center gap-1.5 rounded-lg border-2 border-dashed border-accented text-muted transition-colors hover:border-primary hover:text-primary hover:bg-primary/5 cursor-pointer focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50"
        :class="ratio"
        :disabled="disabled"
        @click="open = true"
      >
        <UIcon
          name="i-lucide-image-plus"
          class="size-6"
        />
        <span class="text-sm font-bold">{{ t('authoring.media.addShort') }}</span>
      </button>
    </div>

    <AuthoringMediaPicker
      v-model:open="open"
      :title="label"
      :suggest="suggest"
      :shape="shape"
      @pick="model = $event"
    />
  </div>
</template>
