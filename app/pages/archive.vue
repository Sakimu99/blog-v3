<script setup lang="ts">
import type { BookmarkEntry } from '~~/shared/utils/bookmarks'
import type { ReadingHistoryEntry } from '~~/shared/utils/reading-history'
import type { ArticleProps } from '~/types/article'
import { groupBy } from 'es-toolkit/array'
import { sumBy } from 'es-toolkit/math'
import { mapValues } from 'es-toolkit/object'
import {
	buildArchiveQueryParams,
	extractArchiveFacets,
	filterArchiveArticles,
	MAX_ARCHIVE_QUERY_LENGTH,
	parseArchiveQueryParams,
} from '~~/shared/utils/archive-filter'
import { getSafeLocalStorage, tryReadBookmarks } from '~~/shared/utils/bookmarks'
import {
	formatReadingProgressLabel,
	tryReadReadingHistory,
	writeReadingHistory,
} from '~~/shared/utils/reading-history'

const appConfig = useAppConfig()
useSeoMeta({
	title: '归档',
	description: `${appConfig.title}的所有文章归档。`,
})
const birthYear = computed(() => appConfig.component.stats.birthYear)
const showTuning = ref(false)
const spacing = ref(0)
const column = ref(1)

const layoutStore = useLayoutStore()
layoutStore.setAside(['blog-stats', 'blog-log'])

const tuningRef = useTemplateRef('tuning-panel')
useAvoidTarget(tuningRef, showTuning)

const route = useRoute()
const router = useRouter()

const { data: listRaw } = await useAsyncData('index_posts', () => useArticleIndexOptions(), { default: () => [] })
const { listSorted, isAscending, sortOrder } = useArticleSort(listRaw)
const { category, categories } = useCategory(listSorted)

const initialParams = parseArchiveQueryParams(route.query)
if (initialParams.category)
	category.value = initialParams.category
const selectedTag = ref<string | undefined>(initialParams.tag)
const searchQuery = ref<string>(initialParams.query)
const bookmarks = useState<BookmarkEntry[]>('reader-bookmarks', () => [])
const bookmarksSessionFallback = useState<boolean>('reader-bookmarks-session-fallback', () => false)
const historyEntries = useState<ReadingHistoryEntry[]>('reader-history', () => [])
const historySessionFallback = useState<boolean>('reader-history-session-fallback', () => false)
const historyStatus = ref('')
const bookmarkedOnly = ref(false)

const recentHistoryItems = computed(() => {
	const publicByPath = new Map(
		listSorted.value
			.filter(article => Boolean(article.path))
			.map(article => [article.path!, article]),
	)
	return historyEntries.value
		.filter(entry => publicByPath.has(entry.path))
		.slice(0, 4)
		.map(entry => ({
			path: entry.path,
			title: publicByPath.get(entry.path)?.title || entry.title || entry.path,
			progressLabel: formatReadingProgressLabel(entry.progressPct),
		}))
})

const bookmarkedPathSet = computed(() => new Set(bookmarks.value.map(item => item.path)))
const matchedBookmarkCount = computed(() =>
	listSorted.value.filter(article => Boolean(article.path && bookmarkedPathSet.value.has(article.path))).length,
)

const facets = computed(() => extractArchiveFacets(listSorted.value))

const listFiltered = computed(() => filterArchiveArticles(listSorted.value, {
	category: category.value,
	tag: selectedTag.value,
	query: searchQuery.value,
	bookmarkedOnly: bookmarkedOnly.value,
	bookmarkedPaths: bookmarkedPathSet.value,
}))

const hasActiveFilters = computed(() =>
	Boolean(category.value || selectedTag.value || searchQuery.value.trim() || bookmarkedOnly.value),
)

const statusText = computed(() => {
	const total = listSorted.value.length
	const matched = listFiltered.value.length
	if (!hasActiveFilters.value)
		return `共 ${total} 篇文章`
	return `筛选命中 ${matched} / ${total} 篇文章`
})

function toggleCategory(name?: string) {
	category.value = category.value === name ? undefined : name
}

function toggleTag(name?: string) {
	selectedTag.value = selectedTag.value === name ? undefined : name
}

function resetFilters() {
	category.value = undefined
	selectedTag.value = undefined
	searchQuery.value = ''
	bookmarkedOnly.value = false
}

function handleClearHistory() {
	historyEntries.value = []
	const persisted = writeReadingHistory([], getSafeLocalStorage())
	historySessionFallback.value = !persisted
	historyStatus.value = '已清空最近阅读记录'
}

