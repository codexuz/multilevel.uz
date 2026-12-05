<script setup lang="ts">
/** Grammar lessons are found on Discover; the old Grammar Island address opens it on Grammar. */
definePageMeta({
  redirect: (to) => {
    const level = typeof to.query.level === 'string' ? to.query.level : undefined
    return { path: '/discover', query: { kind: 'grammar', ...(level ? { level } : {}) } }
  }
})
</script>

<template>
  <div />
</template>
