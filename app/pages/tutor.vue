<script setup lang="ts">
import type { TutorStarter } from '#shared/utils/tutor'

/**
 * Mee, the AI tutor: ask anything about IELTS or the Multilevel exam, have a notebook mistake
 * explained (?group=…), or be quizzed one question at a time. Answers stream in as they are written.
 */
const { t, locale } = useI18n()
const route = useRoute()
const router = useRouter()
const toast = useToast()
useSeoMeta({ title: () => t('tutor.title'), robots: 'noindex' })

interface ChatRow { id: string, title: string, updatedAt: string }
interface Usage { used: number, limit: number, left: number, premium: boolean, enabled: boolean }
interface Message { id: string, role: 'user' | 'assistant', content: string, context?: { kind: 'QUESTION', groupId: string, label: string } | null, pending?: boolean }

const { data: home, refresh: refreshHome } = await useFetch<{ chats: ChatRow[], usage: Usage }>('/api/tutor')
const chatId = ref<string | null>(typeof route.query.chat === 'string' ? route.query.chat : null)
const messages = ref<Message[]>([])
const loadingChat = ref(false)
const historyOpen = ref(false)

/** A notebook question to talk about, until the first message about it is sent. */
const groupId = ref<string | null>(typeof route.query.group === 'string' ? route.query.group : null)
const { data: question } = await useFetch<{ part: { skill: string, partNumber: number, title: string | null }, group: { from: number | null, to: number | null } } | null>(
  () => (groupId.value ? `/api/me/mistakes/${groupId.value}` : ''), { immediate: !!groupId.value, default: () => null, watch: [groupId] })
const questionLabel = computed(() => question.value && groupId.value
  ? `${skillLabel(question.value.part.skill)} ${t('part.part', { n: question.value.part.partNumber })} · ${t('mistakes.questions', { range: `${question.value.group.from}–${question.value.group.to}` })}`
  : null)

async function openChat(id: string | null) {
  historyOpen.value = false
  chatId.value = id
  router.replace({ query: id ? { chat: id } : {} })
  if (!id) {
    messages.value = []
    return
  }
  loadingChat.value = true
  try {
    const res = await $fetch<{ messages: Message[] }>(`/api/tutor/${id}`)
    messages.value = res.messages
    groupId.value = null
    await scrollDown()
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
  } finally {
    loadingChat.value = false
  }
}
onMounted(() => {
  if (chatId.value) openChat(chatId.value)
})

async function removeChat(id: string) {
  try {
    await $fetch(`/api/tutor/${id}`, { method: 'DELETE' })
    if (chatId.value === id) openChat(null)
    refreshHome()
  } catch (e) {
    toast.add({ title: errorMessage(e), color: 'error' })
  }
}

const draft = ref('')
const sending = ref(false)
const scroller = ref<HTMLElement>()
async function scrollDown(smooth = false) {
  await nextTick()
  scroller.value?.scrollTo({ top: scroller.value.scrollHeight, behavior: smooth ? 'smooth' : 'auto' })
}
const left = computed(() => home.value?.usage.left ?? 0)
const blocked = computed(() => !!home.value && (!home.value.usage.enabled || left.value < 1))

