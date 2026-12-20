<script setup lang="ts">
const layoutStore = useLayoutStore()
const { asideWidgets, avoidTargets } = storeToRefs(layoutStore)

const panelRef = useTemplateRef('blog-panel')
const { transform } = useAvoidTransform(panelRef, avoidTargets)
</script>

<template>
<div
	id="blog-panel"
	ref="blog-panel"
	:class="{ 'has-active': layoutStore.state !== 'none' }"
	:style="{ '--transform': transform }"
>
	<button
		v-if="asideWidgets.length"
		type="button"
		class="toggle-aside widescreen-only"
		:class="{ active: layoutStore.state === 'aside' }"
		aria-label="切换侧边栏"
		aria-controls="blog-aside"
		:aria-expanded="layoutStore.state === 'aside'"
		@click="layoutStore.toggle('aside')"
	>
		<Icon class="rtl-flip" name="tabler:align-right" />
	</button>

	<Icon v-show="false" name="tabler:layout-sidebar-filled" />
	<button
		type="button"
		class="toggle-sidebar mobile-only"
		:class="{ active: layoutStore.state === 'sidebar' }"
		aria-label="切换菜单"
		aria-controls="blog-sidebar"
		:aria-expanded="layoutStore.state === 'sidebar'"
		@click="layoutStore.toggle('sidebar')"
	>
		<Icon class="rtl-flip" :name="layoutStore.state === 'sidebar' ? 'tabler:layout-sidebar-filled' : 'tabler:layout-sidebar'" />
	</button>
</div>
</template>

<style lang="scss" scoped>
#blog-panel {
	contain: paint;
	position: fixed;
	inset-inline-end: min(1rem, 5%);
	bottom: min(2rem, 5%);
	border-radius: 0.5rem;
	background-color: var(--c-bg-a50);
	backdrop-filter: blur(0.5rem);
	font-size: 1.4rem;
	transform: var(--transform);
	transition: transform 0.1s;
	z-index: var(--z-index-popover);

	@media (max-width: $breakpoint-mobile) {
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		gap: 0.4rem;
		inset-inline-end: max(0.75rem, env(safe-area-inset-right));
		bottom: max(1rem, env(safe-area-inset-bottom));
		border-radius: 0;
		background-color: transparent;
		backdrop-filter: none;
	}

	@media (max-height: $breakpoint-phone) {
		display: flex;
	}

	&.has-active {
		box-shadow: var(--box-shadow-1), var(--box-shadow-3);

		@media (max-width: $breakpoint-mobile) {
			box-shadow: none;
		}
	}
}

button {
	display: block;
	padding: 0.5rem;
	transition: all 0.2s;

	@media (max-width: $breakpoint-mobile) {
		min-width: 2.5rem;
		min-height: 2.5rem;
		padding: 0.6rem;
		border-radius: 0.5rem;
		box-shadow: var(--box-shadow-1);
		background-color: var(--c-bg-a50);
		backdrop-filter: blur(0.5rem);
	}

	&:hover {
		background-color: var(--c-bg-a80);
		color: var(--c-primary);
	}

	&.active {
		background-color: var(--ld-bg-active);
		color: var(--c-primary);
	}
}
</style>
