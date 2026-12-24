<script setup lang="ts">
import type { CommandSearchResult, SearchIndexEntry } from '~~/shared/utils/command-search'
import {
	isEditableKeyboardTarget,
	MAX_COMMAND_QUERY_LENGTH,
	MAX_COMMAND_RESULTS,
	searchCommandEntries,
	splitHighlightSegments,
} from '~~/shared/utils/command-search'

const isOpen = useState<boolean>('command-palette-open', () => false)
const cachedEntries = useState<SearchIndexEntry[] | null>('command-palette-index', () => null)

const query = ref('')
const activeIndex = ref(0)
const loading = ref(false)
const loadError = ref(false)

const dialogRef = useTemplateRef<HTMLElement>('palette-dialog')
const inputRef = useTemplateRef<HTMLInputElement>('palette-input')

let abortController: AbortController | null = null
let previousFocus: HTMLElement | null = null
let unmounted = false

const results = computed<CommandSearchResult[]>(() =>
	searchCommandEntries(cachedEntries.value ?? [], query.value, MAX_COMMAND_RESULTS),
)

const activeOptionId = computed(() =>
	results.value.length > 0 ? `cmd-palette-opt-${activeIndex.value}` : undefined,
)

const liveStatusText = computed(() => {
	if (loading.value)
		return '正在加载文章索引…'
	if (loadError.value)
		return '搜索索引加载失败，请点击重试'
	if (!query.value.trim())
		return `最近更新 ${results.value.length} 篇文章`
	if (results.value.length === 0)
		return '未找到匹配文章'
	return `找到 ${results.value.length} 篇匹配文章`
})

async function loadIndex(force = false) {
	if (!force && cachedEntries.value !== null)
		return

	abortController?.abort()
	const controller = new AbortController()
	abortController = controller
	loading.value = true
	loadError.value = false

	try {
		const data = await $fetch<SearchIndexEntry[]>('/search-index.json', {
			signal: controller.signal,
		})
		if (unmounted || abortController !== controller)
			return
		if (!Array.isArray(data))
			throw new TypeError('Invalid search index payload')
		cachedEntries.value = data
	}
	catch (err) {
		if (unmounted || (err instanceof Error && err.name === 'AbortError'))
			return
		loadError.value = true
	}
	finally {
		if (!unmounted && abortController === controller) {
			loading.value = false
			abortController = null
		}
	}
}

function openPalette() {
	if (isOpen.value)
		return
	if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement)
		previousFocus = document.activeElement
	isOpen.value = true
}

function closePalette(restoreFocus = true) {
	if (!isOpen.value)
		return
	inputRef.value?.blur()
	isOpen.value = false
	query.value = ''
	activeIndex.value = 0
	const target = previousFocus
	previousFocus = null
	if (restoreFocus && target) {
		void nextTick(() => {
			if (target.isConnected)
				target.focus()
		})
	}
}

async function selectEntry(entry: SearchIndexEntry) {
	closePalette(false)
	await navigateTo(entry.path)
}