onMounted(() => {
	const storage = getSafeLocalStorage()
	if (!bookmarksSessionFallback.value) {
		const readResult = tryReadBookmarks(storage)
		if (readResult.ok)
			bookmarks.value = readResult.entries
		else
			bookmarksSessionFallback.value = true
	}
	if (!historySessionFallback.value) {
		const histResult = tryReadReadingHistory(storage)
		if (histResult.ok)
			historyEntries.value = histResult.entries
		else
			historySessionFallback.value = true
	}
})

watch(
	[category, selectedTag, searchQuery],
	([nextCategory, nextTag, nextQuery]) => {
		if (!import.meta.client)
			return
		const desired = buildArchiveQueryParams({
			category: nextCategory,
			tag: nextTag,
			query: nextQuery,
		})
		const current = buildArchiveQueryParams(parseArchiveQueryParams(route.query))
		if (
			desired.category === current.category
			&& desired.tag === current.tag
			&& desired.q === current.q
		) {
			return
		}
		const mergedQuery: Record<string, any> = { ...route.query }
		delete mergedQuery.category
		delete mergedQuery.tag
		delete mergedQuery.q
		Object.assign(mergedQuery, desired)
		router.replace({ query: mergedQuery })
	},
)

watch(
	() => route.query,
	(rawQuery) => {
		const parsed = parseArchiveQueryParams(rawQuery)
		if (category.value !== parsed.category)
			category.value = parsed.category
		if (selectedTag.value !== parsed.tag)
			selectedTag.value = parsed.tag
		if (searchQuery.value !== parsed.query)
			searchQuery.value = parsed.query
	},
)

const listGrouped = computed(() => {
	const groupList = Object.entries(groupBy(listFiltered.value, getArticleYear))
	return isAscending.value ? groupList : groupList.reverse()
})

// 不能使用 /api/stats，因为可能切换分组方式
const yearlyWordCount = computed(() =>
	mapValues(Object.fromEntries(listGrouped.value), (articles) => {
		const total = sumBy(articles, a => a.readingTime?.words ?? 0)
		return formatNumber(total)
	}),
)

function getArticleYear(article: ArticleProps) {
	try {
		return getZonedParts(article[sortOrder.value] as string).year.toString()
	}
	catch {
		return ''
	}
}
</script>

<template>
<!-- 此前本页无任何 h1，年份仅为 h2，缺少页面级标题。写法与 /link、首页一致。 -->
<!-- 注：BlogHeader 仅接受 tag 一个 prop，link.vue / tools.vue 上的 suffix 实为无效属性，此处不沿用。 -->
<div class="mobile-only">
	<BlogHeader to="/" tag="h1" />
</div>

