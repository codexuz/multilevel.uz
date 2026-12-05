<template>
  <!--
    The deck and grammar studios (components/authoring/StudioShell.vue): the whole screen for writing,
    with no panel menu. The studio's top bar carries the way back to the library. On a wide screen the
    studio fills the window and scrolls inside its own columns; on a phone the page scrolls.
  -->
  <UMain class="min-h-dvh lg:h-dvh flex flex-col bg-default lg:overflow-hidden">
    <slot />
  </UMain>
</template>
