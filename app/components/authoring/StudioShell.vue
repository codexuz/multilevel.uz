<script setup lang="ts">
import type { ContentKind, Visibility } from '#shared/utils/authoring'
import type { KahootThemeId } from '#shared/utils/kahoot-themes'

/**
 * The one studio frame that decks and grammar topics are written in. The top bar holds the title with
 * its settings, Private/Public, the save state, Preview and Assign. Under it are the slides rail, the
 * themed canvas and the inspector (AI, Themes, Properties). The Results view (homework and play
 * stats) replaces the workspace.
 */
const title = defineModel<string>('title', { required: true })
const view = defineModel<'create' | 'results'>('view', { default: 'create' })
const panel = defineModel<'ai' | 'themes' | 'properties' | null>('panel', { default: 'properties' })
const props = defineProps<{
  kind: ContentKind
  visibility: Visibility
  theme: KahootThemeId
  backgroundUrl?: string | null
  saveState: 'idle' | 'saving' | 'saved' | 'error'
  back: string
  previewTo?: string | null
  /** A note under the visibility chip, e.g. "Featured on Grammar Island". */
  badge?: { label: string, icon: string, color: 'primary' | 'success' | 'warning' | 'error' | 'neutral' } | null
  titlePlaceholder: string
  /** More entries for the top bar's menu (e.g. the worksheet PDF, suggesting for the Grammar Island). */
  extraMenu?: Array<{ label: string, icon: string, onSelect: () => void, disabled?: boolean }>
}>()
const emit = defineEmits<{
  saveTitle: []
  settings: [tab?: 'basic' | 'sharing']
  assign: []
  theme: [id: KahootThemeId]
  remove: []
}>()
const { t } = useI18n()
const meta = computed(() => CONTENT_META[props.kind])
const canvas = computed(() => canvasBackground(props.theme, props.backgroundUrl))

const tools = computed(() => [
  { id: 'ai' as const, icon: 'i-lucide-sparkles', label: t('authoring.studio.ai') },
  { id: 'themes' as const, icon: 'i-lucide-palette', label: t('authoring.studio.themes') },
  { id: 'properties' as const, icon: 'i-lucide-sliders-horizontal', label: t('authoring.studio.properties') }
])
function toggle(id: 'ai' | 'themes' | 'properties') {
  panel.value = panel.value === id ? null : id
}
const menu = computed(() => [[
  { label: t('authoring.studio.settings'), icon: 'i-lucide-settings-2', onSelect: () => emit('settings', 'basic') },
  ...(props.previewTo ? [{ label: t('authoring.studio.preview'), icon: 'i-lucide-play', to: props.previewTo, class: 'sm:hidden' }] : []),
  ...(props.extraMenu ?? [])
], [
  { label: props.kind === 'DECK' ? t('authoring.deleteDeck') : t('authoring.deleteTopic'), icon: 'i-lucide-trash-2', color: 'error' as const, onSelect: () => emit('remove') }
]])
</script>

