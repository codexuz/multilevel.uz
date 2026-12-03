<script setup lang="ts">
import type { VocabCard, VocabDeck } from '~/utils/vocab'
import type { KahootThemeId } from '#shared/utils/kahoot-themes'

interface FullDeck extends VocabDeck {
  cards: VocabCard[]
  classIds: string[]
}

const props = defineProps<{
  deck: FullDeck
  categories: string[]
  classItems: Array<{ label: string, value: string, description: string }>
}>()

const emit = defineEmits<{
  refresh: []
  openAi: [mode: 'generate' | 'import']
  openLive: []
  openStats: []
  deleteDeck: []
}>()

const { t } = useI18n()
const toast = useToast()
const { confirm } = useDialogs()

// ---- Deck metadata & settings ----
const meta = reactive({
  title: props.deck.title,
  description: props.deck.description ?? '',
  category: props.deck.category ?? '',
  topic: props.deck.topic ?? '',
  level: props.deck.level ?? 'any',
  visibility: (props.deck.visibility === 'PUBLIC' ? 'PUBLIC' : 'PRIVATE') as 'PRIVATE' | 'PUBLIC',
  theme: normalizeKahootTheme(props.deck.theme),
  coverUrl: props.deck.coverUrl ?? ''
})
const classIds = ref<string[]>([...props.deck.classIds])

watch(() => props.deck, (d) => {
  Object.assign(meta, {
    title: d.title,
    description: d.description ?? '',
    category: d.category ?? '',
    topic: d.topic ?? '',
    level: d.level ?? 'any',
    visibility: d.visibility === 'PUBLIC' ? 'PUBLIC' : 'PRIVATE',
    theme: normalizeKahootTheme(d.theme),
    coverUrl: d.coverUrl ?? ''
  })
  classIds.value = [...d.classIds]
})

const themeObj = computed(() => getKahootTheme(meta.theme))
const levelItems = computed(() => [{ label: t('vocab.anyLevel'), value: 'any' }, ...VOCAB_LEVELS.map(l => ({ label: l, value: l as string }))])

const savingDeck = ref(false)
async function saveDeck(quiet = false) {
  if (!meta.title.trim()) return
  savingDeck.value = true
  try {
    await $fetch(`/api/vocab/decks/${props.deck.id}`, {
      method: 'PATCH',
      body: {
        title: meta.title,
        description: meta.description,
        category: meta.category || null,
        topic: meta.topic || null,
        level: meta.level === 'any' ? null : meta.level,
        visibility: meta.visibility,
        theme: meta.theme,
        coverUrl: meta.coverUrl || null
      }
    })
    if (!quiet) toast.add({ title: t('vocab.saved'), color: 'success', icon: 'i-lucide-check' })
    emit('refresh')
  } catch (e) {
    toast.add({ title: t('common.notSaved'), description: errorMessage(e), color: 'error' })
  } finally {
    savingDeck.value = false
  }
}

async function pickTheme(id: KahootThemeId) {
  meta.theme = id
  await saveDeck(true)
}

async function saveClasses(ids: string[]) {
  classIds.value = ids
  try {
    await $fetch(`/api/vocab/decks/${props.deck.id}/classes`, { method: 'POST', body: { groupIds: ids } })
    emit('refresh')
  } catch (e) {
    toast.add({ title: t('common.notSaved'), description: errorMessage(e), color: 'error' })
  }
}

// ---- Settings modal (Kahoot 2-tab style: Basic Info | Visibility & Classes) ----
const settingsOpen = ref(false)
const settingsTab = ref<'basic' | 'classes'>('basic')

// ---- Right sidebar inspector rail (AI Assistant | Themes | Properties) ----
const rightPanel = ref<'ai' | 'themes' | 'properties' | null>('properties')
function togglePanel(p: 'ai' | 'themes' | 'properties') {
  rightPanel.value = rightPanel.value === p ? null : p
}

