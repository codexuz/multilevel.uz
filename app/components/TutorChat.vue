<script setup lang="ts">
import type { TutorChat } from '~/composables/useTutorChat'

/**
 * A conversation with Mee (composables/useTutorChat.ts): the messages, a welcome with ready-made
 * questions while it is empty, and the box to write in. Full size on the tutor's page; `compact`
 * in the practice widget's panel.
 */
const props = defineProps<{
  chat: TutorChat
  hello: string
  lead: string
  mood?: 'wave' | 'read' | 'think' | 'point' | 'happy'
  starters: { key: string, label: string, prompt: string, icon?: string }[]
  /** What the conversation is about now (a notebook question, the paper open), with a way to drop it. */
  contextLabel?: string | null
  removableContext?: boolean
  compact?: boolean
  /** The live speaking call: while the box is empty, the send button opens it (as voice chats do). */
  voiceTo?: string
}>()
const emit = defineEmits<{ clearContext: [] }>()
const { t } = useI18n()

const draft = ref('')
async function submit(text?: string) {
  const content = (text ?? draft.value).trim()
  if (!content) return
  draft.value = ''
  const sent = await props.chat.send(content)
  if (!sent && !text) draft.value = content
}
function onKey(e: KeyboardEvent) {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault()
    submit()
  }
}
const usage = computed(() => props.chat.usage.value)
// Ready-made questions with a description are cards; without one (or compact) they are chips.
const asCards = computed(() => !props.compact && props.starters.some(s => s.icon))
</script>