<div class="archive proper-height">
	<PostOrderToggle
		v-model:is-ascending="isAscending"
		v-model:sort-order="sortOrder"
		v-model:category="category"
		:categories
	>
		<ZSecret>
			<ZToggle
				v-model="showTuning"
				label="密度调节"
			/>
		</ZSecret>
	</PostOrderToggle>

	<section
		v-if="recentHistoryItems.length > 0"
		class="archive-history-strip reading-surface-soft"
		aria-label="最近阅读与继续阅读"
		data-archive-history
	>
		<div class="archive-history-header">
			<span class="archive-history-title">
				<Icon name="tabler:history" aria-hidden="true" />
				<span>最近阅读 · 继续阅读</span>
			</span>
			<button
				type="button"
				class="archive-history-clear"
				data-archive-history-clear
				@click="handleClearHistory"
			>
				清空记录
			</button>
		</div>
		<div class="archive-history-grid">
			<UtilLink
				v-for="item in recentHistoryItems"
				:key="item.path"
				:to="item.path"
				class="archive-history-link"
			>
				<span class="archive-history-item-title">{{ item.title }}</span>
				<span class="archive-history-badge">{{ item.progressLabel }}</span>
			</UtilLink>
		</div>
	</section>
	<p class="sr-only" role="status" aria-live="polite" data-archive-history-status>
		{{ historyStatus }}
	</p>

	<section class="archive-filter-bar reading-surface-soft" aria-label="归档即时筛选">
		<div class="archive-search-row">
			<label class="sr-only" for="archive-search">按标题、摘要、分类或标签筛选归档</label>
			<div class="archive-search-box">
				<Icon name="tabler:search" class="archive-search-icon" aria-hidden="true" />
				<input
					id="archive-search"
					v-model="searchQuery"
					type="search"
					class="archive-search-input"
					:maxlength="MAX_ARCHIVE_QUERY_LENGTH"
					autocomplete="off"
					spellcheck="false"
					placeholder="按标题、摘要或标签实时筛选归档…"
				>
				<button
					v-if="searchQuery"
					type="button"
					class="archive-search-clear"
					aria-label="清空搜索关键词"
					@click="searchQuery = ''"
				>
					清空
				</button>
			</div>

			<div class="archive-status-row">
				<button
					type="button"
					class="archive-pill archive-bookmark-pill"
					:class="{ active: bookmarkedOnly }"
					data-archive-bookmarks
					:aria-pressed="bookmarkedOnly"
					@click="bookmarkedOnly = !bookmarkedOnly"
				>
					<Icon :name="bookmarkedOnly ? 'tabler:bookmark-filled' : 'tabler:bookmark'" aria-hidden="true" />
					<span>仅看收藏</span>
					<span class="archive-pill-count">{{ matchedBookmarkCount }}</span>
				</button>
				<p class="archive-filter-status" role="status" aria-live="polite">
					{{ statusText }}
				</p>
				<button
					v-if="hasActiveFilters"
					type="button"
					class="archive-reset-btn"
					@click="resetFilters"
				>
					重置筛选
				</button>
			</div>
		</div>

		<div v-if="facets.categories.length" class="archive-filter-group">
			<span class="archive-filter-label">分类</span>
			<div class="archive-filter-pills" role="group" aria-label="按分类筛选">
				<button
					type="button"
					class="archive-pill"
					:class="{ active: !category }"
					:aria-pressed="!category"
					@click="toggleCategory(undefined)"
				>
					全部
				</button>
				<button
					v-for="item in facets.categories"
					:key="item.name"
					type="button"
					class="archive-pill"
					:class="{ active: category === item.name }"
					:aria-pressed="category === item.name"
					@click="toggleCategory(item.name)"
				>
					<span>{{ item.name }}</span>
					<span class="archive-pill-count">{{ item.count }}</span>
				</button>
			</div>
		</div>

		<div v-if="facets.tags.length" class="archive-filter-group">
			<span class="archive-filter-label">标签</span>
			<div class="archive-filter-pills" role="group" aria-label="按标签筛选">
				<button
					type="button"
					class="archive-pill"
					:class="{ active: !selectedTag }"
					:aria-pressed="!selectedTag"
					@click="toggleTag(undefined)"
				>
					全部标签
				</button>
				<button
					v-for="item in facets.tags"
					:key="item.name"
					type="button"
					class="archive-pill"
					:class="{ active: selectedTag === item.name }"
					:aria-pressed="selectedTag === item.name"
					@click="toggleTag(item.name)"
				>
					<span>#{{ item.name }}</span>
					<span class="archive-pill-count">{{ item.count }}</span>
				</button>
			</div>
		</div>
	</section>

	<div v-if="listGrouped.length === 0" class="archive-empty reading-surface-soft" role="status">
		<p class="archive-empty-title">
			没有找到匹配当前条件的文章
		</p>
		<button
			type="button"
			class="archive-reset-btn archive-empty-reset"
			@click="resetFilters"
		>
			重置全部筛选
		</button>
	</div>

	<section
		v-for="[year, yearGroup] in listGrouped"
		:key="year"
		class="archive-group"
		:class="{ 'hide-info': column > 1 }"
		:style="{
			'--archive-item-gap': `${spacing}em`,
			'--archive-item-column': column,
		}"
	>
		<div class="archive-title">
			<h2 class="archive-year">
				{{ year }}
			</h2>

			<div class="archive-age">
				<span>{{ Number(year) - birthYear }}</span>
				<span class="age-label">岁</span>
			</div>

			<div class="archive-info">
				<span>{{ yearlyWordCount[year] }}字</span>
				<span>{{ yearGroup?.length }}篇</span>
			</div>
		</div>

		<TransitionGroup tag="menu" class="archive-list" name="float-in">
			<PostArchive
				v-for="article, index in yearGroup"
				:key="article.path"
				v-bind="article"
				:to="article.path"
				:use-updated="sortOrder === 'updated'"
				:style="getFixedDelay(index * 0.03)"
			/>
		</TransitionGroup>
	</section>

	<div v-if="showTuning" ref="tuning-panel" class="archive-tuning card">
		<ZSlider
			v-model="spacing"
			label="间距"
			:spring-min="-0.4"
			:spring-max="0.1"
			:list="['-0.3', '0']"
			min="-1"
			max=".2"
			step=".1"
		/>

		<ZSlider
			v-model="column"
			label="列数"
			min="1"
			max="8"
		/>
	</div>
