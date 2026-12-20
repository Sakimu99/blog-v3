<script setup lang="ts">
import { escape } from 'es-toolkit/string'

const props = defineProps<{
	language?: string
	code: string
}>()

const shikiStore = useShikiStore()
const rawHtml = ref(escape(props.code))

onMounted(async () => {
	if (!props.language)
		return
	try {
		const [shiki, { getShikiOptions }] = await Promise.all([
			shikiStore.load(),
			import('~/shiki/options'),
		])
		await shikiStore.loadLang(props.language)

		rawHtml.value = shiki.codeToHtml(
			props.code,
			getShikiOptions(props.language, ['ignoreColorizedBrackets']),
		)
	}
	catch {
		// 离线或语言包加载失败时保留转义纯文本
	}
})
</script>

<template>
<code v-if="language" class="shiki" v-html="rawHtml" />
<code v-else><slot>{{ code }}</slot></code>
</template>

<style lang="scss" scoped>
code {
	margin: 0.1em;
	padding: 0.1rem 0.3em;
	border: 1px solid var(--c-border);
	border-radius: 4px;
	background-color: var(--c-bg-2);
	font-size: 0.85em;
	white-space: break-spaces;

	@supports (color: color-mix(in srgb, transparent, transparent)) {
		border-color: color-mix(in srgb, currentcolor 10%, transparent);
		background-color: color-mix(in srgb, currentcolor 5%, transparent);
	}
}
</style>