// ---- Slide / Card editing state ----
const selectedCardId = ref<string | 'new'>(props.deck.cards[0]?.id ?? 'new')
const cardForm = reactive({
  term: '',
  definition: '',
  example: '',
  translationUz: '',
  translationRu: '',
  partOfSpeech: '',
  ipa: ''
})

function loadCardIntoForm(cardId: string | 'new') {
  selectedCardId.value = cardId
  if (cardId === 'new') {
    Object.assign(cardForm, { term: '', definition: '', example: '', translationUz: '', translationRu: '', partOfSpeech: '', ipa: '' })
    return
  }
  const found = props.deck.cards.find(c => c.id === cardId)
  if (!found) {
    selectedCardId.value = 'new'
    Object.assign(cardForm, { term: '', definition: '', example: '', translationUz: '', translationRu: '', partOfSpeech: '', ipa: '' })
    return
  }
  Object.assign(cardForm, {
    term: found.term,
    definition: found.definition,
    example: found.example ?? '',
    translationUz: found.translationUz ?? '',
    translationRu: found.translationRu ?? '',
    partOfSpeech: found.partOfSpeech ?? '',
    ipa: found.ipa ?? ''
  })
}

watch(() => props.deck.cards, (list) => {
  if (selectedCardId.value === 'new' && list.length && !cardForm.term) {
    loadCardIntoForm(list[0]!.id)
  } else if (selectedCardId.value !== 'new') {
    const stillThere = list.find(c => c.id === selectedCardId.value)
    if (!stillThere) loadCardIntoForm(list[0]?.id ?? 'new')
  }
}, { immediate: true })

const savingCard = ref(false)
async function saveCurrentCard() {
  if (!cardForm.term.trim() || !cardForm.definition.trim()) {
    toast.add({ title: t('studio.needTermAndDef'), color: 'warning' })
    return
  }
  savingCard.value = true
  try {
    if (selectedCardId.value === 'new') {
      await $fetch(`/api/vocab/decks/${props.deck.id}/cards`, {
        method: 'POST',
        body: { ...cardForm }
      })
      toast.add({ title: t('studio.cardAdded'), color: 'success', icon: 'i-lucide-check' })
      Object.assign(cardForm, { term: '', definition: '', example: '', translationUz: '', translationRu: '', partOfSpeech: '', ipa: '' })
    } else {
      await $fetch(`/api/vocab/cards/${selectedCardId.value}`, {
        method: 'PATCH',
        body: { ...cardForm }
      })
      toast.add({ title: t('vocab.saved'), color: 'success', icon: 'i-lucide-check' })
    }
    emit('refresh')
  } catch (e) {
    toast.add({ title: t('common.notSaved'), description: errorMessage(e), color: 'error' })
  } finally {
    savingCard.value = false
  }
}

async function deleteCard(c: VocabCard) {
  if (!await confirm({ title: t('studio.deleteCard'), description: c.term, confirmLabel: t('studio.deleteCard'), color: 'error' })) return
  try {
    await $fetch(`/api/vocab/cards/${c.id}`, { method: 'DELETE' })
    if (selectedCardId.value === c.id) {
      const next = props.deck.cards.find(x => x.id !== c.id)
      loadCardIntoForm(next?.id ?? 'new')
    }
    emit('refresh')
  } catch (e) {
    toast.add({ title: t('vocab.notRemoved'), description: errorMessage(e), color: 'error' })
  }
}
</script>

