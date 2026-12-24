<script setup lang="ts">
defineProps<{
	id?: string
}>()
</script>

<template>
<h2 :id="id">
	<a v-if="id" :href="`#${id}`">
		<slot />
	</a>
	<slot v-else />
	<PostHeadingPermalink v-if="id" :id="id" />
</h2>
</template>
