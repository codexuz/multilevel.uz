<script setup lang="ts">
import type { VocabCard, VocabDeck } from '~/utils/vocab'
import type { KahootThemeId } from '#shared/utils/kahoot-themes'
import type { ContentSettings } from './SettingsModal.vue'

/**
 * A vocabulary deck in the authoring studio: its cards down the rail, the selected card on the themed
 * canvas (word, picture, definition, example, and its translations, part of speech and IPA on the four
 * answer tiles), the AI to add cards, and Results (homework and play stats).
 */
interface FullDeck extends VocabDeck { cards: VocabCard[] }
const props = defineProps<{ deck: FullDeck, categories: string[] }>()
const emit = defineEmits<{ refresh: [] }>()
const { t } = useI18n()
const toast = useToast()
const { confirm } = useDialogs()
const route = useRoute()
const router = useRouter()
const { state: saveState, run } = useStudioSave()

// ---- the deck ----
const title = ref(props.deck.title)
const theme = ref<KahootThemeId>(normalizeKahootTheme(props.deck.theme))
watch(() => props.deck, (d) => {
  title.value = d.title
  theme.value = normalizeKahootTheme(d.theme)
})
const settings = computed<ContentSettings>(() => ({
  title: props.deck.title,
  description: props.deck.description ?? '',
  level: props.deck.level,
  visibility: normalizeVisibility(props.deck.visibility),
  coverUrl: props.deck.coverUrl ?? null,
  backgroundUrl: props.deck.backgroundUrl ?? null
}))
const extra = reactive({ category: props.deck.category ?? '', topic: props.deck.topic ?? '' })
const settingsOpen = ref(false)
const settingsTab = ref<'basic' | 'sharing'>('basic')
const settingsSaving = ref(false)

async function patchDeck(body: Record<string, unknown>) {
  const ok = await run(() => $fetch(`/api/vocab/decks/${props.deck.id}`, { method: 'PATCH', body }))
  if (ok !== undefined) emit('refresh')
  return ok !== undefined
}
async function saveTitle() {
  const clean = title.value.trim()
  if (!clean) {
    title.value = props.deck.title
    return
  }
  if (clean !== props.deck.title) await patchDeck({ title: clean })
}
async function saveSettings(v: ContentSettings) {
  settingsSaving.value = true
  const ok = await patchDeck({ ...v, category: extra.category || null, topic: extra.topic || null })
  settingsSaving.value = false
  if (ok) settingsOpen.value = false
}
function openSettings(tab: 'basic' | 'sharing' = 'basic') {
  Object.assign(extra, { category: props.deck.category ?? '', topic: props.deck.topic ?? '' })
  settingsTab.value = tab
  settingsOpen.value = true
}
function pickTheme(id: KahootThemeId) {
  theme.value = id
  patchDeck({ theme: id })
}
async function removeDeck() {
  if (!await confirm({ title: t('authoring.deleteDeck'), description: t('vocab.deleteDeckText'), confirmLabel: t('authoring.deleteDeck'), color: 'error' })) return
  try {
    await $fetch(`/api/vocab/decks/${props.deck.id}`, { method: 'DELETE' })
    await navigateTo('/teacher/library?kind=DECK')
  } catch (e) {
    toast.add({ title: t('vocab.notRemoved'), description: errorMessage(e), color: 'error' })
  }
}

// ---- views and panels ----
const view = ref<'create' | 'results'>(route.query.view === 'results' ? 'results' : 'create')
watch(view, v => router.replace({ query: { ...route.query, view: v === 'results' ? 'results' : undefined } }))
const panel = ref<'ai' | 'themes' | 'properties' | null>(props.deck.cards.length ? 'properties' : 'ai')
const assignOpen = ref(false)
const liveOpen = ref(false)
const aiOpen = ref(false)
const aiMode = ref<'generate' | 'import'>('generate')
function openAi(mode: 'generate' | 'import') {
  aiMode.value = mode
  aiOpen.value = true
}
// A deck made "with the AI" opens with the AI ready to write its cards.
onMounted(() => {
  if (route.query.ai !== 'generate') return
  router.replace({ query: { ...route.query, ai: undefined } })
  openAi('generate')
})
const tooFew = computed(() => props.deck.cards.length < MIN_DECK_CARDS ? t('authoring.needCards', { n: MIN_DECK_CARDS }) : null)
const homework = ref<{ refresh: () => void } | null>(null)

