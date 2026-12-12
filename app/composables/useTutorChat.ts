/**
 * One conversation with Mee, the AI tutor: its messages, sending with the answer streaming in, the
 * chat history and today's allowance. Used by the tutor's page and by the floating widget on
 * practice papers (components/TutorWidget.vue), each with its own conversation.
 */
export interface TutorChatRow { id: string, title: string, updatedAt: string }
export interface TutorUsage { used: number, limit: number, left: number, premium: boolean, enabled: boolean }
export interface TutorMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  context?: { kind: 'QUESTION' | 'PRACTICE', label: string } | null
  pending?: boolean
}
export interface TutorPractice {
  slug: string
  skill: string
  partNumber?: number | null
  answers?: Record<string, string> | null
  essays?: Record<string, string> | null
}

export function useTutorChat(opts: {
  /** A notebook question to talk about, until the first message about it is sent. */
  groupId?: Ref<string | null>
  /** The practice paper open now: sent with every message, so Mee always sees the learner's latest work. */
  practice?: () => TutorPractice | null
  /** Its label on the learner's messages. */
  contextLabel?: () => string | null
  onChat?: (id: string | null) => void
} = {}) {
  const { t, locale } = useI18n()
  const toast = useToast()

  const chats = ref<TutorChatRow[]>([])
  const usage = ref<TutorUsage | null>(null)
  const chatId = ref<string | null>(null)
  const messages = ref<TutorMessage[]>([])
  const loadingChat = ref(false)
  const sending = ref(false)
  const scroller = ref<HTMLElement>()

  async function refreshHome() {
    try {
      const res = await $fetch<{ chats: TutorChatRow[], usage: TutorUsage }>('/api/tutor')
      chats.value = res.chats
      usage.value = res.usage
    } catch { /* the page still works without the list */ }
  }

  async function scrollDown(smooth = false) {
    await nextTick()
    scroller.value?.scrollTo({ top: scroller.value.scrollHeight, behavior: smooth ? 'smooth' : 'auto' })
  }

  async function openChat(id: string | null) {
    chatId.value = id
    opts.onChat?.(id)
    if (!id) {
      messages.value = []
      return
    }
    loadingChat.value = true
    try {
      const res = await $fetch<{ messages: TutorMessage[] }>(`/api/tutor/${id}`)
      messages.value = res.messages
      if (opts.groupId) opts.groupId.value = null
      await scrollDown()
    } catch (e) {
      toast.add({ title: errorMessage(e), color: 'error' })
    } finally {
      loadingChat.value = false
    }
  }

  async function removeChat(id: string) {
    try {
      await $fetch(`/api/tutor/${id}`, { method: 'DELETE' })
      if (chatId.value === id) await openChat(null)
      await refreshHome()
    } catch (e) {
      toast.add({ title: errorMessage(e), color: 'error' })
    }
  }

  const left = computed(() => usage.value?.left ?? 0)
  const blocked = computed(() => !!usage.value && (!usage.value.enabled || left.value < 1))

  async function send(text: string) {
    const content = text.trim()
    if (!content || sending.value || blocked.value) return false
    sending.value = true
    const about = opts.groupId?.value ?? null
    const practice = opts.practice?.() ?? null
    const label = opts.contextLabel?.() ?? null
    messages.value.push({ id: `u${Date.now()}`, role: 'user', content, context: label && (about || practice) ? { kind: about ? 'QUESTION' : 'PRACTICE', label } : null })
    const reply = reactive<TutorMessage>({ id: `a${Date.now()}`, role: 'assistant', content: '', pending: true })
    messages.value.push(reply)
    scrollDown(true)
    try {
      const res = await fetch('/api/tutor/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ chatId: chatId.value, content, groupId: about, practice, locale: locale.value })
      })
      if (!res.ok || !res.body) {
        const err = await res.json().catch(() => null)
        throw new Error(err?.message || t('tutor.failed'))
      }
      const newId = res.headers.get('X-Chat-Id')
      const leftNow = Number(res.headers.get('X-Tutor-Left'))
      if (usage.value && Number.isFinite(leftNow)) usage.value.left = leftNow
      if (newId && newId !== chatId.value) {
        chatId.value = newId
        opts.onChat?.(newId)
      }
      if (opts.groupId) opts.groupId.value = null
      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        reply.content += decoder.decode(value, { stream: true })
        reply.pending = false
        const el = scroller.value
        if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 160) scrollDown()
      }
      refreshHome()
      return true
    } catch (e) {
      messages.value = messages.value.filter(m => m !== reply)
      toast.add({ title: e instanceof Error ? e.message : t('tutor.failed'), color: 'error' })
      return false
    } finally {
      reply.pending = false
      sending.value = false
    }
  }

  /** Where the messages scroll (TutorChat hands its list over). */
  const setScroller = (el: HTMLElement | undefined) => { scroller.value = el }

  return { chats, usage, chatId, messages, loadingChat, sending, setScroller, left, blocked, refreshHome, openChat, removeChat, send, scrollDown }
}

export type TutorChat = ReturnType<typeof useTutorChat>
