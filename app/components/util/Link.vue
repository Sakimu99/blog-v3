<script setup lang="ts">
const props = defineProps<{
	to?: string
	rel?: string
}>()

const safeTo = computed(() => getSafeLink(props.to))
const externalRel = computed(() => mergeExternalRel(props.rel))
</script>

<template>
<a v-if="safeTo?.startsWith('#')" :href="safeTo" :rel="rel"><slot /></a>
<a v-else-if="isHttpLink(safeTo)" :href="safeTo" target="_blank" :rel="externalRel"><slot /></a>
<span v-else-if="!safeTo"><slot /></span>
<NuxtLink v-else :to="safeTo" :target="isExtLink(safeTo) ? '_blank' : undefined" :rel="isExtLink(safeTo) ? externalRel : rel">
	<slot />
</NuxtLink>
</template>