// ---- the card on the canvas ----
const blank = () => ({ term: '', definition: '', example: '', translationUz: '', translationRu: '', partOfSpeech: '', ipa: '', imageUrl: null as string | null })
const selected = ref<string | 'new'>(props.deck.cards[0]?.id ?? 'new')
const card = reactive(blank())
const current = computed(() => props.deck.cards.find(c => c.id === selected.value) ?? null)
function load(id: string | 'new') {
  selected.value = id
  const c = props.deck.cards.find(x => x.id === id)
  Object.assign(card, blank(), c
    ? { term: c.term, definition: c.definition, example: c.example ?? '', translationUz: c.translationUz ?? '', translationRu: c.translationRu ?? '', partOfSpeech: c.partOfSpeech ?? '', ipa: c.ipa ?? '', imageUrl: c.imageUrl ?? null }
    : {})
  if (!c) selected.value = 'new'
}
load(selected.value)
watch(() => props.deck.cards, (list) => {
  if (selected.value !== 'new' && !list.some(c => c.id === selected.value)) load(list[0]?.id ?? 'new')
})
const changed = computed(() => {
  const c = current.value
  if (!c) return false
  return card.term !== c.term || card.definition !== c.definition || card.example !== (c.example ?? '') || card.translationUz !== (c.translationUz ?? '')
    || card.translationRu !== (c.translationRu ?? '') || card.partOfSpeech !== (c.partOfSpeech ?? '') || card.ipa !== (c.ipa ?? '') || card.imageUrl !== (c.imageUrl ?? null)
})
const ready = computed(() => !!card.term.trim() && !!card.definition.trim())

/** An existing card saves itself when a field is left; a new one is added with its button. */
async function autosave() {
  if (selected.value === 'new' || !changed.value || !ready.value) return
  const ok = await run(() => $fetch(`/api/vocab/cards/${selected.value}`, { method: 'PATCH', body: { ...card } }))
  if (ok !== undefined) emit('refresh')
}
watch(() => card.imageUrl, () => autosave())
const adding = ref(false)
async function addCard() {
  if (!ready.value) {
    toast.add({ title: t('studio.needTermAndDef'), color: 'warning' })
    return
  }
  adding.value = true
  const made = await run(() => $fetch<{ id: string }>(`/api/vocab/decks/${props.deck.id}/cards`, { method: 'POST', body: { ...card } }))
  adding.value = false
  if (made === undefined) return
  Object.assign(card, blank())
  emit('refresh')
}
async function select(id: string | 'new') {
  await autosave()
  load(id)
}
async function deleteCard(c: VocabCard) {
  if (!await confirm({ title: t('studio.deleteCard'), description: c.term, confirmLabel: t('studio.deleteCard'), color: 'error' })) return
  const ok = await run(() => $fetch(`/api/vocab/cards/${c.id}`, { method: 'DELETE' }))
  if (ok === undefined) return
  if (selected.value === c.id) load(props.deck.cards.find(x => x.id !== c.id)?.id ?? 'new')
  emit('refresh')
}
const tiles = computed(() => [
  { key: 'translationUz' as const, label: 'O‘zbekcha', placeholder: t('studio.addUzbek'), lang: 'uz' },
  { key: 'translationRu' as const, label: 'Русский', placeholder: t('studio.addRussian'), lang: 'ru' },
  { key: 'partOfSpeech' as const, label: t('vocab.pos'), placeholder: t('authoring.deck.posPlaceholder'), lang: 'en' },
  { key: 'ipa' as const, label: 'IPA', placeholder: '/juːˈbɪk.wɪ.təs/', lang: 'en' }
])
const levelLabel = computed(() => props.deck.level ?? t('authoring.anyLevel'))
</script>

