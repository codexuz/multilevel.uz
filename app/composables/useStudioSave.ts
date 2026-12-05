/**
 * What the authoring studio's top bar says about saving (Saving…, Saved, Not saved): each save runs
 * through `run`, and a failed one also shows a toast with the server's reason.
 */
export function useStudioSave() {
  const { t } = useI18n()
  const toast = useToast()
  const state = ref<'idle' | 'saving' | 'saved' | 'error'>('idle')
  let busy = 0
  async function run<T>(fn: () => Promise<T>): Promise<T | undefined> {
    busy++
    state.value = 'saving'
    try {
      const r = await fn()
      if (--busy === 0) state.value = 'saved'
      return r
    } catch (e) {
      busy = Math.max(0, busy - 1)
      state.value = 'error'
      toast.add({ title: t('common.notSaved'), description: errorMessage(e), color: 'error' })
      return undefined
    }
  }
  return { state, run }
}