<template>
  <div class="flex flex-col bg-default shrink-0 lg:shrink lg:flex-1 lg:min-h-0 lg:overflow-hidden">
    <header class="flex flex-wrap items-center gap-2 px-3 sm:px-4 py-2.5 border-b border-default shrink-0">
      <UDashboardSidebarToggle
        size="sm"
        variant="ghost"
        color="neutral"
        class="lg:hidden"
      />
      <UButton
        icon="i-lucide-arrow-left"
        color="neutral"
        variant="ghost"
        size="sm"
        :to="back"
        :aria-label="t('authoring.backToLibrary')"
      />
      <span
        class="hidden sm:grid place-items-center size-8 rounded-lg shrink-0"
        :class="meta.tint"
        :title="kind === 'DECK' ? t('authoring.kind.DECK') : t('authoring.kind.GRAMMAR')"
      >
        <UIcon
          :name="meta.icon"
          class="size-4"
        />
      </span>
      <div class="flex items-stretch rounded-lg ring-1 ring-default bg-elevated/40 overflow-hidden min-w-0 flex-1 max-w-md">
        <label
          class="sr-only"
          for="studio-title"
        >{{ t('authoring.title') }}</label>
        <input
          id="studio-title"
          v-model="title"
          :maxlength="TITLE_MAX"
          :placeholder="titlePlaceholder"
          class="flex-1 min-w-0 bg-transparent px-3 py-1.5 text-sm font-bold text-highlighted placeholder:text-dimmed focus:outline-none"
          data-testid="studio-title"
          @blur="emit('saveTitle')"
          @keydown.enter="($event.target as HTMLInputElement).blur()"
        >
        <button
          type="button"
          class="px-3 text-xs font-bold text-toned border-s border-default hover:bg-elevated hover:text-highlighted transition-colors cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
          data-testid="studio-settings-btn"
          @click="emit('settings', 'basic')"
        >
          {{ t('authoring.studio.settings') }}
        </button>
      </div>
      <button
        type="button"
        class="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold ring-1 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-primary"
        :class="visibility === 'PUBLIC' ? 'text-success ring-success/30 bg-success/10 hover:bg-success/15' : 'text-toned ring-default bg-elevated/50 hover:bg-elevated'"
        :aria-label="t('authoring.changeVisibility')"
        data-testid="studio-visibility"
        @click="emit('settings', 'sharing')"
      >
        <UIcon
          :name="visibility === 'PUBLIC' ? 'i-lucide-globe' : 'i-lucide-lock'"
          class="size-3.5"
        />
        {{ visibility === 'PUBLIC' ? t('authoring.public') : t('authoring.private') }}
      </button>
      <UBadge
        v-if="badge"
        :label="badge.label"
        :icon="badge.icon"
        :color="badge.color"
        variant="subtle"
        class="hidden md:inline-flex"
      />
      <span
        class="hidden md:inline-flex items-center gap-1 text-xs text-muted min-w-[5.5rem]"
        aria-live="polite"
      >
        <template v-if="saveState === 'saving'">
          <UIcon
            name="i-lucide-loader-circle"
            class="size-3.5 animate-spin"
          />{{ t('authoring.studio.saving') }}
        </template>
        <template v-else-if="saveState === 'saved'">
          <UIcon
            name="i-lucide-cloud-check"
            class="size-3.5"
          />{{ t('authoring.studio.saved') }}
        </template>
        <template v-else-if="saveState === 'error'">
          <span class="text-error inline-flex items-center gap-1"><UIcon
            name="i-lucide-cloud-alert"
            class="size-3.5"
          />{{ t('authoring.studio.notSaved') }}</span>
        </template>
      </span>

      <div class="flex items-center gap-1.5 ms-auto">
        <div
          class="inline-flex rounded-lg ring-1 ring-default p-0.5 bg-elevated/40"
          role="tablist"
        >
          <button
            v-for="v in (['create', 'results'] as const)"
            :key="v"
            type="button"
            role="tab"
            :aria-selected="view === v"
            class="px-2.5 py-1 rounded-md text-xs font-bold transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-primary"
            :class="view === v ? 'bg-default text-highlighted shadow-xs' : 'text-muted hover:text-highlighted'"
            :data-testid="`studio-view-${v}`"
            @click="view = v"
          >
            {{ v === 'create' ? t('authoring.studio.create') : t('authoring.studio.results') }}
          </button>
        </div>
        <slot name="actions" />
        <UButton
          v-if="previewTo"
          :label="t('authoring.studio.preview')"
          icon="i-lucide-play"
          color="neutral"
          variant="outline"
          size="sm"
          :to="previewTo"
          class="hidden sm:inline-flex"
        />
        <UButton
          :label="t('authoring.assign.button')"
          icon="i-lucide-send"
          size="sm"
          data-testid="studio-assign"
          @click="emit('assign')"
        />
        <UDropdownMenu
          :items="menu"
          :content="{ align: 'end' }"
        >
          <UButton
            icon="i-lucide-ellipsis-vertical"
            color="neutral"
            variant="ghost"
            size="sm"
            :aria-label="t('authoring.studio.more')"
            data-testid="studio-menu"
          />
        </UDropdownMenu>
      </div>
    </header>

    <div
      v-if="view === 'results'"
      class="flex-1 lg:min-h-0 lg:overflow-y-auto"
    >
      <slot name="results" />
    </div>

    <div
      v-else
      class="flex-1 grid grid-cols-[minmax(0,1fr)] lg:grid-cols-[14rem_minmax(0,1fr)_auto] lg:min-h-0"
    >
      <aside
        class="border-b lg:border-b-0 lg:border-e border-default bg-elevated/30 flex flex-col max-h-64 lg:max-h-none lg:min-h-0"
        :aria-label="t('authoring.studio.slides')"
      >
        <slot name="rail" />
      </aside>

      <main
        class="relative min-w-0 p-4 sm:p-6 lg:p-8 flex flex-col items-center overflow-y-auto min-h-[28rem] lg:min-h-0 *:my-auto"
        :style="{ background: canvas }"
      >
        <slot name="canvas" />
      </main>

      <div class="flex flex-col-reverse lg:flex-row border-t lg:border-t-0 lg:border-s border-default bg-default lg:min-h-0">
        <aside
          v-if="panel"
          class="w-full lg:w-72 p-4 lg:border-e border-default flex flex-col gap-4 lg:overflow-y-auto lg:min-h-0"
          :aria-label="tools.find(x => x.id === panel)?.label"
        >
          <div class="flex items-center justify-between">
            <h2 class="font-extrabold text-sm text-highlighted flex items-center gap-1.5">
              <UIcon
                :name="tools.find(x => x.id === panel)!.icon"
                class="size-4 text-primary"
              />
              {{ tools.find(x => x.id === panel)?.label }}
            </h2>
            <UButton
              icon="i-lucide-x"
              color="neutral"
              variant="ghost"
              size="xs"
              :aria-label="t('common.close')"
              @click="panel = null"
            />
          </div>

          <div
            v-if="panel === 'themes'"
            class="grid grid-cols-2 gap-2.5"
          >
            <button
              v-for="th in KAHOOT_THEMES"
              :key="th.id"
              type="button"
              class="rounded-lg overflow-hidden ring-2 transition cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              :class="theme === th.id ? 'ring-primary' : 'ring-transparent hover:ring-accented'"
              :aria-pressed="theme === th.id"
              @click="emit('theme', th.id)"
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
            <p
              v-if="backgroundUrl"
              class="col-span-2 text-xs text-muted"
            >
              {{ t('authoring.studio.backgroundOverTheme') }}
            </p>
          </div>
          <slot
            v-else-if="panel === 'ai'"
            name="ai"
          />
          <slot
            v-else
            name="properties"
          />
        </aside>

        <nav
          class="flex lg:flex-col items-center gap-1 p-1.5 lg:w-16 bg-elevated/30 shrink-0"
          :aria-label="t('authoring.studio.tools')"
        >
          <button
            v-for="tool in tools"
            :key="tool.id"
            type="button"
            class="flex-1 lg:flex-none w-full py-2 rounded-lg flex flex-col items-center gap-1 text-[10px] font-bold transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-primary"
            :class="panel === tool.id ? 'bg-primary/10 text-primary' : 'text-muted hover:text-highlighted hover:bg-elevated'"
            :aria-pressed="panel === tool.id"
            :data-testid="`studio-tool-${tool.id}`"
            @click="toggle(tool.id)"
          >
            <UIcon
              :name="tool.icon"
              class="size-4"
            />
            <span>{{ tool.label }}</span>
          </button>
        </nav>
      </div>
    </div>
  </div>
</template>