<template>
  <AuthoringStudioShell
    v-model:title="title"
    v-model:view="view"
    v-model:panel="panel"
    kind="DECK"
    :visibility="normalizeVisibility(deck.visibility)"
    :theme="theme"
    :background-url="deck.backgroundUrl"
    :save-state="saveState"
    back="/teacher/library?kind=DECK"
    :preview-to="deck.cards.length >= 2 ? `/discover/vocab/${deck.id}/play?mode=classic` : null"
    :title-placeholder="t('studio.enterDeckTitle')"
    @save-title="saveTitle"
    @settings="openSettings"
    @assign="assignOpen = true"
    @theme="pickTheme"
    @remove="removeDeck"
  >
    <template #actions>
      <UButton
        :label="t('vocabLive.liveGame')"
        icon="i-lucide-radio"
        color="neutral"
        variant="outline"
        size="sm"
        class="hidden sm:inline-flex"
        :disabled="deck.cards.length < MIN_DECK_CARDS"
        data-testid="open-live-modal"
        @click="liveOpen = true"
      />
    </template>

    <template #rail>
      <ol class="flex-1 overflow-y-auto p-2.5 flex lg:flex-col gap-2">
        <li
          v-for="(c, idx) in deck.cards"
          :key="c.id"
          class="shrink-0 w-44 lg:w-full"
        >
          <div
            class="group relative rounded-lg ring-2 bg-default transition-shadow"
            :class="selected === c.id ? 'ring-primary' : 'ring-default hover:ring-accented'"
          >
            <button
              type="button"
              class="w-full flex items-start gap-2 p-2 text-start cursor-pointer rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              :aria-current="selected === c.id ? 'true' : undefined"
              @click="select(c.id)"
            >
              <span class="text-[11px] font-bold text-muted tabular-nums w-4 pt-0.5">{{ idx + 1 }}</span>
              <span class="min-w-0 flex-1">
                <span class="block font-extrabold text-xs text-highlighted truncate">{{ c.term }}</span>
                <span class="block text-[11px] text-muted truncate mt-0.5">{{ c.translationUz || c.definition }}</span>
              </span>
              <img
                v-if="c.imageUrl"
                :src="c.imageUrl"
                alt=""
                class="size-8 rounded object-cover shrink-0"
              >
            </button>
            <button
              type="button"
              class="absolute top-1 end-1 grid place-items-center size-6 rounded-md bg-default text-muted opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:text-error transition-opacity cursor-pointer"
              :aria-label="`${t('studio.deleteCard')}: ${c.term}`"
              @click="deleteCard(c)"
            >
              <UIcon
                name="i-lucide-trash-2"
                class="size-3.5"
              />
            </button>
          </div>
        </li>
        <li
          v-if="selected === 'new'"
          class="shrink-0 w-44 lg:w-full rounded-lg border-2 border-dashed border-primary bg-primary/5 p-2"
        >
          <p class="text-[11px] font-bold text-primary">
            {{ deck.cards.length + 1 }} · {{ t('studio.newCardSlide') }}
          </p>
          <p class="text-xs font-extrabold text-highlighted truncate mt-0.5">
            {{ card.term || t('studio.startTypingTerm') }}
          </p>
        </li>
      </ol>
      <div class="p-2.5 border-t border-default bg-default flex lg:flex-col gap-2">
        <UButton
          :label="t('studio.addCard')"
          icon="i-lucide-plus"
          block
          size="sm"
          data-testid="deck-new-card"
          @click="select('new')"
        />
        <UButton
          :label="t('studio.aiCreate')"
          icon="i-lucide-sparkles"
          color="neutral"
          variant="outline"
          block
          size="sm"
          data-testid="deck-ai-generate"
          @click="openAi('generate')"
        />
      </div>
    </template>

    <template #canvas>
      <form
        class="w-full max-w-5xl flex flex-col gap-4"
        @submit.prevent="selected === 'new' ? addCard() : autosave()"
      >
        <div class="rounded-lg bg-white text-slate-900 shadow-lg px-4 py-3 flex items-center gap-2">
          <label
            for="card-term"
            class="sr-only"
          >{{ t('vocab.term') }}</label>
          <input
            id="card-term"
            v-model="card.term"
            type="text"
            maxlength="120"
            :placeholder="t('studio.startTypingTerm')"
            class="flex-1 min-w-0 bg-transparent text-center text-xl sm:text-2xl font-black text-slate-900 placeholder:text-slate-400 focus:outline-none"
            data-testid="studio-card-term"
            @blur="autosave"
          >
          <UButton
            v-if="card.term.trim()"
            icon="i-lucide-volume-2"
            color="neutral"
            variant="ghost"
            size="sm"
            :aria-label="t('game.listen')"
            @click="speakWord(card.term)"
          />
        </div>

        <div class="grid sm:grid-cols-[11rem_1fr] gap-3 items-stretch">
          <div class="rounded-lg bg-white/90 shadow-lg p-2 text-slate-900">
            <AuthoringImageSlot
              v-model="card.imageUrl"
              :label="t('authoring.deck.picture')"
              :suggest="card.term"
              shape="square"
              hide-label
            />
          </div>
          <div class="rounded-lg bg-white/95 text-slate-900 shadow-lg p-4 flex flex-col gap-3">
            <label class="flex flex-col gap-1">
              <span class="text-xs font-bold text-slate-600">{{ t('vocab.definition') }} <span class="text-rose-600">*</span></span>
              <textarea
                v-model="card.definition"
                rows="2"
                maxlength="400"
                :placeholder="t('studio.definitionPlaceholder')"
                class="w-full resize-none rounded-md bg-slate-100 px-3 py-2 text-sm font-semibold text-slate-900 placeholder:text-slate-400 focus:outline-2 focus:outline-slate-900"
                @blur="autosave"
              />
            </label>
            <label class="flex flex-col gap-1">
              <span class="text-xs font-bold text-slate-600">{{ t('vocab.example') }}</span>
              <input
                v-model="card.example"
                maxlength="300"
                :placeholder="t('studio.examplePlaceholder')"
                class="w-full rounded-md bg-slate-100 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-2 focus:outline-slate-900"
                @blur="autosave"
              >
            </label>
          </div>
        </div>

        <div class="grid sm:grid-cols-2 gap-3">
          <label
            v-for="(tile, i) in tiles"
            :key="tile.key"
            class="rounded-lg bg-white text-slate-900 shadow-md p-2 flex items-center gap-2.5 focus-within:ring-3 focus-within:ring-white/60"
          >
            <span
              class="grid place-items-center w-10 h-12 rounded-md shrink-0"
              :class="KAHOOT_TILES[i]!.bg"
            >
              <GameTileShape
                :index="i"
                class="size-5"
              />
            </span>
            <span class="flex-1 min-w-0">
              <span class="block text-[11px] font-bold text-slate-500">{{ tile.label }}</span>
              <input
                v-model="card[tile.key]"
                type="text"
                maxlength="200"
                :lang="tile.lang"
                :placeholder="tile.placeholder"
                class="w-full bg-transparent text-sm font-bold text-slate-900 placeholder:text-slate-400 focus:outline-none"
                @blur="autosave"
              >
            </span>
          </label>
        </div>

        <div
          v-if="selected === 'new'"
          class="flex justify-center pt-1"
        >
          <UButton
            type="submit"
            :label="t('studio.addToDeck')"
            icon="i-lucide-plus"
            size="lg"
            color="neutral"
            class="bg-slate-900 text-white hover:bg-slate-800 px-8 font-extrabold shadow-lg"
            :loading="adding"
            :disabled="!ready"
            data-testid="studio-save-card"
          />
        </div>
      </form>
    </template>

    <template #ai>
      <p class="text-sm text-toned">
        {{ t('authoring.deck.aiText') }}
      </p>
      <button
        v-for="m in (['generate', 'import'] as const)"
        :key="m"
        type="button"
        class="rounded-lg ring-1 ring-default hover:ring-primary p-3 text-start flex items-start gap-3 transition cursor-pointer bg-default focus-visible:outline-2 focus-visible:outline-primary"
        :data-testid="m === 'import' ? 'deck-ai-import' : undefined"
        @click="openAi(m)"
      >
        <span class="grid place-items-center size-9 rounded-lg bg-primary/10 text-primary shrink-0">
          <UIcon
            :name="m === 'generate' ? 'i-lucide-sparkles' : 'i-lucide-file-text'"
            class="size-5"
          />
        </span>
        <span class="min-w-0">
          <span class="block font-bold text-sm text-highlighted">{{ m === 'generate' ? t('studio.topicToDeck') : t('studio.textToDeck') }}</span>
          <span class="block text-xs text-muted mt-0.5">{{ m === 'generate' ? t('studio.topicToDeckDesc') : t('studio.textToDeckDesc') }}</span>
        </span>
      </button>
    </template>

    <template #properties>
      <dl class="grid grid-cols-2 gap-2 text-sm">
        <div class="rounded-lg bg-elevated/60 p-2.5">
          <dt class="text-xs text-muted">
            {{ t('authoring.items.DECK') }}
          </dt>
          <dd class="text-lg font-extrabold text-highlighted tabular-nums">
            {{ deck.cards.length }}
          </dd>
        </div>
        <div class="rounded-lg bg-elevated/60 p-2.5">
          <dt class="text-xs text-muted">
            {{ t('authoring.level') }}
          </dt>
          <dd class="text-lg font-extrabold text-highlighted">
            {{ levelLabel }}
          </dd>
        </div>
      </dl>
      <UAlert
        v-if="tooFew"
        color="warning"
        variant="soft"
        icon="i-lucide-info"
        :description="tooFew"
      />
      <div class="flex flex-col gap-2">
        <p class="text-xs font-bold text-muted">
          {{ t('authoring.visibility') }}
        </p>
        <AuthoringVisibilityChoice
          :model-value="normalizeVisibility(deck.visibility)"
          compact
          @update:model-value="patchDeck({ visibility: $event })"
        />
      </div>
      <UFormField :label="t('vocab.category')">
        <UInputMenu
          :model-value="deck.category ?? ''"
          :items="categories"
          create-item
          class="w-full"
          @create="(v: string) => patchDeck({ category: v })"
          @update:model-value="(v: string) => patchDeck({ category: v || null })"
        />
      </UFormField>
      <UButton
        :label="t('authoring.studio.allSettings')"
        icon="i-lucide-settings-2"
        color="neutral"
        variant="outline"
        size="sm"
        block
        @click="openSettings('basic')"
      />
    </template>

    <template #results>
      <div class="p-4 sm:p-6 flex flex-col gap-8">
        <AuthoringHomeworkList
          :id="deck.id"
          ref="homework"
          kind="DECK"
          @assign="assignOpen = true"
        />
        <section class="flex flex-col gap-3">
          <h2 class="text-base font-extrabold text-highlighted">
            {{ t('authoring.results.plays') }}
          </h2>
          <VocabDeckStats :deck-id="deck.id" />
        </section>
      </div>
    </template>
  </AuthoringStudioShell>

  <AuthoringSettingsModal
    v-model:open="settingsOpen"
    v-model:tab="settingsTab"
    kind="DECK"
    :value="settings"
    :saving="settingsSaving"
    @save="saveSettings"
  >
    <template #extra>
      <UFormField :label="t('vocab.category')">
        <UInputMenu
          v-model="extra.category"
          :items="categories"
          create-item
          class="w-full"
          @create="(v: string) => (extra.category = v)"
        />
      </UFormField>
      <UFormField
        :label="t('vocab.topic')"
        class="sm:col-span-2"
      >
        <UInput
          v-model="extra.topic"
          :maxlength="120"
          class="w-full"
        />
      </UFormField>
    </template>
  </AuthoringSettingsModal>
  <AuthoringAssignModal
    :id="deck.id"
    v-model:open="assignOpen"
    kind="DECK"
    :title="deck.title"
    :blocked="tooFew"
    @assigned="homework?.refresh()"
  />
  <VocabAiModal
    v-model:open="aiOpen"
    :mode="aiMode"
    :deck-id="deck.id"
    :defaults="{ topic: deck.topic, category: deck.category, level: deck.level }"
    @done="emit('refresh')"
  />
  <VocabLiveHostModal
    v-model:open="liveOpen"
    :deck-id="deck.id"
    :deck-title="deck.title"
    :card-count="deck.cards.length"
  />
</template>
