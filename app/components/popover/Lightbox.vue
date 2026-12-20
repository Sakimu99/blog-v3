<script setup lang="ts">
import type { CSSProperties } from 'vue'

defineOptions({ inheritAttrs: false })

const props = defineProps<{
	el: HTMLImageElement
	caption?: string | Component
	open?: boolean
	style?: CSSProperties
}>()

defineEmits<{
	close: []
}>()

const reducedMotion = usePreferredReducedMotion()
const closeBtnRef = ref<HTMLButtonElement>()
let previousFocus: HTMLElement | null = null

watch(() => props.open, (isOpen) => {
	if (isOpen) {
		previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
		void nextTick(() => closeBtnRef.value?.focus())
	}
	else if (previousFocus) {
		const target = previousFocus
		previousFocus = null
		void nextTick(() => {
			if (target.isConnected)
				target.focus()
		})
	}
}, { immediate: true })

onBeforeUnmount(() => {
	previousFocus = null
})

function onDialogTab(event: KeyboardEvent) {
	event.preventDefault()
	closeBtnRef.value?.focus()
}
</script>

<template>
<BikariyaImageViewer
	v-bind="$attrs"
	:target="el"
	:open
	:duration="reducedMotion === 'reduce' ? 0 : undefined"
	:style
	clamp
	:rate=".8"
	@close="$emit('close')"
/>

<Transition>
	<div
		v-if="open"
		class="tooltip"
		role="dialog"
		aria-modal="true"
		aria-label="图片预览"
		:style="{ zIndex: style?.zIndex }"
		@keydown.escape.prevent="$emit('close')"
		@keydown.tab="onDialogTab"
	>
		<span v-if="caption" class="caption">
			<component :is="() => toValue(caption)" />
		</span>
		<button
			ref="closeBtnRef"
			type="button"
			class="close"
			aria-label="关闭灯箱"
			@click="$emit('close')"
		>
			<Icon name="tabler:x" />
		</button>
	</div>
</Transition>
</template>

<style lang="scss" scoped>
.tooltip {
	display: flex;
	align-items: center;
	position: fixed;
	inset-inline: 0;
	bottom: clamp(2rem, 10vh, 5rem);
	width: fit-content;
	max-width: min(40rem, 80%);
	margin-inline: auto;
	border: 1px solid var(--c-border);
	border-radius: 0.5em;
	box-shadow: var(--box-shadow-2), var(--box-shadow-3);
	background-color: var(--c-bg-a80);
	backdrop-filter: blur(1rem) saturate(2);
	transition: all var(--delay);

	&.v-enter-from,
	&.v-leave-to {
		opacity: 0;
		bottom: 0;
	}

	.caption {
		margin-inline-end: -0.5em;
		padding: 0.5em 1em;
	}

	.close {
		align-self: stretch;
		padding: 0.5em;
		cursor: pointer;
	}
}
</style>
