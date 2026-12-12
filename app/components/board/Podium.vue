<script setup lang="ts">
/**
 * The top three on a podium drawn in perspective: each block has a lit top face, a shaded front
 * with its place, and a soft shadow on the floor; the winners stand on the top faces with their
 * medal ring, name, XP and how their place moved since yesterday. Second on the left, third on
 * the right. The blocks rise when the board loads.
 */
interface Row { name: string, avatarUrl: string | null, xp: number, move: number | null, me: boolean }
const props = defineProps<{ rows: Row[] }>()
const { t } = useI18n()

// The drawing: 300 wide, 112 high, the floor at 108; the eye above the middle.
const W = 300
const H = 112
const FLOOR = 108
const VP = { x: W / 2, y: -260 }
const K = 0.055
const back = (x: number, y: number) => ({ x: x + K * (VP.x - x), y: y + K * (VP.y - y) })
const pt = (p: { x: number, y: number }) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`

const BLOCKS = [
  { place: 2, x0: 6, x1: 102, h: 52 },
  { place: 1, x0: 102, x1: 198, h: 74 },
  { place: 3, x0: 198, x1: 294, h: 38 }
].map((b) => {
  const top = FLOOR - b.h
  const bl = back(b.x0, top)
  const br = back(b.x1, top)
  return {
    ...b,
    top,
    front: `${b.x0},${top} ${b.x1},${top} ${b.x1},${FLOOR} ${b.x0},${FLOOR}`,
    lid: `${b.x0},${top} ${b.x1},${top} ${pt(br)} ${pt(bl)}`,
    /** How high above the drawing's bottom the top face's back edge is, in hundredths of the width (cqw, for the person on it). */
    stand: ((H - bl.y) / W) * 100
  }
})
// Draw the lower blocks first, so the first place's block covers their inner edges.
const drawOrder = [BLOCKS[0]!, BLOCKS[2]!, BLOCKS[1]!]

const people = computed(() => BLOCKS.map(b => ({ ...b, row: props.rows[b.place - 1] ?? null })))
const nameOf = (r: Row) => r.name || t('board.student')
const RING: Record<number, string> = { 1: 'ring-amber-400', 2: 'ring-slate-300 dark:ring-slate-400', 3: 'ring-orange-400' }
const SIZE: Record<number, string> = { 1: 'size-16 sm:size-[4.5rem]', 2: 'size-12 sm:size-14', 3: 'size-12 sm:size-14' }
</script>

<template>
  <div
    class="podium relative mx-auto w-full max-w-lg pt-28 sm:pt-32 [container-type:inline-size]"
    data-testid="board-podium"
  >
    <svg
      :viewBox="`0 0 ${W} ${H}`"
      class="block w-full h-auto overflow-visible"
      aria-hidden="true"
    >
      <defs>
        <linearGradient
          id="podium-front"
          x1="0"
          y1="0"
          x2="0"
          y2="1"
        >
          <stop
            offset="0"
            style="stop-color: color-mix(in oklab, var(--ui-primary) 92%, white)"
          />
          <stop
            offset="1"
            style="stop-color: color-mix(in oklab, var(--ui-primary) 70%, black)"
          />
        </linearGradient>
        <linearGradient
          id="podium-lid"
          x1="0"
          y1="1"
          x2="0"
          y2="0"
        >
          <stop
            offset="0"
            style="stop-color: color-mix(in oklab, var(--ui-primary) 45%, white)"
          />
          <stop
            offset="1"
            style="stop-color: color-mix(in oklab, var(--ui-primary) 25%, white)"
          />
        </linearGradient>
        <radialGradient
          id="podium-shadow"
          cx="0.5"
          cy="0.5"
          r="0.5"
        >
          <stop
            offset="0"
            stop-color="black"
            stop-opacity="0.18"
          />
          <stop
            offset="1"
            stop-color="black"
            stop-opacity="0"
          />
        </radialGradient>
      </defs>
      <ellipse
        :cx="W / 2"
        :cy="FLOOR + 1"
        :rx="W / 2 + 6"
        ry="5"
        fill="url(#podium-shadow)"
      />
      <g
        v-for="(b, i) in drawOrder"
        :key="b.place"
        class="podium-block"
        :style="{ animationDelay: `${[120, 240, 0][i]}ms` }"
      >
        <polygon
          :points="b.lid"
          fill="url(#podium-lid)"
        />
        <polygon
          :points="b.front"
          fill="url(#podium-front)"
        />
        <!-- The front's lit top edge and its darker inner edges -->
        <line
          :x1="b.x0"
          :y1="b.top + 0.5"
          :x2="b.x1"
          :y2="b.top + 0.5"
          stroke="white"
          stroke-opacity="0.45"
        />
        <line
          v-if="b.place !== 1"
          :x1="b.place === 2 ? b.x1 - 0.5 : b.x0 + 0.5"
          :y1="b.top"
          :x2="b.place === 2 ? b.x1 - 0.5 : b.x0 + 0.5"
          :y2="FLOOR"
          stroke="black"
          stroke-opacity="0.12"
        />
        <text
          :x="(b.x0 + b.x1) / 2"
          :y="b.top + (b.place === 1 ? 38 : 30)"
          text-anchor="middle"
          fill="white"
          fill-opacity="0.92"
          :font-size="b.place === 1 ? 30 : 24"
          font-weight="800"
          style="font-variant-numeric: tabular-nums; paint-order: stroke"
          stroke="black"
          stroke-opacity="0.08"
          stroke-width="2"
        >{{ b.place }}</text>
      </g>
    </svg>

    <!-- The three standing on their blocks -->
    <div class="absolute inset-x-0 bottom-0 grid grid-cols-[96fr_96fr_96fr] px-[2%]">
      <div
        v-for="p in people"
        :key="p.place"
        class="flex flex-col items-center justify-end min-w-0 px-1"
        :style="{ paddingBottom: `${p.stand + 1}cqw` }"
      >
        <template v-if="p.row">
          <div class="relative">
            <UIcon
              v-if="p.place === 1"
              name="i-lucide-crown"
              class="absolute -top-5 left-1/2 -translate-x-1/2 size-5 text-amber-400"
            />
            <UAvatar
              :src="p.row.avatarUrl ?? undefined"
              :alt="nameOf(p.row)"
              :class="[SIZE[p.place], RING[p.place], 'ring-[3px] ring-offset-2 ring-offset-(--ui-bg)']"
              :ui="{ fallback: 'font-bold' }"
            />
          </div>
          <p
            class="mt-2 max-w-full truncate text-sm font-bold"
            :class="p.row.me ? 'text-primary' : 'text-highlighted'"
          >
            {{ p.row.me ? t('board.you') : nameOf(p.row) }}
          </p>
          <p class="flex items-center gap-1.5 text-xs font-semibold tabular-nums text-muted">
            <span>{{ p.row.xp.toLocaleString() }} XP</span>
            <BoardMove :move="p.row.move" />
          </p>
        </template>
      </div>
    </div>
  </div>
</template>

<style scoped>
.podium-block {
  transform-box: fill-box;
  transform-origin: 50% 100%;
  animation: podium-rise 520ms cubic-bezier(.2, .8, .2, 1) both;
}
@keyframes podium-rise {
  from {
    transform: scaleY(0.2);
    opacity: 0;
  }
}
@media (prefers-reduced-motion: reduce) {
  .podium-block {
    animation: none;
  }
}
</style>
