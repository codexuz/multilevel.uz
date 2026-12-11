<script setup lang="ts">
/**
 * Catalogue order (admins): an exam's published public tests in the order students see them on
 * /tests. Drag a row by its handle (mouse or finger), or move it with its buttons (keyboard,
 * phones), then save. Tests published later, or pinned, come first until they are arranged.
 */
interface Row { id: string, slug: string, title: string, access: string, category: string | null, module: string, pinned: boolean, arranged: boolean }

const props = defineProps<{ exam: Exam }>()
const open = defineModel<boolean>('open', { default: false })
const toast = useToast()

const rows = ref<Row[]>([])
const saved = ref<string[]>([])
const loading = ref(false)
const saving = ref(false)
const dirty = computed(() => rows.value.map(r => r.id).join() !== saved.value.join())
const examName = computed(() => (props.exam === 'IELTS' ? 'IELTS' : 'Multilevel'))

async function load() {
  loading.value = true
  try {
    rows.value = await $fetch<Row[]>('/api/admin/tests/order', { query: { exam: props.exam } })
    saved.value = rows.value.map(r => r.id)
  } catch (e) {
    toast.add({ title: 'Could not load the tests', description: errorMessage(e), color: 'error' })
  } finally {
    loading.value = false
  }
}
watch(open, (v) => { if (v) load() }, { immediate: true })

async function save() {
  saving.value = true
  try {
    await $fetch('/api/admin/tests/order', { method: 'PUT', body: { ids: rows.value.map(r => r.id) } })
    saved.value = rows.value.map(r => r.id)
    for (const r of rows.value) r.arranged = true
    toast.add({ title: 'Catalogue order saved', description: `${examName.value} tests show in this order on /tests.`, color: 'success' })
  } catch (e) {
    toast.add({ title: 'Not saved', description: errorMessage(e), color: 'error' })
  } finally {
    saving.value = false
  }
}

function move(from: number, to: number) {
  const list = rows.value
  if (from === to || to < 0 || to >= list.length) return
  const [r] = list.splice(from, 1)
  list.splice(to, 0, r!)
}
/** Moves a row with a button and keeps focus on the same button of the moved row. */
async function nudge(i: number, to: number, which: string) {
  const id = rows.value[i]?.id
  move(i, to)
  await nextTick()
  document.querySelector<HTMLElement>(`[data-row="${id}"] [data-move="${which}"]`)?.focus()
}

// ── Dragging by the handle with pointer events (mouse, pen and touch alike) ──
const list = ref<HTMLElement | null>(null)
const dragId = ref<string | null>(null)
let scrollTimer: ReturnType<typeof setInterval> | null = null
let lastY = 0

function onDown(e: PointerEvent, id: string) {
  if (e.button !== 0) return
  e.preventDefault()
  dragId.value = id
  lastY = e.clientY
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp, { once: true })
  window.addEventListener('pointercancel', onUp, { once: true })
  scrollTimer = setInterval(autoScroll, 30)
}
function onMove(e: PointerEvent) {
  lastY = e.clientY
  place()
}
/** Puts the dragged row where the pointer is: before the first row whose middle is below it. */
function place() {
  const el = list.value
  const id = dragId.value
  if (!el || !id) return
  const from = rows.value.findIndex(r => r.id === id)
  const items = [...el.querySelectorAll<HTMLElement>('[data-row]')]
  let to = items.length - 1
  for (let i = 0; i < items.length; i++) {
    const box = items[i]!.getBoundingClientRect()
    if (lastY < box.top + box.height / 2) {
      to = i > from ? i - 1 : i
      break
    }
  }
  move(from, to)
}
/** Near the top or bottom of the scrolling panel, it scrolls on its own while dragging. */
function autoScroll() {
  const box = list.value?.closest('[data-slot="body"]') as HTMLElement | null
  if (!box) return
  const r = box.getBoundingClientRect()
  const edge = 56
  const dy = lastY < r.top + edge ? -12 : lastY > r.bottom - edge ? 12 : 0
  if (dy) {
    box.scrollTop += dy
    place()
  }
}
function onUp() {
  dragId.value = null
  window.removeEventListener('pointermove', onMove)
  if (scrollTimer) clearInterval(scrollTimer)
  scrollTimer = null
}
onBeforeUnmount(onUp)
</script>