async function send(text?: string) {
  const content = (text ?? draft.value).trim()
  if (!content || sending.value || blocked.value) return
  draft.value = ''
  sending.value = true
  const about = groupId.value
  messages.value.push({ id: `u${Date.now()}`, role: 'user', content, context: about && questionLabel.value ? { kind: 'QUESTION', groupId: about, label: questionLabel.value } : null })
  const reply = reactive<Message>({ id: `a${Date.now()}`, role: 'assistant', content: '', pending: true })
  messages.value.push(reply)
  scrollDown(true)
  try {
    const res = await fetch('/api/tutor/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ chatId: chatId.value, content, groupId: about, locale: locale.value })
    })
    if (!res.ok || !res.body) {
      const err = await res.json().catch(() => null)
      throw new Error(err?.message || t('tutor.failed'))
    }
    const newId = res.headers.get('X-Chat-Id')
    const leftNow = Number(res.headers.get('X-Tutor-Left'))
    if (home.value && Number.isFinite(leftNow)) home.value.usage.left = leftNow
    if (newId && newId !== chatId.value) {
      chatId.value = newId
      router.replace({ query: { chat: newId } })
    }
    groupId.value = null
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
  } catch (e) {
    messages.value = messages.value.filter(m => m !== reply)
    toast.add({ title: e instanceof Error ? e.message : t('tutor.failed'), color: 'error' })
  } finally {
    reply.pending = false
    sending.value = false
  }
}
function onKey(e: KeyboardEvent) {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault()
    send()
  }
}

const starters = computed(() => (['plan', 'quiz', 'writing', 'speaking', 'tfng', 'vocab'] as TutorStarter[]).map(key => ({
  key,
  icon: { plan: 'i-lucide-calendar-check', quiz: 'i-lucide-circle-help', writing: 'i-lucide-pen-line', speaking: 'i-lucide-mic', tfng: 'i-lucide-scale', vocab: 'i-lucide-book-a' }[key],
  label: t(`tutor.starters.${key}`),
  prompt: t(`tutor.prompts.${key}`)
})))
const questionStarters = computed(() => [t('tutor.aboutQuestion.explain'), t('tutor.aboutQuestion.similar'), t('tutor.aboutQuestion.tip')])
</script>

