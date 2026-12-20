<script setup lang="ts">
const layoutStore = useLayoutStore()
const { asideWidgets } = storeToRefs(layoutStore)

const { widgets } = useWidgets(asideWidgets)
const asideRef = useTemplateRef<HTMLElement>('blog-aside')
let previousFocus: HTMLElement | null = null

watch(() => layoutStore.state, (state, prev) => {
	if (state === 'aside') {
		previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
		void nextTick(() => asideRef.value?.focus())
	}
	else if (prev === 'aside' && state === 'none' && previousFocus) {
		const target = previousFocus
		previousFocus = null
		const active = document.activeElement
		if (!active || active === document.body || asideRef.value?.contains(active)) {
			void nextTick(() => {
				if (target.isConnected)
					target.focus()
			})
		}
	}
	else if (prev === 'aside') {
		previousFocus = null
	}
})

onBeforeUnmount(() => {
	previousFocus = null
})
</script>

<template>
<BlogMask
	:show="layoutStore.state === 'aside'"
	class="widescreen-only"
	@click="layoutStore.close()"
/>

<!-- 不能用 Transition 实现弹出收起动画，因为宽屏状态始终显示 -->
<!-- 如果为空数组则隐藏 -->
<aside
	v-if="asideWidgets?.length"
	id="blog-aside"
	ref="blog-aside"
	tabindex="-1"
	aria-label="辅助信息栏"
	:class="{ show: layoutStore.state === 'aside' }"
>
	<TransitionGroup name="float-in">
		<!-- 更换页面时相同 key 的组件不会更新 -->
		<component :is="widget.comp" v-for="widget in widgets" :key="widget.name" />
	</TransitionGroup>
</aside>
</template>

<style lang="scss" scoped>
#blog-aside {
	overflow: auto;
	padding: 0.5rem;
	z-index: var(--z-index-popover);

	@media (max-width: $breakpoint-widescreen) {
		position: fixed;
		inset-inline-end: 0;
		top: 0;
		width: 320px;
		height: auto;
		max-width: 100%;
		max-height: 100%;
		transform: var(--transform-end-far);
		transition: transform 0.2s;

		:deep(.blog-widget) {
			padding: 0.5rem;
			border-radius: 1rem;
			box-shadow: var(--box-shadow-1), var(--box-shadow-2);
			background-color: var(--ld-bg-blur);
			backdrop-filter: blur(0.5rem);
		}

		&.show {
			transform: none;
		}
	}
}

.float-in-leave-active {
	position: absolute;
}
</style>
