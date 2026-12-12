<script setup lang="ts">
/**
 * Mee, the AI tutor, full screen with a layout of its own: past chats on the left, the conversation
 * in the middle. Ask anything about IELTS or the Multilevel exam, have a notebook mistake explained
 * (?group=…), or be quizzed one question at a time. Answers stream in as they are written.
 */
definePageMeta({ layout: false })

const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const { me } = useMe()
useSeoMeta({ title: () => t('tutor.title'), robots: 'noindex' })

/** A notebook question to talk about, until the first message about it is sent. */
const groupId = ref<string | null>(typeof route.query.group === 'string' ? route.query.group : null)
const { data: question } = await useFetch<{ part: { skill: string, partNumber: number }, group: { from: number | null, to: number | null } } | null>(
  () => (groupId.value ? `/api/me/mistakes/${groupId.value}` : ''), { immediate: !!groupId.value, default: () => null, watch: [groupId] })
const questionLabel = computed(() => question.value && groupId.value
  ? `${skillLabel(question.value.part.skill)} ${t('part.part', { n: question.value.part.partNumber })} · ${t('mistakes.questions', { range: `${question.value.group.from}–${question.value.group.to}` })}`
  : null)

const chat = useTutorChat({
  groupId,
  contextLabel: () => questionLabel.value,
  onChat: id => router.replace({ query: id ? { chat: id } : {} })
})
const historyOpen = ref(false)
onMounted(async () => {
  await chat.refreshHome()
  if (typeof route.query.chat === 'string') chat.openChat(route.query.chat)
})
function open(id: string | null) {
  historyOpen.value = false
  chat.openChat(id)
}
const title = computed(() => chat.chats.value.find(c => c.id === chat.chatId.value)?.title ?? t('tutor.title'))

const STARTER_ICON: Record<string, string> = { plan: 'i-lucide-calendar-check', quiz: 'i-lucide-circle-help', writing: 'i-lucide-pen-line', speaking: 'i-lucide-mic', tfng: 'i-lucide-scale', vocab: 'i-lucide-book-a' }
const starters = computed(() => Object.keys(STARTER_ICON).map(key => ({ key, icon: STARTER_ICON[key], label: t(`tutor.starters.${key}`), prompt: t(`tutor.prompts.${key}`) })))
const questionStarters = computed(() => ['explain', 'similar', 'tip'].map(key => ({ key, label: t(`tutor.aboutQuestion.${key}`), prompt: t(`tutor.aboutQuestion.${key}`) })))
const firstName = computed(() => me.value?.name?.split(' ')[0])
</script>

<template>
  <div class="h-dvh flex bg-default text-default">
    <!-- chats -->
    <aside class="hidden lg:flex w-72 shrink-0 flex-col border-e border-default bg-elevated/40">
      <div class="h-16 shrink-0 flex items-center px-4">
        <NuxtLink
          to="/dashboard"
          class="flex items-center gap-2.5 min-w-0 rounded-lg focus-visible:outline-2 focus-visible:outline-primary"
        >
          <MeeMascot
            mood="happy"
            :size="36"
            still
          />
          <span class="min-w-0">
            <span class="block font-bold text-highlighted leading-tight">Mee</span>
            <span class="block text-xs text-muted">{{ t('tutor.title') }}</span>
          </span>
        </NuxtLink>
      </div>
      <div class="px-3">
        <UButton
          icon="i-lucide-square-pen"
          :label="t('tutor.newChat')"
          color="neutral"
          variant="outline"
          block
          class="justify-start"
          @click="open(null)"
        />
        <UButton
          to="/tutor/talk"
          icon="i-lucide-audio-lines"
          :label="t('talk.nav')"
          color="primary"
          variant="soft"
          block
          class="justify-start mt-2"
          data-testid="tutor-talk"
        />
      </div>
      <p class="px-5 pt-5 pb-2 text-xs font-semibold text-muted">
        {{ t('tutor.history') }}
      </p>
      <nav class="flex-1 min-h-0 overflow-y-auto px-2 pb-3">
        <TutorHistory
          :chats="chat.chats.value"
          :current="chat.chatId.value"
          @open="open"
          @remove="chat.removeChat"
        />
      </nav>
      <div class="shrink-0 border-t border-default p-3 flex flex-col gap-1">
        <UButton
          to="/dashboard"
          icon="i-lucide-arrow-left"
          :label="t('tutor.back')"
          color="neutral"
          variant="ghost"
          block
          class="justify-start"
        />
      </div>
    </aside>

    <USlideover
      v-model:open="historyOpen"
      side="left"
      :title="t('tutor.history')"
      :ui="{ content: 'max-w-xs' }"
    >
      <template #body>
        <div class="flex flex-col gap-4">
          <UButton
            icon="i-lucide-square-pen"
            :label="t('tutor.newChat')"
            color="neutral"
            variant="outline"
            block
            @click="open(null)"
          />
          <UButton
            to="/tutor/talk"
            icon="i-lucide-audio-lines"
            :label="t('talk.nav')"
            color="primary"
            variant="soft"
            block
          />
          <TutorHistory
            :chats="chat.chats.value"
            :current="chat.chatId.value"
            @open="open"
            @remove="chat.removeChat"
          />
          <UButton
            to="/dashboard"
            icon="i-lucide-arrow-left"
            :label="t('tutor.back')"
            color="neutral"
            variant="ghost"
            block
            class="justify-start"
          />
        </div>
      </template>
    </USlideover>

    <!-- the conversation -->
    <main class="flex-1 min-w-0 flex flex-col">
      <header class="h-14 lg:h-16 shrink-0 flex items-center gap-2 px-3 sm:px-5 border-b border-default">
        <UButton
          icon="i-lucide-panel-left"
          color="neutral"
          variant="ghost"
          class="lg:hidden"
          :aria-label="t('tutor.history')"
          @click="historyOpen = true"
        />
        <h1 class="flex-1 min-w-0 truncate font-semibold text-highlighted">
          {{ title }}
        </h1>
        <UButton
          icon="i-lucide-square-pen"
          color="neutral"
          variant="ghost"
          class="lg:hidden"
          :aria-label="t('tutor.newChat')"
          @click="open(null)"
        />
        <UButton
          to="/dashboard"
          icon="i-lucide-x"
          color="neutral"
          variant="ghost"
          class="lg:hidden"
          :aria-label="t('tutor.back')"
        />
      </header>
      <TutorChat
        :chat="chat"
        :hello="groupId ? t('tutor.helloQuestion') : firstName ? t('tutor.helloName', { name: firstName }) : t('tutor.hello')"
        :lead="groupId ? t('tutor.leadQuestion') : t('tutor.lead')"
        :mood="groupId ? 'read' : 'wave'"
        :starters="groupId ? questionStarters : starters"
        :context-label="groupId ? questionLabel : null"
        removable-context
        voice-to="/tutor/talk"
        @clear-context="groupId = null"
      />
    </main>
  </div>
</template>
