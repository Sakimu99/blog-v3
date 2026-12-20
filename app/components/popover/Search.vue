<script setup lang="ts">
import type { ModalEmits, ModalProps } from '#modals'
import type { CSSProperties } from 'vue'
import MiniSearch from 'minisearch'

const props = defineProps<ModalProps & {
	style?: CSSProperties
}>()

defineEmits<ModalEmits>()

const appConfig = useAppConfig()
const segmenter = Intl.Segmenter && new Intl.Segmenter(appConfig.language, { granularity: 'word' })

interface SearchSection {
	id: string
	title: string
	titles: string[]
	level: number
	content: string
}

const maxSearchQueryLength = 120
const searchFetchTimeoutMs = 10_000
let searchAbortController: AbortController | null = null

// 使用构建期预渲染的 /api/search.json 按需加载搜索索引，避免首次打开搜索时下载 856KB sqlite3.wasm，
// 同时绕开 @nuxt/content 客户端 dbPromises 失败后无法重试的缓存缺陷；命中已有静态索引时直接复用，不重复拉取。
const { data, status, refresh } = await useLazyAsyncData<SearchSection[]>(
	'search',
	async () => {
		searchAbortController?.abort()
		const controller = new AbortController()
		searchAbortController = controller
		try {
			return await $fetch<SearchSection[]>('/api/search.json', {
				signal: controller.signal,
				timeout: searchFetchTimeoutMs,
			})
		}
		finally {
			if (searchAbortController === controller)
				searchAbortController = null
		}
	},
	{
		server: false,
		getCachedData: (key, nuxtApp) => {
			const cached = (nuxtApp.payload.data[key] ?? nuxtApp.static.data[key]) as SearchSection[] | undefined
			return Array.isArray(cached) && cached.length > 0 ? cached : undefined
		},
	},
)

const miniSearch = new MiniSearch({
	fields: ['title', 'content'],
	storeFields: ['title', 'titles', 'content', 'level'],
	searchOptions: {
		prefix: true,
		fuzzy: 0.2,
		combineWith: 'AND',
		boost: { title: 3, titles: 2 },
	},
	processTerm: segmenter
		? term => Array.from(segmenter.segment(term), seg => seg.segment.toLowerCase())
		: undefined,
})

const searchStore = useSearchStore()
const searchInput = ref<HTMLInputElement>()
const dialogRef = ref<HTMLElement>()
let previousFocus: HTMLElement | null = null

const { word, debouncedWord } = storeToRefs(searchStore)
const indexRevision = ref(0)
const result = computed(() => {
	void indexRevision.value
	const query = debouncedWord.value.trim().slice(0, maxSearchQueryLength)
	return query ? miniSearch.search(query) : []
})

const isKeyboardMode = ref(false)
const listResult = useTemplateRef('list-result')

const activeIndex = ref(0)
const activeItem = computed(() => listResult.value?.children[activeIndex.value] as HTMLElement | undefined)
const activeDescendantId = computed(() => result.value.length > 0 ? `search-option-${activeIndex.value}` : undefined)