</div>
</template>

<style lang="scss" scoped>
.archive {
	padding: 1rem; // 防止内部 outline 被 mask
	mask-image: linear-gradient(#FFF 50%, #FFF7);

	@media (max-width: $breakpoint-mobile) {
		padding: 0.75rem 0.5rem;
	}
}

.archive-filter-bar {
	display: flex;
	flex-direction: column;
	gap: 0.75rem;
	min-width: 0;
	margin: 0.9rem 0 1.25rem;
	padding: 0.85rem 1rem;
	border: 1px solid var(--c-border);
	border-radius: 0.85rem;

	@media (max-width: $breakpoint-mobile) {
		padding: 0.75rem;
	}
}

.archive-search-row {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: 0.6rem 0.9rem;
	min-width: 0;
}

.archive-search-box {
	display: flex;
	flex: 1 1 16rem;
	align-items: center;
	gap: 0.45rem;
	min-width: 0;
	padding: 0.4rem 0.7rem;
	border: 1px solid var(--c-border);
	border-radius: 0.6rem;
	background-color: var(--c-bg-1);
	transition: border-color 0.2s;

	&:focus-within {
		border-color: var(--c-primary);
	}
}

.archive-search-icon {
	flex-shrink: 0;
	color: var(--c-text-3);
}

.archive-search-input {
	flex: 1 1 auto;
	min-width: 0;
	width: 100%;
	border: 0;
	background: transparent;
	font-size: 0.9rem;
	color: var(--c-text-1);

	&:focus {
		outline: none;
	}

	&::placeholder {
		color: var(--c-text-3);
	}
}

.archive-search-clear {
	flex-shrink: 0;
	padding: 0.15rem 0.5rem;
	border-radius: 0.4rem;
	background-color: var(--c-bg-soft);
	font-size: 0.78rem;
	color: var(--c-text-2);
	transition: color 0.2s, background-color 0.2s;

	&:hover {
		background-color: var(--c-primary-soft);
		color: var(--c-primary);
	}
}

.archive-status-row {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 0.5rem;
	min-width: 0;
}

.archive-filter-status {
	margin: 0;
	font-size: 0.84rem;
	color: var(--c-text-2);
}

.archive-filter-group {
	display: flex;
	flex-wrap: wrap;
	align-items: baseline;
	gap: 0.45rem 0.65rem;
	min-width: 0;
}

.archive-filter-label {
	flex-shrink: 0;
	font-size: 0.78rem;
	font-weight: 600;
	color: var(--c-text-3);
}

.archive-filter-pills {
	display: flex;
	flex: 1 1 auto;
	flex-wrap: wrap;
	gap: 0.4rem;
	min-width: 0;
}

.archive-pill {
	display: inline-flex;
	align-items: center;
	gap: 0.3rem;
	max-width: 100%;
	padding: 0.22rem 0.65rem;
	border: 1px solid var(--c-border);
	border-radius: 999px;
	background-color: var(--c-bg-1);
	font-size: 0.8rem;
	line-height: 1.4;
	color: var(--c-text-2);
	transition: border-color 0.2s, background-color 0.2s, color 0.2s;

	&:hover {
		border-color: var(--c-primary);
		color: var(--c-primary);
	}

	&.active {
		border-color: var(--c-primary);
		background-color: var(--c-primary-soft);
		font-weight: 600;
		color: var(--c-primary);
	}
}

.archive-pill-count {
	opacity: 0.72;
	font-size: 0.74rem;
	font-variant-numeric: tabular-nums;
}

.archive-reset-btn {
	padding: 0.22rem 0.68rem;
	border: 1px solid var(--c-primary);
	border-radius: 999px;
	background-color: var(--c-primary-soft);
	font-size: 0.8rem;
	font-weight: 600;
	color: var(--c-primary);
	transition: opacity 0.2s;

	&:hover {
		opacity: 0.85;
	}
}

.archive-empty {
	display: flex;
	flex-direction: column;
	align-items: center;
	gap: 0.75rem;
	margin: 1.5rem 0;
	padding: 2rem 1rem;
	border: 1px dashed var(--c-border);
	border-radius: 0.85rem;
	text-align: center;
}

.archive-empty-title {
	margin: 0;
	font-size: 0.95rem;
	color: var(--c-text-2);
}

.archive-history-strip {
	display: flex;
	flex-direction: column;
	gap: 0.55rem;
	min-width: 0;
	margin: 0.75rem 0 0.5rem;
	padding: 0.7rem 0.85rem;
	border: 1px solid var(--c-border);
	border-radius: 0.85rem;
}

.archive-history-header {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: 0.5rem;
}

.archive-history-title {
	display: inline-flex;
	align-items: center;
	gap: 0.3rem;
	font-size: 0.8rem;
	font-weight: 600;
	color: var(--c-text-2);
}

.archive-history-clear {
	padding: 0.16rem 0.55rem;
	border: 1px solid var(--c-border);
	border-radius: 999px;
	background-color: var(--c-bg-1);
	font-size: 0.74rem;
	color: var(--c-text-3);
	cursor: pointer;
	transition: border-color 0.2s, color 0.2s;

	&:hover {
		border-color: var(--c-primary);
		color: var(--c-primary);
	}
}

.archive-history-grid {
	display: grid;
	grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
	gap: 0.45rem;
	min-width: 0;
}

.archive-history-link {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 0.5rem;
	min-width: 0;
	padding: 0.45rem 0.65rem;
	border: 1px solid var(--c-border);
	border-radius: 0.6rem;
	background-color: var(--c-bg-1);
	font-size: 0.8rem;
	color: var(--c-text-1);
	transition: border-color 0.2s, color 0.2s;

	&:hover {
		border-color: var(--c-primary);
		color: var(--c-primary);
	}
}

.archive-history-item-title {
	min-width: 0;
	overflow: hidden;
	white-space: nowrap;
	text-overflow: ellipsis;
}

.archive-history-badge {
	flex-shrink: 0;
	padding: 0.08rem 0.42rem;
	border-radius: 999px;
	background-color: var(--c-primary-soft);
	font-size: 0.72rem;
	font-variant-numeric: tabular-nums;
	font-weight: 600;
	color: var(--c-primary);
}

.sr-only {
	position: absolute;
	overflow: hidden;
	width: 1px;
	height: 1px;
	padding: 0;
	border: 0;
	white-space: nowrap;
	clip-path: inset(50%);
}

.archive-group {
	margin: 1rem 0 3rem;

	> .archive-list {
		display: grid;
		grid-template-columns: repeat(var(--archive-item-column), 1fr);
		column-gap: calc((5 - var(--archive-item-column)) * 0.2em);

		@media (max-width: $breakpoint-mobile) {
			grid-template-columns: 1fr;
		}
	}

	&.hide-info :deep(.dim-hover) {
		display: none;
	}
}

.archive-tuning {
	position: sticky;
	bottom: min(2em, 5%);

	> .z-slider {
		margin: 0.5em 0.8em;
	}
}

.archive-title {
	display: flex;
	justify-content: space-between;
	gap: 1em;
	position: sticky;
	opacity: 0.5;
	top: 0;
	font-size: min(1.5em, 5vw);
	color: transparent;
	transition: color 0.2s;

	&::selection, :hover > & {
		color: var(--c-text-3);
	}

	:hover > & .archive-age {
		opacity: 0;
	}

	> .archive-year, .archive-age {
		margin-bottom: -0.3em;
		mask-image: linear-gradient(#FFF 50%, transparent);
		font-family: var(--font-stroke-free);
		font-size: 3em;
		font-variant-numeric: tabular-nums;
		font-weight: 800;
		line-height: 1;
		z-index: -1;
		-webkit-text-stroke: 1px var(--c-text-3);
	}

	> .archive-age {
		position: absolute;
		inset-inline-end: 0;
		transition: opacity 0.2s;

		> .age-label {
			font-size: 0.5em;
			vertical-align: super;
		}
	}

	> .archive-info {
		display: flex;
		flex-wrap: wrap;
		justify-content: flex-end;
		column-gap: 0.5em;
	}

	@media (max-width: $breakpoint-mobile) {
		align-items: flex-end;
		position: static;
		font-size: 1rem;
		color: var(--c-text-3);

		> .archive-year {
			font-size: 2.2em;
		}

		> .archive-age {
			display: none;
		}
	}
}
</style>
