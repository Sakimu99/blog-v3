<script setup lang="ts">
const appConfig = useAppConfig()
const layoutStore = useLayoutStore()
const searchStore = useSearchStore()
const commandPaletteOpen = useState('command-palette-open', () => false)

function openCommandPalette() {
	if (layoutStore.state === 'sidebar')
		layoutStore.close()
	commandPaletteOpen.value = true
}

const { text } = useTextSelection()
const debouncedSelection = refDebounced(text)
const searchPreviewText = computed(() => debouncedSelection.value || searchStore.word || '搜索')

const sidebarRef = useTemplateRef<HTMLElement>('blog-sidebar')
const searchBtnRef = useTemplateRef<HTMLButtonElement>('search-btn')
let previousFocus: HTMLElement | null = null

watch(() => layoutStore.state, (state, prev) => {
	if (state === 'sidebar') {
		previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
		void nextTick(() => searchBtnRef.value?.focus())
	}
	else if (prev === 'sidebar' && state === 'none' && previousFocus) {
		const target = previousFocus
		previousFocus = null
		const active = document.activeElement
		if (!active || active === document.body || sidebarRef.value?.contains(active)) {
			void nextTick(() => {
				if (target.isConnected)
					target.focus()
			})
		}
	}
	else if (prev === 'sidebar') {
		previousFocus = null
	}
})

onBeforeUnmount(() => {
	previousFocus = null
})
</script>

<template>
<BlogMask
	:show="layoutStore.state === 'sidebar'"
	class="mobile-only"
	@click="layoutStore.close()"
/>

<!-- 不能用 Transition 实现弹出收起动画，因为半宽屏状态始终显示 -->
<aside id="blog-sidebar" ref="blog-sidebar" aria-label="侧边栏" :class="{ show: layoutStore.state === 'sidebar' }">
	<BlogHeader class="sidebar-header" to="/" />

	<nav class="sidebar-nav scrollcheck-y" aria-label="主导航">
		<button
			ref="search-btn"
			type="button"
			class="search-btn sidebar-nav-item gradient-card"
			aria-label="站内搜索"
			@click="layoutStore.toggle('search')"
		>
			<Icon name="tabler:search" />
			<span class="nav-text">{{ searchPreviewText }}</span>
		</button>

		<button
			type="button"
			class="command-palette-btn sidebar-nav-item"
			data-command-palette-trigger
			aria-label="打开快捷命令面板 (Ctrl+K)"
			aria-haspopup="dialog"
			:aria-expanded="commandPaletteOpen ? 'true' : 'false'"
			@click="openCommandPalette()"
		>
			<Icon name="tabler:command" />
			<span class="nav-text">快捷跳转</span>
			<kbd class="command-keycut">Ctrl+K</kbd>
		</button>

		<template v-for="(group, groupIndex) in appConfig.nav" :key="groupIndex">
			<h3 v-if="group.title">
				{{ group.title }}
			</h3>

			<menu>
				<li v-for="(item, itemIndex) in group.items" :key="itemIndex">
					<UtilLink :to="item.url" class="sidebar-nav-item">
						<Icon :name="item.icon" />
						<span class="nav-text">{{ item.text }}</span>
						<Icon v-if="isExtLink(item.url)" class="external-tip" name="tabler:arrow-up-right" />
					</UtilLink>
				</li>
			</menu>
		</template>
	</nav>

	<footer class="sidebar-footer">
		<ZIconNavList :list="appConfig.footer.iconNav" />
	</footer>
</aside>
</template>

<style lang="scss" scoped>
#blog-sidebar {
	display: flex;
	flex-direction: column;
	min-width: 0;
	color: var(--c-text-2);
	overflow: hidden;

	&:hover {
		color: currentcolor;
	}

	@media (max-width: $breakpoint-mobile) {
		position: fixed;
		inset-inline-start: 0;
		width: 320px;
		max-width: 100%;
		background-color: var(--ld-bg-blur);
		backdrop-filter: blur(0.5rem);
		color: currentcolor;
		transform: var(--transform-start-far);
		transition: transform 0.2s;
		z-index: var(--z-index-popover);

		&.show {
			box-shadow: var(--box-shadow-1), var(--box-shadow-3);
			transform: none;
		}
	}
}

.sidebar-nav {
	flex: 1 1 0;
	min-width: 0;
	padding: 0 5%;
	font-size: 0.9em;
	overflow-x: hidden;

	h3 {
		margin: 2em 0 1em 1em;
		font: inherit;
		color: var(--c-text-2);
	}

	li {
		margin: 0.5em 0;
		min-width: 0;
	}
}

.sidebar-nav-item {
	display: flex;
	align-items: center;
	gap: 0.5em;
	min-width: 0;
	max-width: 100%;
	overflow: hidden;
	padding: 0.5em 1em;
	border-radius: 0.5em;
	transition: all 0.2s;

	&:hover {
		background-color: var(--c-bg-soft);
		color: var(--c-text);
	}

	// 当前页需要用主色明确标识，此前仅是一个灰点，与 hover 态难以区分
	&.router-link-active {
		background-color: var(--c-primary-soft);
		font-weight: 500;
		color: var(--c-primary);
	}

	&.router-link-active::after {
		content: "⦁";
		width: 1em;
		text-align: center;
		color: currentcolor;
	}

	> .iconify {
		flex-shrink: 0;
		font-size: 1.5em;
	}

	> .nav-text {
		display: block;
		flex: 1 1 0;
		width: 0;
		min-width: 0;
		max-width: 100%;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}

	> .external-tip {
		flex-shrink: 0;
		opacity: 0.5;
		font-size: 1em;
	}
}

.search-btn {
	box-sizing: border-box;
	width: 100%;
	min-width: 0;
	margin: 1rem 0;
	text-align: start;
	outline: 2px solid var(--c-border);
	outline-offset: -2px;

	// 原为 opacity: 0.5，占位文字仅 1.93:1；即便去掉透明度、直接落在侧栏半透明
	// 表面上也只有 4.47:1。改为实心底，使其达到 5.46:1，同时更像一个输入框。
	background-color: var(--c-bg);
	color: var(--c-text-2);
	cursor: text;
	user-select: none;

	&:hover {
		outline-color: var(--c-primary);
		color: var(--c-text-1);
	}
}

.command-palette-btn {
	box-sizing: border-box;
	width: 100%;
	min-width: 0;
	margin: -0.35rem 0 0.75rem;
	border: 1px solid var(--c-border);
	background-color: var(--c-bg-soft);
	font-size: 0.92em;
	text-align: start;
	color: var(--c-text-2);
	cursor: pointer;
	user-select: none;

	&:hover,
	&:focus-visible {
		border-color: var(--c-primary);
		color: var(--c-text-1);
	}
}

.command-keycut {
	flex-shrink: 0;
	padding: 0.1rem 0.35rem;
	border: 1px solid var(--c-border);
	border-radius: 0.3rem;
	background-color: var(--c-bg);
	font-family: var(--font-monospace);
	font-size: 0.72rem;
	line-height: 1.3;
	color: var(--c-text-2);
}

.sidebar-footer {
	--gap: clamp(0.5rem, 3vh, 1rem);

	display: grid;
	gap: var(--gap);
	padding: var(--gap);
	font-size: 0.8em;
	text-align: center;
	color: var(--c-text-2);
}
</style>
