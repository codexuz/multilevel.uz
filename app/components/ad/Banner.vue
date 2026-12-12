<script setup lang="ts">
/**
 * One ad as people see it: an optional picture, a heading, a line of text and a button, with an
 * "Ad" label (or "From Mockmee" for our own promotions) and a × to hide it. The admin editor
 * shows the same card as its preview.
 */
const props = defineProps<{
  ad: Pick<AdCard, 'kind' | 'title' | 'body' | 'imageUrl' | 'ctaLabel' | 'external'>
  /** Where a click goes; none in the preview. */
  href?: string
  /** No × (the admin preview). */
  noHide?: boolean
}>()
const emit = defineEmits<{ hide: [], open: [] }>()
const { t } = useI18n()

const sponsored = computed(() => props.ad.kind !== 'HOUSE')
const imageOk = ref(true)
watch(() => props.ad.imageUrl, () => (imageOk.value = true))
</script>

<template>
  <aside
    class="ad-banner @container relative rounded-xl ring ring-default bg-elevated/40 transition-colors hover:bg-elevated/70"
    :aria-label="sponsored ? t('ads.label') : t('ads.house')"
    data-testid="ad-banner"
  >
    <component
      :is="href ? 'a' : 'div'"
      :href="href"
      :target="href && ad.external ? '_blank' : undefined"
      :rel="href && ad.external ? 'sponsored nofollow noopener' : undefined"
      class="flex items-center gap-3 @md:gap-4 p-3 @md:p-3.5 pe-10 @md:pe-11 rounded-xl focus-visible:outline-2 focus-visible:outline-primary"
      data-testid="ad-link"
      @click="emit('open')"
    >
      <img
        v-if="ad.imageUrl && imageOk"
        :src="ad.imageUrl"
        alt=""
        loading="lazy"
        class="size-16 @md:size-20 shrink-0 rounded-lg object-cover bg-elevated ring ring-default"
        @error="imageOk = false"
      >
      <div class="flex-1 min-w-0">
        <p
          class="text-[11px] font-medium tracking-wide uppercase"
          :class="sponsored ? 'text-dimmed' : 'text-primary'"
          data-testid="ad-label"
        >
          {{ sponsored ? t('ads.label') : t('ads.house') }}
        </p>
        <p class="font-semibold text-highlighted leading-snug line-clamp-2 break-words">
          {{ ad.title }}
        </p>
        <p
          v-if="ad.body"
          class="text-sm text-muted leading-snug line-clamp-2 break-words mt-0.5"
        >
          {{ ad.body }}
        </p>
        <span class="@md:hidden mt-1.5 inline-flex items-center gap-1 text-sm font-medium text-primary">
          {{ ad.ctaLabel || t('ads.open') }}
          <UIcon
            :name="ad.external ? 'i-lucide-arrow-up-right' : 'i-lucide-arrow-right'"
            class="size-3.5"
          />
        </span>
      </div>
      <span class="hidden @md:inline-flex shrink-0 items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-inverted max-w-48">
        <span class="truncate">{{ ad.ctaLabel || t('ads.open') }}</span>
        <UIcon
          :name="ad.external ? 'i-lucide-arrow-up-right' : 'i-lucide-arrow-right'"
          class="size-4 shrink-0"
        />
      </span>
    </component>
    <UButton
      v-if="!noHide"
      icon="i-lucide-x"
      size="xs"
      color="neutral"
      variant="ghost"
      class="absolute top-1.5 end-1.5"
      :aria-label="t('ads.hide')"
      data-testid="ad-hide"
      @click="emit('hide')"
    />
  </aside>
</template>
