<script setup lang="ts">
defineProps<{
	id?: string
}>()
</script>

<template>
<h3 :id="id">
	<a v-if="id" :href="`#${id}`">
		<slot />
	</a>
	<slot v-else />
	<PostHeadingPermalink v-if="id" :id="id" />
</h3>
</template>
