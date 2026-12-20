<script setup lang="ts">
const props = defineProps<{
	/** tab 下标从 1 开始 */
	tabs: string[]
	center?: boolean
	active?: string | number
}>()

const uid = useId()
const activeTab = ref(Number(props.active) || 1)
const tabButtons = ref<HTMLButtonElement[]>([])

function selectTab(index: number) {
	const count = props.tabs.length
	if (!count)
		return
	const normalized = ((index - 1) % count + count) % count + 1
	activeTab.value = normalized
	tabButtons.value[normalized - 1]?.focus()
}

function onTabKeydown(event: KeyboardEvent, current: number) {
	if (event.key === 'ArrowRight') {
		event.preventDefault()
		selectTab(current + 1)
	}
	else if (event.key === 'ArrowLeft') {
		event.preventDefault()
		selectTab(current - 1)
	}
	else if (event.key === 'Home') {
		event.preventDefault()
		selectTab(1)
	}
	else if (event.key === 'End') {
		event.preventDefault()
		selectTab(props.tabs.length)
	}
}
</script>

<template>
<!-- BUG: MDC Tab插槽块内会吞代码缩进 -->
<div :class="{ center }">
	<div class="tabs" role="tablist">
		<button
			v-for="(tab, tabIndex) in tabs"
			:id="`${uid}-tab-${tabIndex + 1}`"
			:key="tabIndex"
			ref="tabButtons"
			type="button"
			role="tab"
			:aria-selected="activeTab === tabIndex + 1"
			:aria-controls="`${uid}-panel-${tabIndex + 1}`"
			:tabindex="activeTab === tabIndex + 1 ? 0 : -1"
			:class="{ active: activeTab === tabIndex + 1 }"
			@click="activeTab = tabIndex + 1"
			@keydown="onTabKeydown($event, tabIndex + 1)"
		>
			{{ tab }}
		</button>
	</div>
	<div
		v-for="tabIndex in tabs.length"
		v-show="activeTab === tabIndex"
		:id="`${uid}-panel-${tabIndex}`"
		:key="tabIndex"
		role="tabpanel"
		:aria-labelledby="`${uid}-tab-${tabIndex}`"
		class="tab-content"
	>
		<slot :name="`tab${tabIndex}`" />
	</div>
</div>
</template>

<style lang="scss" scoped>
.float-in-leave-active {
	/* stylelint-disable-next-line declaration-no-important */
	position: revert !important;
}

.center {
	width: fit-content;
	max-width: 100%;
	margin-inline: auto;
}

.tabs {
	display: flex;
	flex-wrap: wrap;
	justify-content: center;
	gap: 0.5em;
	position: relative;
	width: fit-content;
	margin: 0 auto;
	font-size: 0.9em;
	line-height: 1.4;
}

button {
	position: relative;
	margin-bottom: 0.5em;
	padding: 0.3em 0.5em;
	border-radius: 0.4em;
	color: var(--c-text-2);
	transition: all 0.2s;

	&:hover {
		background-color: var(--c-bg-soft);
		color: var(--c-text);
	}

	&::before, &::after {
		display: block;
		position: absolute;
		inset-inline: 0.8em;
		bottom: -0.5em;
		height: 2px;
		border-radius: 1em;
		pointer-events: none;
	}

	&::after {
		content: "";
		inset-inline: -0.8em;
		background-color: var(--c-border);
	}

	&.active {
		box-shadow: var(--box-shadow-1), var(--box-shadow-1);
		background-color: var(--ld-bg-card);
		color: var(--c-text);

		&::before {
			content: "";
			background-color: var(--c-primary);
			z-index: 1;
		}
	}
}

.tab-content {
	margin: 1em 0;
}
</style>