<template>
  <section class="flex-1 min-h-0 min-w-0 flex flex-col">
    <div
      :ref="(el) => chat.setScroller((el as HTMLElement | null) ?? undefined)"
      class="flex-1 min-h-0 overflow-y-auto"
    >
      <div
        class="mx-auto w-full flex flex-col gap-5"
        :class="compact ? 'px-4 py-4' : 'max-w-3xl px-4 sm:px-6 py-6'"
      >
        <div
          v-if="chat.loadingChat.value"
          class="flex flex-col gap-3"
        >
          <USkeleton class="h-10 w-2/3 self-end rounded-2xl" />
          <USkeleton class="h-24 w-5/6 rounded-2xl" />
        </div>

        <!-- the welcome -->
        <div
          v-else-if="!chat.messages.value.length"
          class="flex flex-col items-center text-center"
          :class="compact ? 'pt-2' : 'sm:pt-10'"
        >
          <MeeMascot
            :mood="mood ?? 'wave'"
            :size="compact ? 84 : 104"
            eager
          />
          <h2
            class="mt-3 font-bold text-highlighted text-balance"
            :class="compact ? 'text-lg' : 'text-2xl sm:text-3xl'"
          >
            {{ hello }}
          </h2>
          <p
            class="mt-2 text-muted max-w-md text-pretty"
            :class="compact ? 'text-sm' : ''"
          >
            {{ lead }}
          </p>
          <div
            v-if="asCards"
            class="mt-6 grid gap-2 grid-cols-2 w-full max-w-xl text-start"
          >
            <button
              v-for="s in starters"
              :key="s.key"
              type="button"
              class="group flex items-center sm:items-start gap-2.5 sm:gap-3 text-start rounded-xl ring ring-default bg-default px-3 sm:px-3.5 py-2.5 sm:py-3 text-sm hover:ring-primary/50 hover:bg-primary/5 transition disabled:opacity-50 disabled:pointer-events-none focus-visible:outline-2 focus-visible:outline-primary"
              :disabled="chat.blocked.value"
              @click="submit(s.prompt)"
            >
              <span
                v-if="s.icon"
                class="size-7 sm:size-8 shrink-0 rounded-lg bg-primary/10 text-primary grid place-items-center"
              >
                <UIcon
                  :name="s.icon"
                  class="size-4"
                />
              </span>
              <span class="min-w-0">
                <span class="block font-medium text-highlighted leading-snug">{{ s.label }}</span>
                <span class="max-sm:hidden block text-xs text-muted line-clamp-2 mt-0.5">{{ s.prompt }}</span>
              </span>
            </button>
          </div>
          <div
            v-else
            class="mt-5 flex flex-wrap justify-center gap-2"
          >
            <UButton
              v-for="s in starters"
              :key="s.key"
              :label="s.label"
              :icon="s.icon"
              color="neutral"
              variant="outline"
              size="sm"
              class="rounded-full"
              :disabled="chat.blocked.value"
              @click="submit(s.prompt)"
            />
          </div>
        </div>

        <!-- messages -->
        <template v-else>
          <div
            v-for="m in chat.messages.value"
            :key="m.id"
            class="flex gap-2.5"
            :class="m.role === 'user' ? 'justify-end' : 'justify-start'"
          >
            <MeeMascot
              v-if="m.role === 'assistant'"
              :mood="m.pending ? 'think' : 'happy'"
              :size="compact ? 30 : 36"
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
                  :name="m.context.kind === 'PRACTICE' ? 'i-lucide-file-text' : 'i-lucide-notebook-pen'"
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

    <!-- writing -->
    <div class="shrink-0 border-t border-default bg-default">
      <div
        class="mx-auto w-full py-3"
        :class="compact ? 'px-3' : 'max-w-3xl px-4 sm:px-6'"
      >
        <div
          v-if="contextLabel"
          class="mb-2 inline-flex max-w-full items-center gap-1.5 rounded-full bg-primary/10 text-primary ps-2.5 pe-1 py-0.5 text-xs font-medium"
          :class="removableContext ? '' : 'pe-2.5'"
        >
          <UIcon
            name="i-lucide-file-text"
            class="size-3.5 shrink-0"
          />
          <span class="truncate">{{ t('tutor.about', { label: contextLabel }) }}</span>
          <UButton
            v-if="removableContext"
            icon="i-lucide-x"
            size="xs"
            variant="link"
            color="primary"
            class="p-0.5"
            :aria-label="t('tutor.removeQuestion')"
            @click="emit('clearContext')"
          />
        </div>
        <div
          v-if="usage && !usage.enabled"
          class="text-sm text-muted py-2"
        >
          {{ t('tutor.unavailable') }}
        </div>
        <div
          v-else-if="chat.blocked.value"
          class="flex flex-wrap items-center gap-2 text-sm py-1"
        >
          <UIcon
            name="i-lucide-hourglass"
            class="size-4 text-warning"
          />
          <span class="text-toned">{{ usage?.premium ? t('tutor.limitPremium') : t('tutor.limit', { n: usage?.limit ?? 0 }) }}</span>
          <UButton
            v-if="!usage?.premium"
            to="/tests?view=packs"
            size="xs"
            variant="soft"
            :label="t('tutor.morePremium')"
          />
        </div>
        <form
          v-else
          class="flex items-end gap-2"
          @submit.prevent="submit()"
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
          <UTooltip
            v-if="voiceTo && !draft.trim()"
            :text="t('talk.open')"
          >
            <UButton
              :to="voiceTo"
              icon="i-lucide-audio-lines"
              size="lg"
              square
              class="rounded-xl"
              :aria-label="t('talk.open')"
              data-testid="tutor-voice"
            />
          </UTooltip>
          <UButton
            v-else
            type="submit"
            icon="i-lucide-arrow-up"
            size="lg"
            square
            class="rounded-xl"
            :loading="chat.sending.value"
            :disabled="!draft.trim()"
            :aria-label="t('tutor.send')"
          />
        </form>
        <p
          v-if="usage?.enabled"
          class="mt-1.5 text-[11px] text-dimmed text-center"
        >
          {{ t('tutor.left', { n: chat.left.value, limit: usage.limit }) }}<template v-if="!compact">
            · {{ t('tutor.disclaimer') }}
          </template>
        </p>
      </div>
    </div>
  </section>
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