<template>
  <div class="flex flex-col rounded-2xl border border-default overflow-hidden bg-default shadow-sm min-h-[calc(100dvh-7.5rem)]">
    <!-- Top Kahoot Creator Bar -->
    <header class="px-3 sm:px-4 py-2.5 border-b border-default bg-default flex flex-wrap items-center justify-between gap-2.5">
      <div class="flex items-center gap-2 min-w-0 flex-1">
        <UButton
          icon="i-lucide-arrow-left"
          color="neutral"
          variant="ghost"
          size="sm"
          to="/teacher/vocabulary"
        />
        <div class="flex items-center rounded-lg border border-default bg-elevated/40 overflow-hidden max-w-md flex-1">
          <UInput
            v-model="meta.title"
            variant="none"
            size="sm"
            :placeholder="t('studio.enterDeckTitle')"
            class="flex-1 font-bold"
            @blur="saveDeck(true)"
          />
          <UButton
            :label="t('studio.settings')"
            color="neutral"
            variant="soft"
            size="xs"
            class="rounded-none border-s border-default px-3 h-full"
            data-testid="studio-settings-btn"
            @click="settingsOpen = true"
          />
        </div>

        <UBadge
          :label="meta.visibility === 'PUBLIC' ? t('studio.public') : t('studio.private')"
          :icon="meta.visibility === 'PUBLIC' ? 'i-lucide-globe' : 'i-lucide-lock'"
          :color="meta.visibility === 'PUBLIC' ? 'success' : 'neutral'"
          variant="subtle"
          size="sm"
          class="hidden sm:inline-flex cursor-pointer"
          @click="settingsOpen = true"
        />
      </div>

      <div class="flex items-center gap-1.5 shrink-0">
        <UButton
          :label="t('vocab.statsTab')"
          icon="i-lucide-bar-chart-3"
          color="neutral"
          variant="ghost"
          size="sm"
          @click="emit('openStats')"
        />
        <UButton
          v-if="deck.cards.length >= 2"
          :label="t('studio.preview')"
          icon="i-lucide-eye"
          color="neutral"
          variant="outline"
          size="sm"
          :to="`/discover/vocab/${deck.id}/play?mode=classic`"
        />
        <UButton
          :label="t('vocabLive.liveGame')"
          icon="i-lucide-radio"
          color="primary"
          size="sm"
          :disabled="deck.cards.length < 4"
          data-testid="open-live-modal"
          @click="emit('openLive')"
        />
        <UButton
          :label="t('common.save')"
          icon="i-lucide-save"
          color="success"
          variant="soft"
          size="sm"
          :loading="savingDeck || savingCard"
          @click="saveDeck()"
        />
      </div>
    </header>

    <!-- 3-Column Kahoot Studio Workspace -->
    <div class="flex-1 grid lg:grid-cols-[13.5rem_1fr_auto] min-h-0">
      <!-- LEFT RAIL: Numbered Card Thumbnails + Add / AI Create -->
      <aside class="border-b lg:border-b-0 lg:border-e border-default bg-elevated/30 flex flex-col max-h-60 lg:max-h-none">
        <div class="flex-1 overflow-y-auto p-2.5 flex lg:flex-col gap-2">
          <div
            v-for="(c, idx) in deck.cards"
            :key="c.id"
            class="group relative rounded-xl border-2 p-2.5 bg-default cursor-pointer transition shrink-0 w-44 lg:w-full"
            :class="selectedCardId === c.id ? 'border-primary ring-2 ring-primary/20 shadow-xs' : 'border-default hover:border-accented'"
            @click="loadCardIntoForm(c.id)"
          >
            <div class="flex items-center justify-between gap-1 text-[11px] font-bold text-muted mb-1">
              <span>{{ idx + 1 }} · {{ c.partOfSpeech || 'Word' }}</span>
              <button
                type="button"
                class="opacity-0 group-hover:opacity-100 text-muted hover:text-error transition cursor-pointer"
                :aria-label="t('studio.deleteCard')"
                @click.stop="deleteCard(c)"
              >
                <UIcon
                  name="i-lucide-trash-2"
                  class="size-3.5"
                />
              </button>
            </div>
            <p class="font-extrabold text-xs text-highlighted truncate">
              {{ c.term }}
            </p>
            <p class="text-[11px] text-muted truncate mt-0.5">
              {{ c.translationUz || c.definition }}
            </p>
            <!-- Mini 4-tile decorative preview matching Kahoot slide thumbnails -->
            <div class="grid grid-cols-2 gap-1 mt-2">
              <span class="h-1.5 rounded-xs bg-rose-500/70" />
              <span class="h-1.5 rounded-xs bg-blue-500/70" />
              <span class="h-1.5 rounded-xs bg-amber-500/70" />
              <span class="h-1.5 rounded-xs bg-emerald-500/70" />
            </div>
          </div>

          <!-- Draft new card indicator -->
          <div
            v-if="selectedCardId === 'new'"
            class="rounded-xl border-2 border-dashed border-primary bg-primary/5 p-2.5 shrink-0 w-44 lg:w-full"
          >
            <p class="text-[11px] font-bold text-primary">
              {{ deck.cards.length + 1 }} · {{ t('studio.newCardSlide') }}
            </p>
            <p class="text-xs font-extrabold text-highlighted truncate mt-0.5">
              {{ cardForm.term || t('studio.startTypingTerm') }}
            </p>
          </div>
        </div>

        <!-- Bottom Kahoot "+ Add" & "✦ AI Create" buttons -->
        <div class="p-2.5 border-t border-default bg-default flex lg:flex-col gap-2">
          <UButton
            :label="t('studio.addCard')"
            icon="i-lucide-plus"
            color="primary"
            block
            size="sm"
            data-testid="deck-new-card"
            @click="loadCardIntoForm('new')"
          />
          <UButton
            :label="t('studio.aiCreate')"
            icon="i-lucide-sparkles"
            color="neutral"
            variant="outline"
            block
            size="sm"
            data-testid="deck-ai-generate"
            @click="emit('openAi', 'generate')"
          />
        </div>
      </aside>

      <!-- CENTER LIVE THEMED KAHOOT CANVAS -->
      <main
        class="p-4 sm:p-6 lg:p-8 flex flex-col items-center justify-center relative overflow-y-auto"
        :style="{ background: themeObj.canvasStyle }"
      >
        <form
          class="w-full max-w-3xl flex flex-col gap-4"
          @submit.prevent="saveCurrentCard"
        >
          <!-- White centered Question/Term banner (Kahoot signature) -->
          <div class="rounded-xl bg-white text-slate-900 shadow-lg px-4 py-3 flex items-center gap-2">
            <input
              v-model="cardForm.term"
              type="text"
              :placeholder="t('studio.startTypingTerm')"
              class="flex-1 bg-transparent text-center text-xl sm:text-2xl font-black text-slate-900 placeholder:text-slate-400 focus:outline-none"
              data-testid="studio-card-term"
            >
            <UButton
              v-if="cardForm.term.trim()"
              icon="i-lucide-volume-2"
              color="neutral"
              variant="ghost"
              size="sm"
              @click="speakWord(cardForm.term)"
            />
          </div>

          <!-- Center frosted card: Definition & Example sentence -->
          <div class="rounded-2xl bg-white/92 backdrop-blur-sm text-slate-900 shadow-lg p-4 sm:p-5 flex flex-col gap-3 max-w-xl w-full mx-auto">
            <UFormField
              :label="t('vocab.definition')"
              required
            >
              <UTextarea
                v-model="cardForm.definition"
                :rows="2"
                autoresize
                :placeholder="t('studio.definitionPlaceholder')"
                class="w-full"
              />
            </UFormField>
            <UFormField :label="t('vocab.example')">
              <UInput
                v-model="cardForm.example"
                :placeholder="t('studio.examplePlaceholder')"
                class="w-full"
              />
            </UFormField>
          </div>

          <!-- 2x2 Kahoot Colored Shape Answer/Detail Tiles -->
          <div class="grid sm:grid-cols-2 gap-3">
            <!-- ▲ Rose: Uzbek translation -->
            <div class="rounded-xl bg-white text-slate-900 shadow-md p-2 flex items-center gap-2.5">
              <span class="grid place-items-center w-10 h-12 rounded-lg bg-rose-600 text-white text-lg font-black shrink-0">▲</span>
              <div class="flex-1 min-w-0">
                <p class="text-[10px] font-extrabold uppercase tracking-wider text-rose-600">
                  O‘zbekcha (UZ)
                </p>
                <input
                  v-model="cardForm.translationUz"
                  type="text"
                  :placeholder="t('studio.addUzbek')"
                  class="w-full bg-transparent text-sm font-bold text-slate-900 placeholder:text-slate-400 focus:outline-none"
                >
              </div>
            </div>

            <!-- ◆ Blue: Russian translation -->
            <div class="rounded-xl bg-white text-slate-900 shadow-md p-2 flex items-center gap-2.5">
              <span class="grid place-items-center w-10 h-12 rounded-lg bg-blue-600 text-white text-lg font-black shrink-0">◆</span>
              <div class="flex-1 min-w-0">
                <p class="text-[10px] font-extrabold uppercase tracking-wider text-blue-600">
                  Русский (RU)
                </p>
                <input
                  v-model="cardForm.translationRu"
                  type="text"
                  :placeholder="t('studio.addRussian')"
                  class="w-full bg-transparent text-sm font-bold text-slate-900 placeholder:text-slate-400 focus:outline-none"
                >
              </div>
            </div>

            <!-- ● Amber: Part of Speech -->
            <div class="rounded-xl bg-white text-slate-900 shadow-md p-2 flex items-center gap-2.5">
              <span class="grid place-items-center w-10 h-12 rounded-lg bg-amber-500 text-white text-lg font-black shrink-0">●</span>
              <div class="flex-1 min-w-0">
                <p class="text-[10px] font-extrabold uppercase tracking-wider text-amber-600">
                  {{ t('vocab.partOfSpeech') }}
                </p>
                <input
                  v-model="cardForm.partOfSpeech"
                  type="text"
                  placeholder="noun, verb, adj…"
                  class="w-full bg-transparent text-sm font-bold text-slate-900 placeholder:text-slate-400 focus:outline-none"
                >
              </div>
            </div>

            <!-- ■ Emerald: IPA Pronunciation -->
            <div class="rounded-xl bg-white text-slate-900 shadow-md p-2 flex items-center gap-2.5">
              <span class="grid place-items-center w-10 h-12 rounded-lg bg-emerald-600 text-white text-lg font-black shrink-0">■</span>
              <div class="flex-1 min-w-0">
                <p class="text-[10px] font-extrabold uppercase tracking-wider text-emerald-600">
                  IPA
                </p>
                <input
                  v-model="cardForm.ipa"
                  type="text"
                  placeholder="/juːˈbɪk.wɪ.təs/"
                  class="w-full bg-transparent text-sm font-bold text-slate-900 placeholder:text-slate-400 focus:outline-none"
                >
              </div>
            </div>
          </div>

          <div class="flex justify-center pt-1">
            <UButton
              type="submit"
              :label="selectedCardId === 'new' ? t('studio.addToDeck') : t('studio.saveCard')"
              icon="i-lucide-check"
              size="lg"
              color="neutral"
              variant="solid"
              class="bg-slate-900 text-white hover:bg-slate-800 px-8 font-extrabold shadow-lg"
              :loading="savingCard"
              :disabled="!cardForm.term.trim() || !cardForm.definition.trim()"
              data-testid="studio-save-card"
            />
          </div>
        </form>
      </main>

      <!-- RIGHT INSPECTOR RAIL + VERTICAL ICON TABS (Kahoot signature) -->
      <div class="flex border-t lg:border-t-0 lg:border-s border-default bg-default">
        <!-- Expandable Inspector Drawer -->
        <aside
          v-if="rightPanel"
          class="w-full lg:w-72 p-4 border-e border-default flex flex-col gap-4 overflow-y-auto"
        >
          <!-- AI ASSISTANT PANEL -->
          <template v-if="rightPanel === 'ai'">
            <div class="flex items-center justify-between">
              <p class="font-extrabold text-sm text-highlighted flex items-center gap-1.5">
                <UIcon
                  name="i-lucide-sparkles"
                  class="size-4 text-primary"
                />
                {{ t('studio.aiAssistant') }}
              </p>
              <UButton
                icon="i-lucide-x"
                color="neutral"
                variant="ghost"
                size="xs"
                @click="rightPanel = null"
              />
            </div>

            <p class="text-base font-black text-highlighted leading-snug">
              {{ t('studio.aiPromptTitle') }}
            </p>

            <button
              type="button"
              class="rounded-xl border border-default hover:border-primary p-3.5 text-start flex items-start gap-3 transition cursor-pointer bg-default"
              @click="emit('openAi', 'generate')"
            >
              <span class="grid place-items-center size-9 rounded-lg bg-primary/10 text-primary shrink-0">
                <UIcon
                  name="i-lucide-sparkles"
                  class="size-5"
                />
              </span>
              <div class="min-w-0">
                <p class="font-bold text-sm text-highlighted">
                  {{ t('studio.topicToDeck') }}
                </p>
                <p class="text-xs text-muted mt-0.5">
                  {{ t('studio.topicToDeckDesc') }}
                </p>
              </div>
            </button>

            <button
              type="button"
              class="rounded-xl border border-default hover:border-primary p-3.5 text-start flex items-start gap-3 transition cursor-pointer bg-default"
              data-testid="deck-ai-import"
              @click="emit('openAi', 'import')"
            >
              <span class="grid place-items-center size-9 rounded-lg bg-indigo-500/10 text-indigo-500 shrink-0">
                <UIcon
                  name="i-lucide-file-text"
                  class="size-5"
                />
              </span>
              <div class="min-w-0">
                <p class="font-bold text-sm text-highlighted">
                  {{ t('studio.textToDeck') }}
                </p>
                <p class="text-xs text-muted mt-0.5">
                  {{ t('studio.textToDeckDesc') }}
                </p>
              </div>
            </button>
          </template>

          <!-- THEMES PANEL -->
          <template v-else-if="rightPanel === 'themes'">
            <div class="flex items-center justify-between">
              <p class="font-extrabold text-sm text-highlighted">
                {{ t('studio.themes') }}
              </p>
              <UButton
                icon="i-lucide-x"
                color="neutral"
                variant="ghost"
                size="xs"
                @click="rightPanel = null"
              />
            </div>

            <div class="grid grid-cols-2 gap-2.5">
              <button
                v-for="th in KAHOOT_THEMES"
                :key="th.id"
                type="button"
                class="rounded-xl overflow-hidden border-2 transition cursor-pointer text-start"
                :class="meta.theme === th.id ? 'border-primary ring-2 ring-primary/30' : 'border-default hover:border-accented'"
                @click="pickTheme(th.id)"
              >
                <div
                  class="h-14 w-full"
                  :style="{ background: th.swatchStyle }"
                />
                <div
                  class="px-2 py-1 text-[11px] font-bold text-white text-center"
                  :style="{ backgroundColor: th.barColor }"
                >
                  {{ th.label }}
                </div>
              </button>
            </div>
          </template>

          <!-- PROPERTIES PANEL -->
          <template v-else-if="rightPanel === 'properties'">
            <div class="flex items-center justify-between">
              <p class="font-extrabold text-sm text-highlighted">
                {{ t('studio.properties') }}
              </p>
              <UButton
                icon="i-lucide-x"
                color="neutral"
                variant="ghost"
                size="xs"
                @click="rightPanel = null"
              />
            </div>

            <!-- Visibility radio cards (Kahoot style) -->
            <div class="flex flex-col gap-2">
              <p class="text-xs font-bold text-muted">
                {{ t('studio.visibility') }}
              </p>
              <button
                type="button"
                class="rounded-xl border-2 p-2.5 text-start flex items-center gap-2.5 cursor-pointer transition"
                :class="meta.visibility === 'PRIVATE' ? 'border-primary bg-primary/5' : 'border-default'"
                @click="meta.visibility = 'PRIVATE'; saveDeck(true)"
              >
                <UIcon
                  name="i-lucide-lock"
                  class="size-4 text-muted shrink-0"
                />
                <div>
                  <p class="text-xs font-extrabold text-highlighted">
                    {{ t('studio.private') }}
                  </p>
                  <p class="text-[11px] text-muted">
                    {{ t('studio.privateDesc') }}
                  </p>
                </div>
              </button>
              <button
                type="button"
                class="rounded-xl border-2 p-2.5 text-start flex items-center gap-2.5 cursor-pointer transition"
                :class="meta.visibility === 'PUBLIC' ? 'border-primary bg-primary/5' : 'border-default'"
                data-testid="studio-visibility-public"
                @click="meta.visibility = 'PUBLIC'; saveDeck(true)"
              >
                <UIcon
                  name="i-lucide-globe"
                  class="size-4 text-emerald-500 shrink-0"
                />
                <div>
                  <p class="text-xs font-extrabold text-highlighted">
                    {{ t('studio.public') }}
                  </p>
                  <p class="text-[11px] text-muted">
                    {{ t('studio.publicDesc') }}
                  </p>
                </div>
              </button>
            </div>

            <UFormField :label="t('vocab.level')">
              <USelect
                v-model="meta.level"
                :items="levelItems"
                class="w-full"
                @update:model-value="saveDeck(true)"
              />
            </UFormField>

            <UFormField :label="t('vocab.category')">
              <UInputMenu
                v-model="meta.category"
                :items="categories"
                create-item
                class="w-full"
                @create="(v: string) => { meta.category = v; saveDeck(true) }"
                @update:model-value="saveDeck(true)"
              />
            </UFormField>

            <div class="mt-auto pt-3 border-t border-default flex gap-2">
              <UButton
                :label="t('vocab.deleteDeck')"
                icon="i-lucide-trash-2"
                color="error"
                variant="soft"
                size="xs"
                block
                data-testid="delete-deck"
                @click="emit('deleteDeck')"
              />
            </div>
          </template>
        </aside>

        <!-- Slim vertical Kahoot tool strip -->
        <nav class="hidden lg:flex flex-col items-center gap-1 p-1.5 w-16 bg-elevated/30 shrink-0">
          <button
            type="button"
            class="w-full py-2.5 rounded-lg flex flex-col items-center gap-1 text-[10px] font-bold transition cursor-pointer"
            :class="rightPanel === 'ai' ? 'bg-primary/10 text-primary ring-1 ring-primary' : 'text-muted hover:text-highlighted'"
            @click="togglePanel('ai')"
          >
            <UIcon
              name="i-lucide-sparkles"
              class="size-4"
            />
            <span>AI</span>
          </button>
          <button
            type="button"
            class="w-full py-2.5 rounded-lg flex flex-col items-center gap-1 text-[10px] font-bold transition cursor-pointer"
            :class="rightPanel === 'themes' ? 'bg-primary/10 text-primary ring-1 ring-primary' : 'text-muted hover:text-highlighted'"
            @click="togglePanel('themes')"
          >
            <UIcon
              name="i-lucide-palette"
              class="size-4"
            />
            <span>{{ t('studio.themes') }}</span>
          </button>
          <button
            type="button"
            class="w-full py-2.5 rounded-lg flex flex-col items-center gap-1 text-[10px] font-bold transition cursor-pointer"
            :class="rightPanel === 'properties' ? 'bg-primary/10 text-primary ring-1 ring-primary' : 'text-muted hover:text-highlighted'"
            @click="togglePanel('properties')"
          >
            <UIcon
              name="i-lucide-sliders-horizontal"
              class="size-4"
            />
            <span>{{ t('studio.propsShort') }}</span>
          </button>
        </nav>
      </div>
    </div>

    <!-- Kahoot Settings Modal (Basic Info | Classes & Visibility) -->
    <UModal
      v-model:open="settingsOpen"
      :title="t('studio.deckSettings')"
      :ui="{ content: 'sm:max-w-3xl' }"
    >
      <template #body>
        <div class="grid sm:grid-cols-[11rem_1fr] gap-5">
          <div class="flex sm:flex-col gap-1 border-b sm:border-b-0 sm:border-e border-default pb-3 sm:pb-0 sm:pe-3">
            <button
              type="button"
              class="px-3 py-2 rounded-lg text-start text-sm font-bold cursor-pointer transition"
              :class="settingsTab === 'basic' ? 'bg-primary/10 text-primary' : 'text-muted hover:text-highlighted'"
              @click="settingsTab = 'basic'"
            >
              {{ t('studio.basicInfo') }}
            </button>
            <button
              type="button"
              class="px-3 py-2 rounded-lg text-start text-sm font-bold cursor-pointer transition"
              :class="settingsTab === 'classes' ? 'bg-primary/10 text-primary' : 'text-muted hover:text-highlighted'"
              @click="settingsTab = 'classes'"
            >
              {{ t('vocab.classes') }} ({{ classIds.length }})
            </button>
          </div>

          <div
            v-if="settingsTab === 'basic'"
            class="flex flex-col gap-4"
          >
            <UFormField
              :label="t('vocab.deckTitle')"
              required
            >
              <UInput
                v-model="meta.title"
                class="w-full"
              />
            </UFormField>
            <UFormField :label="t('vocab.description')">
              <UTextarea
                v-model="meta.description"
                :rows="3"
                class="w-full"
              />
            </UFormField>
            <div class="grid sm:grid-cols-2 gap-3">
              <UFormField :label="t('vocab.topic')">
                <UInput
                  v-model="meta.topic"
                  class="w-full"
                />
              </UFormField>
              <UFormField :label="t('studio.coverUrl')">
                <UInput
                  v-model="meta.coverUrl"
                  placeholder="https://…"
                  class="w-full"
                />
              </UFormField>
            </div>
            <div class="flex flex-col gap-2">
              <p class="text-sm font-bold text-highlighted">
                {{ t('studio.visibility') }}
              </p>
              <div class="grid sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  class="rounded-xl border-2 p-3 text-start cursor-pointer transition"
                  :class="meta.visibility === 'PRIVATE' ? 'border-primary bg-primary/5' : 'border-default'"
                  @click="meta.visibility = 'PRIVATE'"
                >
                  <p class="font-extrabold text-sm text-highlighted">
                    {{ t('studio.private') }}
                  </p>
                  <p class="text-xs text-muted mt-0.5">
                    {{ t('studio.privateDesc') }}
                  </p>
                </button>
                <button
                  type="button"
                  class="rounded-xl border-2 p-3 text-start cursor-pointer transition"
                  :class="meta.visibility === 'PUBLIC' ? 'border-primary bg-primary/5' : 'border-default'"
                  @click="meta.visibility = 'PUBLIC'"
                >
                  <p class="font-extrabold text-sm text-highlighted">
                    {{ t('studio.public') }}
                  </p>
                  <p class="text-xs text-muted mt-0.5">
                    {{ t('studio.publicDesc') }}
                  </p>
                </button>
              </div>
            </div>
          </div>

          <div
            v-else
            class="flex flex-col gap-3"
          >
            <p class="text-sm text-muted">
              {{ t('studio.classesHelp') }}
            </p>
            <UCheckboxGroup
              v-if="classItems.length"
              :model-value="classIds"
              :items="classItems"
              @update:model-value="saveClasses($event as string[])"
            />
            <p
              v-else
              class="text-sm text-muted"
            >
              {{ t('vocab.noClasses') }}
            </p>
          </div>
        </div>
      </template>
      <template #footer>
        <div class="flex justify-end gap-2 w-full">
          <UButton
            :label="t('common.cancel')"
            color="neutral"
            variant="ghost"
            @click="settingsOpen = false"
          />
          <UButton
            :label="t('studio.done')"
            color="primary"
            :loading="savingDeck"
            @click="saveDeck().then(() => { settingsOpen = false })"
          />
        </div>
      </template>
    </UModal>
  </div>
</template>
