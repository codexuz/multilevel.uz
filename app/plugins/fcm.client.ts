// Syncs the current device's push token after sign-in ONLY when the user already granted browser
// notification permission (modern browsers block Notification.requestPermission() outside user gestures).
export default defineNuxtPlugin(() => {
  const { loggedIn } = useMe()
  const { syncIfGranted } = useFcm()

  watch(loggedIn, (isIn) => {
    if (isIn) void syncIfGranted()
  }, { immediate: true })
})
