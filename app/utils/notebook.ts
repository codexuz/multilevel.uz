import type { ComputedRef, InjectionKey, Ref } from 'vue'

/**
 * Bookmarks into the mistakes notebook from a result's review (components/result/Review.vue): only
 * on the student's own results. Each question group shows a save button when this is provided.
 */
export interface NotebookSaver {
  saved: Ref<Set<string>>
  toggle: (groupId: string) => Promise<void>
}
export const NOTEBOOK_SAVER: InjectionKey<ComputedRef<NotebookSaver | null>> = Symbol('notebook-saver')

/** Provides the bookmarks for these groups, when the result is the viewer's own. */
export function provideNotebookSaver(groupIds: Ref<string[]>, own: Ref<boolean>) {
  const saved = ref(new Set<string>())
  const toast = useToast()
  const { t } = useI18n()
  watch([groupIds, own], async ([ids, mine]) => {
    if (!mine || !ids.length || import.meta.server) return
    const res = await $fetch<{ saved: string[] }>('/api/me/mistakes/saved', { method: 'POST', body: { groupIds: ids } }).catch(() => null)
    if (res) saved.value = new Set([...saved.value, ...res.saved])
  }, { immediate: true })
  async function toggle(groupId: string) {
    const on = !saved.value.has(groupId)
    try {
      await $fetch(`/api/me/mistakes/${groupId}/save`, { method: 'POST', body: { saved: on } })
      const next = new Set(saved.value)
      if (on) next.add(groupId)
      else next.delete(groupId)
      saved.value = next
      toast.add({ title: on ? t('mistakes.savedToast') : t('mistakes.unsavedToast'), color: 'neutral', actions: on ? [{ label: t('mistakes.openNotebook'), to: '/mistakes' }] : undefined })
    } catch (e) {
      toast.add({ title: errorMessage(e), color: 'error' })
    }
  }
  const saver: NotebookSaver = { saved, toggle }
  provide(NOTEBOOK_SAVER, computed(() => (own.value ? saver : null)))
  return saver
}
