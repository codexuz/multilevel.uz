/**
 * The Speaking mock answers still waiting on this device (all of the teacher's, or one mock's), sent
 * again when the page opens, when the connection comes back, and every half minute while any wait.
 * `onSaved` runs when some went through (to show them).
 */
export function useMockOutbox(mockId?: string, onSaved?: () => void) {
  const { me } = useMe()
  const pending = ref(0)
  const busy = ref(false)
  let timer: ReturnType<typeof setTimeout> | undefined

  async function flush() {
    const teacherId = me.value?.id
    if (!teacherId || import.meta.server) return
    clearTimeout(timer)
    busy.value = true
    try {
      const { saved, left } = await flushMockOutbox(teacherId, mockId)
      pending.value = left
      if (saved) onSaved?.()
    } finally {
      busy.value = false
    }
    if (pending.value) timer = setTimeout(flush, 30_000)
  }
  async function count() {
    const teacherId = me.value?.id
    if (teacherId) pending.value = (await outboxList(teacherId, mockId)).length
  }
  const onOnline = () => flush()
  onMounted(() => {
    window.addEventListener('online', onOnline)
    flush()
  })
  onBeforeUnmount(() => {
    clearTimeout(timer)
    window.removeEventListener('online', onOnline)
  })
  return { pending, busy, flush, count }
}
