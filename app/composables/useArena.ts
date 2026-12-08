import GuidelinesModal from '~/components/speaking/GuidelinesModal.vue'
import ReportModal from '~/components/speaking/ReportModal.vue'

/** Live Speaking's shared dialogs: the community guidelines (accepted once) and reporting a student. */
export function useArena() {
  const overlay = useOverlay()
  const guidelines = overlay.create(GuidelinesModal)
  const reportModal = overlay.create(ReportModal)
  const accepted = useState<boolean | null>('arena-guidelines', () => null)
  const toast = useToast()
  const { t } = useI18n()

  /** True once the student has accepted the guidelines (asks now if they have not). */
  async function ensureGuidelines(known?: boolean) {
    if (known !== undefined && accepted.value === null) accepted.value = known
    if (accepted.value) return true
    const ok = (await guidelines.open().result) === true
    if (ok) accepted.value = true
    return ok
  }

  async function report(user: { id: string, name: string }, where: { roomId?: string | null, entryId?: string | null }) {
    return (await reportModal.open({ userId: user.id, name: user.name, ...where }).result) === true
  }

  async function block(user: { id: string, name: string }) {
    await $fetch('/api/speaking/blocks', { method: 'POST', body: { userId: user.id } })
    toast.add({ title: t('arena.blocked', { name: user.name }), description: t('arena.blockedText'), icon: 'i-lucide-user-x' })
  }

  /** An error from the server: asks for the guidelines when that is what is missing. Returns true to retry. */
  async function handle(e: any, title: string) {
    const code = e?.data?.data?.code
    if (code === 'GUIDELINES') {
      accepted.value = false
      return ensureGuidelines()
    }
    toast.add({ title, description: code === 'BANNED' ? t('arena.bannedUntil', { when: localeDate(e.data.data.until, intlLocale(), { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) }) : e?.data?.message, color: 'error' })
    return false
  }

  return { ensureGuidelines, report, block, handle, accepted }
}