function onGlobalKeydown(event: KeyboardEvent) {
	const isModK = (event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'k'
	if (isModK) {
		if (!isOpen.value && isEditableKeyboardTarget(event.target))
			return
		event.preventDefault()
		if (isOpen.value)
			closePalette(true)
		else
			openPalette()
		return
	}

	if (isOpen.value && event.key === 'Escape') {
		event.preventDefault()
		closePalette(true)
	}
}

function onPaletteKeydown(event: KeyboardEvent) {
	if (event.key === 'ArrowDown') {
		if (results.value.length > 0) {
			event.preventDefault()
			activeIndex.value = (activeIndex.value + 1) % results.value.length
		}
		return
	}

	if (event.key === 'ArrowUp') {
		if (results.value.length > 0) {
			event.preventDefault()
			activeIndex.value = (activeIndex.value - 1 + results.value.length) % results.value.length
		}
		return
	}

	if (event.key === 'Enter') {
		const selected = results.value[activeIndex.value]
		if (selected) {
			event.preventDefault()
			void selectEntry(selected.entry)
		}
		return
	}

	if (event.key === 'Tab' && dialogRef.value) {
		const focusables = Array.from(
			dialogRef.value.querySelectorAll<HTMLElement>('input, button:not([disabled])'),
		)
		if (focusables.length === 0)
			return
		const first = focusables[0]!
		const last = focusables.at(-1)!
		if (event.shiftKey && document.activeElement === first) {
			event.preventDefault()
			last.focus()
		}
		else if (!event.shiftKey && document.activeElement === last) {
			event.preventDefault()
			first.focus()
		}
	}
}

watch(isOpen, (open) => {
	if (open) {
		if (!previousFocus && typeof document !== 'undefined' && document.activeElement instanceof HTMLElement)
			previousFocus = document.activeElement
		activeIndex.value = 0
		void loadIndex()
		void nextTick(() => inputRef.value?.focus())
	}
	else {
		abortController?.abort()
		abortController = null
	}
})

watch(query, () => {
	activeIndex.value = 0
})

onMounted(() => {
	window.addEventListener('keydown', onGlobalKeydown)
})

onBeforeUnmount(() => {
	unmounted = true
	window.removeEventListener('keydown', onGlobalKeydown)
	abortController?.abort()
	abortController = null
	previousFocus = null
})
</script>

<template>
<Transition name="cmd-palette">
	<div
		v-if="isOpen"
		class="command-palette-backdrop"
		@click.self="closePalette(true)"
	>
		<div
			ref="palette-dialog"
			class="command-palette-dialog"
			role="dialog"
			aria-modal="true"
			aria-label="快捷命令面板"
			@keydown="onPaletteKeydown"
		>
			<div class="command-palette-header">
				<Icon name="tabler:search" class="command-palette-icon" aria-hidden="true" />
				<input
					id="command-palette-input"
					ref="palette-input"
					v-model="query"
					type="search"
					class="command-palette-input"
					placeholder="搜索文章标题、标签或分类…"
					aria-label="搜索文章标题、标签或分类"
					aria-controls="command-palette-list"
					:aria-activedescendant="activeOptionId"
					:maxlength="MAX_COMMAND_QUERY_LENGTH"
					autocomplete="off"
					spellcheck="false"
				>
				<button
					v-if="query"
					type="button"
					class="command-palette-clear"
					aria-label="清空搜索词"
					@click="query = ''; inputRef?.focus()"
				>
					<Icon name="tabler:x" aria-hidden="true" />
				</button>
				<button
					type="button"
					class="command-palette-close"
					aria-label="关闭命令面板"
					@click="closePalette(true)"
				>
					Esc
				</button>
			</div>

			<div class="command-palette-status" role="status" aria-live="polite">
				{{ liveStatusText }}
			</div>

			<div class="command-palette-body">
				<div v-if="loadError" class="command-palette-error" role="alert">
					<span>无法加载快捷搜索索引。</span>
					<button
						type="button"
						class="command-palette-retry"
						@click="loadIndex(true)"
					>
						<Icon name="tabler:refresh" aria-hidden="true" />
						<span>重试</span>
					</button>
				</div>

				<div v-else-if="loading && !cachedEntries" class="command-palette-empty">
					正在加载文章索引…
				</div>

				<div v-else-if="results.length === 0" class="command-palette-empty">
					未找到与“{{ query.trim() }}”匹配的文章
				</div>

				<div
					v-else
					id="command-palette-list"
					class="command-palette-list"
					role="listbox"
					aria-label="文章快捷跳转结果"
				>
					<button
						v-for="(item, idx) in results"
						:id="`cmd-palette-opt-${idx}`"
						:key="item.entry.path"
						type="button"
						role="option"
						class="command-palette-item"
						:class="{ active: idx === activeIndex }"
						:aria-selected="idx === activeIndex ? 'true' : 'false'"
						@mouseenter="activeIndex = idx"
						@click="selectEntry(item.entry)"
					>
						<span class="command-palette-item-title">
							<template v-for="(seg, sIdx) in splitHighlightSegments(item.entry.title, item.tokens)" :key="sIdx">
								<mark v-if="seg.hit" class="command-palette-mark">{{ seg.text }}</mark>
								<template v-else>{{ seg.text }}</template>
							</template>
						</span>

						<span v-if="item.entry.description" class="command-palette-item-desc">
							<template v-for="(seg, sIdx) in splitHighlightSegments(item.entry.description, item.tokens)" :key="sIdx">
								<mark v-if="seg.hit" class="command-palette-mark">{{ seg.text }}</mark>
								<template v-else>{{ seg.text }}</template>
							</template>
						</span>

						<span class="command-palette-item-meta">
							<span v-if="item.entry.published" class="command-palette-date">
								{{ item.entry.published.slice(0, 10) }}
							</span>
							<span
								v-for="cat in item.entry.categories.slice(0, 2)"
								:key="`c-${cat}`"
								class="command-palette-chip"
							>
								<template v-for="(seg, sIdx) in splitHighlightSegments(cat, item.tokens)" :key="sIdx">
									<mark v-if="seg.hit" class="command-palette-mark">{{ seg.text }}</mark>
									<template v-else>{{ seg.text }}</template>
								</template>
							</span>
							<span
								v-for="tag in item.entry.tags.slice(0, 3)"
								:key="`t-${tag}`"
								class="command-palette-chip tag"
							>
								#<template v-for="(seg, sIdx) in splitHighlightSegments(tag, item.tokens)" :key="sIdx">
									<mark v-if="seg.hit" class="command-palette-mark">{{ seg.text }}</mark>
									<template v-else>{{ seg.text }}</template>
								</template>
							</span>
						</span>
					</button>
				</div>
			</div>

			<div class="command-palette-footer" aria-hidden="true">
				<span><kbd>↑</kbd><kbd>↓</kbd> 选择</span>
				<span><kbd>Enter</kbd> 跳转</span>
				<span><kbd>Esc</kbd> 关闭</span>
			</div>
		</div>
	</div>
</Transition>
</template>

<style lang="scss" scoped>
.command-palette-backdrop {
	display: flex;
	align-items: flex-start;
	justify-content: center;
	position: fixed;
	inset: 0;
	padding: clamp(3rem, 10vh, 6rem) 1rem 1.5rem;
	background-color: var(--c-scene-mask);
	backdrop-filter: blur(8px);
	z-index: 200;
}

.command-palette-dialog {
	display: flex;
	flex-direction: column;
	width: min(92vw, 36rem);
	max-width: 100%;
	max-height: min(76vh, 36rem);
	border: 1px solid var(--c-border);
	border-radius: 1rem;
	box-shadow: var(--box-shadow-3);
	background-color: var(--c-bg);
	color: var(--c-text-1);
	overflow: hidden;
}

.command-palette-header {
	display: flex;
	align-items: center;
	gap: 0.5rem;
	padding: 0.75rem 1rem;
	border-bottom: 1px solid var(--c-border);
}

.command-palette-icon {
	flex-shrink: 0;
	font-size: 1.2rem;
	color: var(--c-text-2);
}

.command-palette-input {
	flex: 1 1 0;
	min-width: 0;
	padding: 0.25rem 0;
	border: none;
	background: transparent;
	font-size: 1rem;
	color: var(--c-text-1);
	outline: none;

	&::placeholder {
		color: var(--c-text-3);
	}
}

.command-palette-clear,
.command-palette-close {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	flex-shrink: 0;
	padding: 0.2rem 0.5rem;
	border: 1px solid var(--c-border);
	border-radius: 0.4rem;
	background-color: var(--c-bg-soft);
	font-size: 0.75rem;
	color: var(--c-text-2);
	cursor: pointer;

	&:hover,
	&:focus-visible {
		border-color: var(--c-primary);
		color: var(--c-text-1);
	}
}

.command-palette-status {
	padding: 0.35rem 1rem;
	border-bottom: 1px solid var(--c-border);
	background-color: var(--c-bg-soft);
	font-size: 0.78rem;
	color: var(--c-text-2);
}

.command-palette-body {
	flex: 1 1 auto;
	overflow-y: auto;
	padding: 0.5rem;
}

.command-palette-list {
	display: flex;
	flex-direction: column;
	gap: 0.25rem;
}

.command-palette-item {
	display: flex;
	flex-direction: column;
	gap: 0.25rem;
	width: 100%;
	min-width: 0;
	padding: 0.65rem 0.75rem;
	border: 1px solid transparent;
	border-radius: 0.6rem;
	background: transparent;
	text-align: start;
	color: var(--c-text-1);
	cursor: pointer;
	transition: background-color 0.15s, border-color 0.15s;

	&.active,
	&:hover,
	&:focus-visible {
		border-color: var(--c-primary-soft);
		background-color: var(--c-bg-soft);
	}
}

.command-palette-item-title {
	font-size: 0.95rem;
	font-weight: 600;
	line-height: 1.4;
	overflow-wrap: anywhere;
}

.command-palette-item-desc {
	display: -webkit-box;
	overflow: hidden;
	font-size: 0.82rem;
	line-height: 1.45;
	color: var(--c-text-2);
	-webkit-line-clamp: 2;
	-webkit-box-orient: vertical;
}

.command-palette-item-meta {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 0.35rem;
	font-size: 0.74rem;
	color: var(--c-text-3);
}

.command-palette-date {
	font-family: var(--font-monospace);
}

.command-palette-chip {
	padding: 0.05rem 0.4rem;
	border-radius: 0.35rem;
	background-color: var(--c-bg-2);
	color: var(--c-text-2);

	&.tag {
		color: var(--c-primary);
	}
}

.command-palette-mark {
	padding: 0 0.12rem;
	border-radius: 0.2rem;
	background-color: var(--c-primary-soft);
	color: var(--c-primary);
}

.command-palette-empty,
.command-palette-error {
	display: flex;
	flex-direction: column;
	align-items: center;
	gap: 0.6rem;
	padding: 2rem 1rem;
	font-size: 0.9rem;
	text-align: center;
	color: var(--c-text-2);
}

.command-palette-retry {
	display: inline-flex;
	align-items: center;
	gap: 0.35rem;
	padding: 0.4rem 0.85rem;
	border: 1px solid var(--c-primary);
	border-radius: 0.5rem;
	background-color: var(--c-primary-soft);
	font-size: 0.85rem;
	color: var(--c-primary);
	cursor: pointer;
}

.command-palette-footer {
	display: flex;
	flex-wrap: wrap;
	gap: 0.9rem;
	padding: 0.5rem 1rem;
	border-top: 1px solid var(--c-border);
	background-color: var(--c-bg-soft);
	font-size: 0.74rem;
	color: var(--c-text-2);

	kbd {
		margin-inline-end: 0.25rem;
		padding: 0.05rem 0.3rem;
		border: 1px solid var(--c-border);
		border-radius: 0.25rem;
		background-color: var(--c-bg);
		font-family: var(--font-monospace);
		font-size: 0.7rem;
	}
}

.cmd-palette-enter-active,
.cmd-palette-leave-active {
	transition: opacity 0.15s ease;
}

.cmd-palette-enter-from,
.cmd-palette-leave-to {
	opacity: 0;
}
</style>