<template>
  <USlideover
    v-model:open="open"
    :title="`Catalogue order · ${examName}`"
    description="Drag the tests into the order students see on /tests, then save. New and pinned tests come first until you place them."
    :ui="{ content: 'sm:max-w-xl', body: 'p-0 sm:p-0' }"
  >
    <template #body>
      <div
        v-if="loading"
        class="p-6 grid gap-2"
      >
        <USkeleton
          v-for="i in 8"
          :key="i"
          class="h-12 rounded-lg"
        />
      </div>
      <UEmpty
        v-else-if="!rows.length"
        icon="i-lucide-list-ordered"
        title="No published tests"
        :description="`Published public ${examName} tests show here to arrange.`"
        class="m-6"
      />
      <ol
        v-else
        ref="list"
        class="p-3 sm:p-4 grid grid-cols-[minmax(0,1fr)] gap-1.5 select-none"
        aria-label="Tests in catalogue order"
        data-testid="catalogue-order"
      >
        <li
          v-for="(r, i) in rows"
          :key="r.id"
          :data-row="r.id"
          class="flex items-center gap-1 sm:gap-2 min-w-0 rounded-lg ring ring-default bg-default px-1.5 sm:px-2 py-1.5 transition-shadow"
          :class="dragId === r.id ? 'ring-2 ring-primary shadow-lg relative z-10' : ''"
        >
          <button
            type="button"
            class="shrink-0 grid place-items-center size-8 rounded-md text-muted hover:text-highlighted hover:bg-elevated cursor-grab active:cursor-grabbing touch-none"
            :aria-label="`Drag ${r.title}`"
            :data-testid="`order-handle-${i}`"
            @pointerdown="onDown($event, r.id)"
          >
            <UIcon
              name="i-lucide-grip-vertical"
              class="size-4"
            />
          </button>
          <span class="w-6 sm:w-7 text-right text-xs tabular-nums text-dimmed shrink-0">{{ i + 1 }}</span>
          <div class="flex-1 min-w-0">
            <p
              class="text-sm font-medium text-highlighted line-clamp-2 sm:truncate"
              :title="r.title"
            >
              {{ r.title }}
            </p>
            <div class="flex flex-wrap items-center gap-1 mt-0.5">
              <UBadge
                :label="r.access === 'PREMIUM' ? 'Premium' : 'Free'"
                :color="r.access === 'PREMIUM' ? 'warning' : 'success'"
                variant="subtle"
                size="xs"
              />
              <UBadge
                v-if="r.module !== 'MULTILEVEL'"
                :label="r.module === 'GENERAL_TRAINING' ? 'General' : 'Academic'"
                color="neutral"
                variant="subtle"
                size="xs"
              />
              <UBadge
                v-if="r.pinned && !r.arranged"
                label="Pinned"
                icon="i-lucide-pin"
                color="primary"
                variant="subtle"
                size="xs"
              />
              <UBadge
                v-else-if="!r.arranged"
                label="Not placed yet"
                color="neutral"
                variant="outline"
                size="xs"
              />
            </div>
          </div>
          <div class="flex items-center shrink-0">
            <UButton
              icon="i-lucide-chevrons-up"
              size="xs"
              color="neutral"
              variant="ghost"
              :disabled="i === 0"
              :aria-label="`Move ${r.title} to the top`"
              data-move="top"
              class="max-sm:hidden"
              @click="nudge(i, 0, 'top')"
            />
            <UButton
              icon="i-lucide-chevron-up"
              size="xs"
              color="neutral"
              variant="ghost"
              :disabled="i === 0"
              :aria-label="`Move ${r.title} up`"
              data-move="up"
              @click="nudge(i, i - 1, 'up')"
            />
            <UButton
              icon="i-lucide-chevron-down"
              size="xs"
              color="neutral"
              variant="ghost"
              :disabled="i === rows.length - 1"
              :aria-label="`Move ${r.title} down`"
              data-move="down"
              @click="nudge(i, i + 1, 'down')"
            />
          </div>
        </li>
      </ol>
    </template>
    <template #footer>
      <div class="flex w-full items-center gap-2">
        <span class="text-xs text-muted">{{ rows.length }} tests{{ dirty ? ' · not saved' : '' }}</span>
        <div class="ms-auto flex gap-2">
          <UButton
            v-if="dirty"
            label="Undo"
            color="neutral"
            variant="ghost"
            @click="rows = saved.map(id => rows.find(r => r.id === id)!)"
          />
          <UButton
            label="Save order"
            icon="i-lucide-check"
            :loading="saving"
            :disabled="!dirty"
            data-testid="order-save"
            @click="save"
          />
        </div>
      </div>
    </template>
  </USlideover>
</template>
