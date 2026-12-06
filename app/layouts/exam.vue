<script setup lang="ts">
import { lastRefresh, refreshSession } from '~/services/http'

// Sitting a test (or running a Speaking mock) can take longer than the 15 minutes a sign-in lasts,
// with no other call to renew it. It is renewed here every 10 minutes, and when the page comes back
// into view (a phone that slept), so answers saved late in the exam still go through.
const { loggedIn } = useMe()
const EVERY = 10 * 60_000
let timer: ReturnType<typeof setInterval> | undefined
let opened = 0
const renew = () => {
  if (loggedIn.value && Date.now() - Math.max(lastRefresh(), opened) > EVERY - 30_000) refreshSession()
}
const onVisible = () => {
  if (document.visibilityState === 'visible') renew()
}
onMounted(() => {
  opened = Date.now()
  timer = setInterval(renew, EVERY)
  document.addEventListener('visibilitychange', onVisible)
})
onBeforeUnmount(() => {
  clearInterval(timer)
  document.removeEventListener('visibilitychange', onVisible)
})
</script>

<template>
  <UMain class="classic h-dvh min-h-0 overflow-hidden flex flex-col bg-default">
    <slot />
  </UMain>
</template>
