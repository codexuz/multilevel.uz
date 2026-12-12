<script setup lang="ts">
/**
 * A place for one ad. Asks the server which ad fits this person here (it keeps to the targeting and
 * the daily cap), counts a view once at least half the card has been on screen for a second, and
 * sends clicks through /api/ads/:id/click so they are counted. Shows nothing when no ad fits, and
 * an ad the person hides stays hidden on this device until tomorrow.
 */
const props = defineProps<{ placement: string }>()
const { t, locale } = useI18n()
const toast = useToast()

const HIDDEN_KEY = 'ads:hidden'
const today = () => new Date().toLocaleDateString('en-CA')
function hiddenToday(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? 'null') as { date?: string, ids?: string[] } | null
    return v?.date === today() && Array.isArray(v.ids) ? v.ids.slice(0, 20) : []
  } catch {
    return []
  }
}

const ad = ref<AdCard | null>(null)
const root = ref<HTMLElement | null>(null)
let observer: IntersectionObserver | null = null
let timer: ReturnType<typeof setTimeout> | null = null
let counted = false

function stopWatching() {
  observer?.disconnect()
  observer = null
  if (timer) clearTimeout(timer)
  timer = null
}

function countView() {
  if (counted || !ad.value) return
  counted = true
  stopWatching()
  $fetch(`/api/ads/${ad.value.id}/view`, { method: 'POST', body: { placement: props.placement, lang: locale.value } }).catch(() => {})
}

function watchSeen() {
  stopWatching()
  const el = root.value
  if (!el || counted) return
  if (typeof IntersectionObserver === 'undefined') return countView()
  observer = new IntersectionObserver((entries) => {
    const seen = entries.some(e => e.isIntersecting && e.intersectionRatio >= 0.5)
    if (seen && !timer && document.visibilityState === 'visible') timer = setTimeout(countView, 1000)
    if (!seen && timer) {
      clearTimeout(timer)
      timer = null
    }
  }, { threshold: [0, 0.5, 1] })
  observer.observe(el)
}

onMounted(async () => {
  try {
    const skip = hiddenToday().join(',')
    const res = await $fetch<{ ad: AdCard | null }>('/api/ads', { query: { placement: props.placement, lang: locale.value, ...(skip ? { skip } : {}) } })
    ad.value = res.ad
  } catch {
    ad.value = null
  }
  if (ad.value) {
    await nextTick()
    watchSeen()
  }
})
onBeforeUnmount(stopWatching)

const href = computed(() => ad.value ? `/api/ads/${ad.value.id}/click?p=${encodeURIComponent(props.placement)}` : undefined)

function hide() {
  if (!ad.value) return
  try {
    const ids = [...new Set([...hiddenToday(), ad.value.id])]
    localStorage.setItem(HIDDEN_KEY, JSON.stringify({ date: today(), ids }))
  } catch { /* private mode: hidden for this page only */ }
  stopWatching()
  ad.value = null
  toast.add({ title: t('ads.hidden'), icon: 'i-lucide-eye-off', duration: 2500 })
}
</script>

<template>
  <Transition
    enter-active-class="transition duration-300 ease-out"
    enter-from-class="opacity-0 translate-y-1"
    leave-active-class="transition duration-150 ease-in"
    leave-to-class="opacity-0"
  >
    <div
      v-if="ad"
      ref="root"
      :data-ad-placement="placement"
      data-testid="ad-slot"
    >
      <AdBanner
        :ad="ad"
        :href="href"
        @hide="hide"
      />
    </div>
  </Transition>
</template>
