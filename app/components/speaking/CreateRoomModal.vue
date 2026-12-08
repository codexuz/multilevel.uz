<script setup lang="ts">
/** Opens a speaking room: what it is about, the level, how many people, how long, and how they talk. */
const props = defineProps<{ level: string }>()
const emit = defineEmits<{ close: [roomId: string | null] }>()
const { t } = useI18n()
const toast = useToast()

const form = reactive({
  title: '',
  category: 'DISCUSSION' as string,
  level: (ARENA_LEVELS as readonly string[]).includes(props.level) ? props.level : 'B1',
  maxMembers: 4 as number,
  durationMinutes: 15 as number,
  format: 'FREE' as 'FREE' | 'TURNS',
  turnSeconds: 90 as number,
  isPrivate: false,
  topicId: null as string | null
})
const { data: topics } = useFetch<{ id: string, title: string, level: string }[]>('/api/speaking/topics', { query: computed(() => ({ category: form.category })), server: false })
const topicItems = computed(() => [{ label: t('arena.randomTopic'), value: null }, ...(topics.value ?? []).map(x => ({ label: `${x.title} · ${x.level}`, value: x.id }))])
watch(() => form.category, () => (form.topicId = null))

const categories = computed(() => ROOM_CATEGORIES.map(c => ({ value: c.id, label: t(`arena.cat.${c.id}`), icon: c.icon })))
const saving = ref(false)
async function create() {
  saving.value = true
  try {
    const room = await $fetch<{ id: string }>('/api/speaking/rooms', { method: 'POST', body: { ...form, title: form.title || undefined, topicId: form.topicId || undefined } })
    emit('close', room.id)
  } catch (e: any) {
    toast.add({ title: t('arena.createFailed'), description: e?.data?.message, color: 'error' })
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <UModal
    :title="t('arena.createTitle')"
    :description="t('arena.createText')"
    :ui="{ content: 'max-w-2xl', footer: 'justify-end' }"
    @update:open="(v: boolean) => !v && emit('close', null)"
  >
    <template #body>
      <div class="flex flex-col gap-5">
        <UFormField :label="t('arena.roomType')">
          <div class="grid grid-cols-2 sm:grid-cols-3 gap-2">
            <button
              v-for="c in categories"
              :key="c.value"
              type="button"
              class="flex items-center gap-2.5 rounded-xl px-3 py-2.5 ring text-left text-sm transition-colors"
              :class="form.category === c.value ? 'ring-primary bg-primary/10 text-highlighted font-semibold' : 'ring-default hover:bg-elevated/60'"
              :data-testid="`arena-cat-${c.value}`"
              @click="form.category = c.value"
            >
              <UIcon
                :name="c.icon"
                class="size-4 shrink-0"
                :class="form.category === c.value ? 'text-primary' : 'text-muted'"
              />
              {{ c.label }}
            </button>
          </div>
        </UFormField>

        <div class="grid sm:grid-cols-2 gap-4">
          <UFormField :label="t('arena.topic')">
            <USelect
              v-model="form.topicId"
              :items="topicItems"
              class="w-full"
            />
          </UFormField>
          <UFormField
            :label="t('arena.roomName')"
            :hint="t('arena.optional')"
          >
            <UInput
              v-model="form.title"
              :maxlength="60"
              :placeholder="t('arena.roomNamePh')"
              class="w-full"
            />
          </UFormField>
        </div>

        <div class="grid sm:grid-cols-3 gap-4">
          <UFormField :label="t('arena.level')">
            <UFieldGroup class="w-full">
              <UButton
                v-for="l in ARENA_LEVELS"
                :key="l"
                :label="l"
                :color="form.level === l ? 'primary' : 'neutral'"
                :variant="form.level === l ? 'solid' : 'outline'"
                class="flex-1 justify-center"
                @click="form.level = l"
              />
            </UFieldGroup>
          </UFormField>
          <UFormField :label="t('arena.people')">
            <UFieldGroup class="w-full">
              <UButton
                v-for="n in ROOM_SIZES"
                :key="n"
                :label="String(n)"
                :color="form.maxMembers === n ? 'primary' : 'neutral'"
                :variant="form.maxMembers === n ? 'solid' : 'outline'"
                class="flex-1 justify-center"
                @click="form.maxMembers = n"
              />
            </UFieldGroup>
          </UFormField>
          <UFormField :label="t('arena.minutes')">
            <UFieldGroup class="w-full">
              <UButton
                v-for="n in ROOM_MINUTES"
                :key="n"
                :label="`${n}`"
                :color="form.durationMinutes === n ? 'primary' : 'neutral'"
                :variant="form.durationMinutes === n ? 'solid' : 'outline'"
                class="flex-1 justify-center"
                @click="form.durationMinutes = n"
              />
            </UFieldGroup>
          </UFormField>
        </div>

        <div class="grid sm:grid-cols-2 gap-4">
          <UFormField :label="t('arena.format')">
            <div class="flex flex-col gap-2">
              <label
                v-for="f in (['FREE', 'TURNS'] as const)"
                :key="f"
                class="flex gap-3 items-start rounded-xl ring px-3 py-2.5 cursor-pointer"
                :class="form.format === f ? 'ring-primary bg-primary/5' : 'ring-default'"
              >
                <input
                  v-model="form.format"
                  type="radio"
                  :value="f"
                  class="mt-1 accent-(--ui-primary)"
                >
                <span>
                  <span class="block text-sm font-semibold text-highlighted">{{ t(`arena.format${f}`) }}</span>
                  <span class="block text-xs text-muted">{{ t(`arena.format${f}Text`) }}</span>
                </span>
              </label>
            </div>
          </UFormField>
          <div class="flex flex-col gap-4">
            <UFormField
              v-if="form.format === 'TURNS'"
              :label="t('arena.turnLength')"
            >
              <UFieldGroup class="w-full">
                <UButton
                  v-for="n in TURN_SECONDS"
                  :key="n"
                  :label="t('arena.seconds', { n })"
                  :color="form.turnSeconds === n ? 'primary' : 'neutral'"
                  :variant="form.turnSeconds === n ? 'solid' : 'outline'"
                  class="flex-1 justify-center"
                  @click="form.turnSeconds = n"
                />
              </UFieldGroup>
            </UFormField>
            <UFormField :label="t('arena.whoCanJoin')">
              <div class="flex items-center justify-between gap-3 rounded-xl ring ring-default px-3 py-2.5">
                <span class="text-sm">
                  <span class="block font-medium text-highlighted">{{ form.isPrivate ? t('arena.private') : t('arena.public') }}</span>
                  <span class="block text-xs text-muted">{{ form.isPrivate ? t('arena.privateText') : t('arena.publicText') }}</span>
                </span>
                <USwitch v-model="form.isPrivate" />
              </div>
            </UFormField>
          </div>
        </div>
      </div>
    </template>
    <template #footer>
      <UButton
        :label="t('common.cancel')"
        color="neutral"
        variant="ghost"
        @click="emit('close', null)"
      />
      <UButton
        :label="t('arena.openRoom')"
        icon="i-lucide-door-open"
        :loading="saving"
        data-testid="arena-create-submit"
        @click="create"
      />
    </template>
  </UModal>
</template>