<template>
  <AppPage
    :title="t('tutor.title')"
    icon="i-lucide-sparkles"
    wide
  >
    <template #actions>
      <UButton
        icon="i-lucide-history"
        :label="t('tutor.history')"
        color="neutral"
        variant="ghost"
        class="lg:hidden"
        @click="historyOpen = true"
      />
      <UButton
        icon="i-lucide-square-pen"
        :label="t('tutor.newChat')"
        color="neutral"
        variant="soft"
        @click="openChat(null)"
      />
    </template>

    <div class="flex-1 min-h-0 -mx-4 -mt-4 -mb-4 sm:-mx-6 sm:-mt-6 sm:-mb-6 lg:-m-8 lg:-mb-10 flex">
      <!-- history -->
      <aside class="hidden lg:flex w-64 shrink-0 flex-col border-e border-default bg-muted/40">
        <p class="px-4 pt-4 pb-2 text-xs font-semibold text-muted">
          {{ t('tutor.history') }}
        </p>
        <nav class="flex-1 overflow-y-auto px-2 pb-3">
          <TutorHistory
            :chats="home?.chats ?? []"
            :current="chatId"
            @open="openChat"
            @remove="removeChat"
          />
        </nav>
      </aside>
      <USlideover
        v-model:open="historyOpen"
        side="left"
        :title="t('tutor.history')"
      >
        <template #body>
          <TutorHistory
            :chats="home?.chats ?? []"
            :current="chatId"
            @open="openChat"
            @remove="removeChat"
          />
        </template>
      </USlideover>

      <!-- the conversation -->
      <section class="flex-1 min-w-0 flex flex-col">
        <div
          ref="scroller"
          class="flex-1 min-h-0 overflow-y-auto"
        >
          <div class="mx-auto w-full max-w-3xl px-4 sm:px-6 py-6 flex flex-col gap-5">
            <div
              v-if="loadingChat"
              class="flex flex-col gap-3"
            >
              <USkeleton class="h-10 w-2/3 self-end rounded-2xl" />
              <USkeleton class="h-24 w-5/6 rounded-2xl" />
            </div>

            <!-- the empty screen -->
            <div
              v-else-if="!messages.length"
              class="flex flex-col items-center text-center sm:pt-10"
            >
              <MeeMascot
                :mood="groupId ? 'read' : 'wave'"
                :size="104"
                eager
              />
              <h1 class="mt-3 text-2xl sm:text-3xl font-bold text-highlighted text-balance">
                {{ groupId ? t('tutor.helloQuestion') : t('tutor.hello') }}
              </h1>
              <p class="mt-2 text-muted max-w-md text-pretty">
                {{ groupId ? t('tutor.leadQuestion') : t('tutor.lead') }}
              </p>
              <div
                v-if="groupId"
                class="mt-6 flex flex-wrap justify-center gap-2"
              >
                <UButton
                  v-for="q in questionStarters"
                  :key="q"
                  :label="q"
                  color="neutral"
                  variant="outline"
                  :disabled="blocked"
                  @click="send(q)"
                />
              </div>
              <div
                v-else
                class="mt-6 grid gap-2 grid-cols-2 w-full max-w-xl text-start"
              >
                <button
                  v-for="s in starters"
                  :key="s.key"
                  type="button"
                  class="group flex items-center sm:items-start gap-2.5 sm:gap-3 text-start rounded-xl ring ring-default bg-default px-3 sm:px-3.5 py-2.5 sm:py-3 text-sm hover:ring-primary/50 hover:bg-primary/5 transition disabled:opacity-50 disabled:pointer-events-none focus-visible:outline-2 focus-visible:outline-primary"
                  :disabled="blocked"
                  @click="send(s.prompt)"
                >
                  <span class="size-7 sm:size-8 shrink-0 rounded-lg bg-primary/10 text-primary grid place-items-center">
                    <UIcon
                      :name="s.icon!"
                      class="size-4"
                    />
                  </span>
                  <span class="min-w-0">
                    <span class="block font-medium text-highlighted leading-snug">{{ s.label }}</span>
                    <span class="max-sm:hidden block text-xs text-muted line-clamp-2 mt-0.5">{{ s.prompt }}</span>
                  </span>
                </button>
              </div>
            </div>

            <!-- messages -->
            <template v-else>
              <div
                v-for="m in messages"
                :key="m.id"
                class="flex gap-3"
                :class="m.role === 'user' ? 'justify-end' : 'justify-start'"
              >
                <MeeMascot
                  v-if="m.role === 'assistant'"
                  :mood="m.pending ? 'think' : 'happy'"
                  :size="36"
                  still
                  class="mt-0.5"
                />
                <div
                  v-if="m.role === 'user'"
                  class="max-w-[85%] flex flex-col items-end gap-1"
                >
                  <span
                    v-if="m.context"
                    class="inline-flex items-center gap-1 text-xs text-muted"
                  >
                    <UIcon
                      name="i-lucide-notebook-pen"
                      class="size-3.5"
                    />{{ m.context.label }}
                  </span>
                  <div class="rounded-2xl rounded-ee-md bg-primary text-inverted px-4 py-2.5 whitespace-pre-wrap break-words">
                    {{ m.content }}
                  </div>
                </div>
                <div
                  v-else
                  class="min-w-0 max-w-[92%] rounded-2xl rounded-es-md bg-elevated/70 ring ring-default px-4 py-3"
                >
                  <span
                    v-if="m.pending"
                    class="tutor-typing inline-flex gap-1 py-1.5"
                    :aria-label="t('tutor.typing')"
                  >
                    <span /><span /><span />
                  </span>
                  <div
                    v-else
                    class="tutor-md text-sm leading-relaxed text-default"
                    v-html="tutorMarkdown(m.content)"
                  />
                </div>
              </div>
            </template>
          </div>
        </div>

        <!-- composer -->
        <div class="shrink-0 border-t border-default bg-default">
          <div class="mx-auto w-full max-w-3xl px-4 sm:px-6 py-3">
            <div
              v-if="groupId && questionLabel"
              class="mb-2 inline-flex items-center gap-1.5 rounded-full bg-primary/10 text-primary ps-2.5 pe-1 py-0.5 text-xs font-medium"
            >
              <UIcon
                name="i-lucide-notebook-pen"
                class="size-3.5"
              />
              {{ t('tutor.about', { label: questionLabel }) }}
              <UButton
                icon="i-lucide-x"
                size="xs"
                variant="link"
                color="primary"
                class="p-0.5"
                :aria-label="t('tutor.removeQuestion')"
                @click="groupId = null"
              />
            </div>
            <div
              v-if="home && !home.usage.enabled"
              class="text-sm text-muted py-2"
            >
              {{ t('tutor.unavailable') }}
            </div>
            <div
              v-else-if="blocked"
              class="flex flex-wrap items-center gap-2 text-sm py-1"
            >
              <UIcon
                name="i-lucide-hourglass"
                class="size-4 text-warning"
              />
              <span class="text-toned">{{ home?.usage.premium ? t('tutor.limitPremium') : t('tutor.limit', { n: home?.usage.limit ?? 0 }) }}</span>
              <UButton
                v-if="!home?.usage.premium"
                to="/tests?view=packs"
                size="xs"
                variant="soft"
                :label="t('tutor.morePremium')"
              />
            </div>
            <form
              v-else
              class="flex items-end gap-2"
              @submit.prevent="send()"
            >
              <UTextarea
                v-model="draft"
                :placeholder="t('tutor.placeholder')"
                :rows="1"
                autoresize
                :maxrows="6"
                :maxlength="4000"
                class="flex-1"
                :ui="{ base: 'rounded-xl py-2.5' }"
                :aria-label="t('tutor.placeholder')"
                @keydown="onKey"
              />
              <UButton
                type="submit"
                icon="i-lucide-arrow-up"
                size="lg"
                square
                class="rounded-xl"
                :loading="sending"
                :disabled="!draft.trim()"
                :aria-label="t('tutor.send')"
              />
            </form>
            <p
              v-if="home?.usage.enabled"
              class="mt-1.5 text-[11px] text-dimmed text-center"
            >
              {{ t('tutor.left', { n: left, limit: home.usage.limit }) }} · {{ t('tutor.disclaimer') }}
            </p>
          </div>
        </div>
      </section>
    </div>
  </AppPage>
