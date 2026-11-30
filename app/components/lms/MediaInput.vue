<script setup lang="ts">
import type { LmsMedia } from '#shared/utils/lms'
import { uploadFile } from '~/services/http'

/**
 * One piece of question content a teacher writes: text, with an optional picture and/or sound
 * (a choice, a side of a matching pair, a card to sort).
 */
const model = defineModel<LmsMedia>({ required: true })
defineProps<{ placeholder?: string, noAudio?: boolean }>()
const { t } = useI18n()
const toast = useToast()
const busy = ref<'image' | 'audio' | null>(null)
const imageInput = ref<HTMLInputElement>()
const audioInput = ref<HTMLInputElement>()

async function upload(kind: 'image' | 'audio', e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  busy.value = kind
  try {
    const up = await uploadFile(file, { purpose: kind === 'image' ? 'course-image' : 'course-audio' })
    model.value = { ...model.value, [kind === 'image' ? 'imageRef' : 'audioRef']: up.url }
  } catch (err) {
    toast.add({ title: t('courses.notUploaded'), description: errorMessage(err), color: 'error' })
  } finally {
    busy.value = null
  }
}
const clear = (kind: 'imageRef' | 'audioRef') => { model.value = { ...model.value, [kind]: null } }
</script>

<template>
  <div class="flex-1 min-w-0 flex flex-col gap-1.5">
    <div class="flex items-center gap-1">
      <UInput
        :model-value="model.text"
        :placeholder="placeholder"
        class="flex-1 min-w-0"
        @update:model-value="model = { ...model, text: String($event ?? '') }"
      />
      <UTooltip :text="t('qe.addPicture')">
        <UButton
          icon="i-lucide-image-plus"
          size="sm"
          :color="model.imageRef ? 'primary' : 'neutral'"
          :variant="model.imageRef ? 'soft' : 'ghost'"
          :loading="busy === 'image'"
          :aria-label="t('qe.addPicture')"
          @click="imageInput?.click()"
        />
      </UTooltip>
      <UTooltip
        v-if="!noAudio"
        :text="t('qe.addSound')"
      >
        <UButton
          icon="i-lucide-audio-lines"
          size="sm"
          :color="model.audioRef ? 'primary' : 'neutral'"
          :variant="model.audioRef ? 'soft' : 'ghost'"
          :loading="busy === 'audio'"
          :aria-label="t('qe.addSound')"
          @click="audioInput?.click()"
        />
      </UTooltip>
      <input
        ref="imageInput"
        type="file"
        accept="image/*"
        class="hidden"
        @change="upload('image', $event)"
      >
      <input
        ref="audioInput"
        type="file"
        accept="audio/*"
        class="hidden"
        @change="upload('audio', $event)"
      >
    </div>
    <div
      v-if="model.imageRef || model.audioRef"
      class="flex items-center gap-2 flex-wrap"
    >
      <span
        v-if="model.imageRef"
        class="relative inline-block"
      >
        <img
          :src="mediaUrl(model.imageRef)"
          alt=""
          class="h-12 w-16 rounded-md object-cover ring ring-default"
        >
        <button
          type="button"
          class="absolute -top-1.5 -right-1.5 size-5 rounded-full bg-default ring ring-default grid place-items-center cursor-pointer"
          :aria-label="t('common.remove')"
          @click="clear('imageRef')"
        >
          <UIcon
            name="i-lucide-x"
            class="size-3"
          />
        </button>
      </span>
      <span
        v-if="model.audioRef"
        class="flex items-center gap-1 min-w-0 flex-1"
      >
        <AudioPlayer
          :src="mediaUrl(model.audioRef)"
          compact
          class="flex-1 min-w-0"
        />
        <UButton
          icon="i-lucide-x"
          size="xs"
          color="neutral"
          variant="ghost"
          :aria-label="t('common.remove')"
          @click="clear('audioRef')"
        />
      </span>
    </div>
  </div>
</template>