watch(() => props.open, (isOpen) => {
	if (isOpen) {
		previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
		void focusInput()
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
	searchAbortController?.abort()
	searchAbortController = null
	previousFocus = null
})

function onDialogTab(event: KeyboardEvent) {
	const root = dialogRef.value
	if (!root)
		return
	const focusables = Array.from(root.querySelectorAll<HTMLElement>(
		'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
	)).filter(el => el.offsetParent !== null)
	if (!focusables.length)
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

watch(data, (sections) => {
	miniSearch.removeAll()
	if (sections?.length)
		miniSearch.addAll(sections)
	indexRevision.value++
}, { immediate: true })

function retryLoad() {
	void refresh()
	void focusInput()
}

watch(debouncedWord, () => {
	activeIndex.value = 0
})

useEventListener('mousemove', () => isKeyboardMode.value = false)
useEventListener('keydown', () => isKeyboardMode.value = true)

async function focusInput(allSelect = false) {
	await nextTick()
	searchInput.value?.focus()
	if (allSelect)
		searchInput.value?.select()
}

function updateActiveIndex(index: number, isKeyboard = false) {
	focusInput()
	if (index < 0 || index >= result.value?.length)
		return
	activeIndex.value = index
	if (isKeyboard)
		isKeyboardMode.value = true
	if (activeItem.value && isKeyboardMode.value) {
		activeItem.value.scrollIntoView({ block: 'nearest' })
	}
}

function openActiveItem() {
	// 触发 vue-router 点击事件
	activeItem.value?.click()
}
</script>

<template>
<Transition name="search-mask">
	<div v-if="open" class="search-overlay" :style="{ zIndex: props.style?.zIndex }" @click="$emit('close')" />
</Transition>

<Transition name="float-in">
	<div v-if="open" class="search-wrap" :style="{ zIndex: props.style?.zIndex }">
		<div
			ref="dialogRef"
			class="blog-search"
			role="dialog"
			aria-modal="true"
			aria-label="站内搜索"
			@click.stop
			@keydown.escape.prevent="$emit('close')"
			@keydown.tab="onDialogTab"
		>
			<form class="input" @submit.prevent="openActiveItem">
				<Icon v-show="false" name="line-md:loading-alt-loop" />
				<Icon :name="status === 'pending' ? 'line-md:loading-alt-loop' : 'tabler:search'" aria-hidden="true" />

				<!-- 方向键切换搜索结果不应只在搜索框内触发 -->
				<input
					ref="searchInput"
					v-model="word"
					type="search"
					incremental
					:maxlength="maxSearchQueryLength"
					class="search-input"
					role="combobox"
					aria-label="搜索文章"
					aria-autocomplete="list"
					aria-controls="search-results-list"
					:aria-expanded="result.length > 0"
					:aria-activedescendant="activeDescendantId"
					placeholder="键入开始搜索"
					@keydown.up.prevent="updateActiveIndex(activeIndex - 1, true)"
					@keydown.down.prevent="updateActiveIndex(activeIndex + 1, true)"
				>
			</form>

			<TransitionGroup name="expand">
				<div v-if="status === 'error'" key="search-error" class="search-error" role="alert">
					<span>搜索索引加载失败，请检查网络后重试</span>
					<button type="button" class="retry-btn" @click="retryLoad">
						重试
					</button>
				</div>

				<div v-else-if="debouncedWord && status === 'pending'" key="search-loading" class="no-result" role="status" aria-live="polite">
					正在加载搜索索引…
				</div>

				<div v-else-if="debouncedWord && status === 'success' && !result.length" key="search-empty" class="no-result" role="status" aria-live="polite">
					无结果
				</div>

				<menu
					v-if="result.length"
					id="search-results-list"
					ref="list-result"
					:key="result.length < 5 ? result.length : result[0]?.id"
					role="listbox"
					aria-label="搜索结果"
					class="scrollcheck-y search-result"
				>
					<PopoverSearchItem
						v-for="(item, itemIndex) in result"
						:id="`search-option-${itemIndex}`"
						:key="item.id"
						v-bind="item"
						role="option"
						:aria-selected="activeIndex === itemIndex"
						:class="{ active: activeIndex === itemIndex }"
						@mousemove="updateActiveIndex(itemIndex)"
					/>
				</menu>

				<div v-if="result.length" class="tip" @click="searchInput?.focus()">
					<Key code="ArrowUp" prevent @press="updateActiveIndex(activeIndex - 1, true)" />
					<Key code="ArrowDown" prevent @press="updateActiveIndex(activeIndex + 1, true)" />
					切换&emsp;
					<Key code="Enter" icon @press="openActiveItem" />
					选择&emsp;
					<Key code="Escape" :icon="false" @press="$emit('close')" />
					关闭
				</div>
			</TransitionGroup>
			<div class="sr-only" role="status" aria-live="polite">
				{{ debouncedWord && status === 'success' && result.length ? `找到 ${result.length} 条结果` : '' }}
			</div>
		</div>
	</div>
</Transition>
</template>

<style lang="scss" scoped>
.search-overlay {
	position: fixed;
	inset: 0;
	z-index: var(--z-index-popover);
	background-color: transparent;
	backdrop-filter: blur(2px) saturate(1.02);
}

.search-wrap {
	--float-distance: 12vh;

	position: fixed;
	inset: 0;
	z-index: calc(var(--z-index-popover) + 1);
	display: grid;
	place-items: center;
	padding: 5vh 1rem;
	pointer-events: none;
}

.blog-search {
	contain: paint;
	pointer-events: auto;
	width: min(90vw, #{$breakpoint-mobile});
	max-height: min(80vh, 80dvh);
	overflow: hidden;
	border: 1px solid var(--c-primary);
	border-radius: 1em;
	box-shadow: var(--box-shadow-2), var(--box-shadow-3);
	outline: 0.2em solid var(--c-primary-soft);
	background-color: var(--ld-bg-card);
	backdrop-filter: blur(18px) saturate(1.15);
}

.input {
	display: flex;
	align-items: center;
	gap: 1em;
	position: relative;
	padding: 0 1em;

	> .search-input {
		width: 100%;
		padding: 1em 0;
		outline: none;
	}
}

.no-result {
	// expand 时不要设置 padding
	max-height: 5em;
	line-height: 5em;
	text-align: center;
	color: var(--c-text-3);
	transition: all 0.5s;
}

.search-error {
	display: flex;
	align-items: center;
	justify-content: center;
	gap: 0.75em;
	min-height: 4.5em;
	padding: 0 1em;
	font-size: 0.9em;
	color: var(--c-text-2);
	transition: all 0.5s;
}

.retry-btn {
	padding: 0.25em 0.8em;
	border: 1px solid var(--c-primary);
	border-radius: 0.45em;
	background-color: var(--c-primary-soft);
	color: var(--c-primary);
	transition: background-color 0.2s, color 0.2s;

	&:hover {
		background-color: var(--c-primary);
		color: var(--c-bg);
	}
}

.search-result {
	max-height: min(60vh, 60dvh);
	transition: all 0.5s;
	scroll-padding: var(--fadeout-height);
}

.search-item {
	transition: background-color 0.1s, opacity 0.2s;
}

.tip {
	max-height: 1rem;
	margin: 0 1em 0.5rem;
	font-size: 0.8em;
	text-align: center;
	color: var(--c-text-3);
	transition: all 0.5s;
}

.sr-only {
	position: absolute;
	width: 1px;
	height: 1px;
	margin: -1px;
	padding: 0;
	overflow: hidden;
	clip-path: inset(50%);
	white-space: nowrap;
}

.expand-enter-active,
.expand-leave-active {
	transition: all 0.5s;
}

.expand-enter-from,
.expand-leave-to {
	opacity: 0;
	max-height: 0;
}

.search-mask-enter-active,
.search-mask-leave-active {
	transition: opacity var(--delay);
}

.search-mask-enter-from,
.search-mask-leave-to {
	opacity: 0;
}
</style>