</template>

<style scoped>
.tutor-md :deep(p + p), .tutor-md :deep(p + ul), .tutor-md :deep(p + ol), .tutor-md :deep(ul + p), .tutor-md :deep(ol + p) { margin-top: .6em; }
.tutor-md :deep(ul) { list-style: disc; padding-inline-start: 1.25em; margin-top: .4em; }
.tutor-md :deep(ol) { list-style: decimal; padding-inline-start: 1.25em; margin-top: .4em; }
.tutor-md :deep(li + li) { margin-top: .25em; }
.tutor-md :deep(h4) { font-weight: 700; color: var(--ui-text-highlighted); margin-top: .8em; margin-bottom: .2em; }
.tutor-md :deep(h4:first-child) { margin-top: 0; }
.tutor-md :deep(strong) { font-weight: 650; color: var(--ui-text-highlighted); }
.tutor-md :deep(code) { font-size: .9em; padding: .1em .35em; border-radius: .35em; background: var(--ui-bg-accented); }
.tutor-md :deep(blockquote) { margin-top: .5em; padding: .4em .75em; border-radius: .5em; background: var(--ui-bg-accented); color: var(--ui-text-toned); }
.tutor-typing span { width: .45rem; height: .45rem; border-radius: 9999px; background: var(--ui-text-dimmed); animation: tutor-dot 1.2s ease-in-out infinite; }
.tutor-typing span:nth-child(2) { animation-delay: .15s; }
.tutor-typing span:nth-child(3) { animation-delay: .3s; }
@keyframes tutor-dot { 0%, 80%, 100% { opacity: .3; transform: translateY(0) } 40% { opacity: 1; transform: translateY(-3px) } }
@media (prefers-reduced-motion: reduce) { .tutor-typing span { animation: none; opacity: .6; } }
</style>
