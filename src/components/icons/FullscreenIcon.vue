<script setup lang="ts">
defineProps<{
    active: boolean
}>();
</script>

<template>
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path v-if="active" d="M8 3v5H3m13-5v5h5M8 21v-5H3m13 5v-5h5" />
        <path v-else d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5" />
    </svg>
</template>
