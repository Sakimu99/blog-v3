<script setup lang="ts">
import type { BookmarkEntry } from '~~/shared/utils/bookmarks'
import type { ReadingHistoryEntry } from '~~/shared/utils/reading-history'
import type { TagExplorerSortKey } from '~/utils/tagExplorer'
import { getSafeLocalStorage, tryReadBookmarks } from '~~/shared/utils/bookmarks'
import { tryReadReadingHistory } from '~~/shared/utils/reading-history'
import {
	buildTagExplorerRows,
	MAX_TAG_QUERY_CHARS,
	TAG_EXPLORER_SORT_OPTIONS,
} from '~/utils/tagExplorer'

const appConfig = useAppConfig()
const layoutStore = useLayoutStore()
layoutStore.setAside(['blog-stats', 'blog-log'])

useSeoMeta({
	title: '标签',
	description: `${appConfig.title}的标签知识图谱，支持关键词检索、多维排序与本地阅读覆盖率追踪。`,
})

const { data: listRaw } = await useAsyncData('index_posts', () => useArticleIndexOptions(), { default: () => [] })

const searchQuery = ref('')
const sortBy = ref<TagExplorerSortKey>('count')
const bookmarks = useState<BookmarkEntry[]>('reader-bookmarks', () => [])
const bookmarksSessionFallback = useState<boolean>('reader-bookmarks-session-fallback', () => false)
const historyEntries = useState<ReadingHistoryEntry[]>('reader-history', () => [])
const historySessionFallback = useState<boolean>('reader-history-session-fallback', () => false)

const explorer = computed(() => buildTagExplorerRows(listRaw.value, {
	query: searchQuery.value,
	sortBy: sortBy.value,
	readingHistory: historyEntries.value,
	bookmarks: bookmarks.value,
}))

function resetFilters() {
	searchQuery.value = ''
	sortBy.value = 'count'
}

onMounted(() => {
	const storage = getSafeLocalStorage()
	if (!bookmarksSessionFallback.value) {
		const bmResult = tryReadBookmarks(storage)
		if (bmResult.ok)
			bookmarks.value = bmResult.entries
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
</script>

<template>
<div class="mobile-only">
	<BlogHeader to="/" />
</div>

<section class="tags-page proper-height">
	<header class="tags-header reading-card">
		<h1 class="text-creative">
			标签知识图谱
		</h1>
		<p>
			共整理 {{ explorer.totalTags }} 个主题标签、覆盖 {{ explorer.totalTaggedArticles }} 篇文章，支持关键词检索、多维排序与本地阅读覆盖率统计。
		</p>

		<div class="tags-toolbar">
			<div class="tags-search">
				<label for="tag-explorer-search" class="sr-only">搜索标签关键词</label>
				<Icon name="tabler:search" class="tags-search-icon" aria-hidden="true" />
				<input
					id="tag-explorer-search"
					v-model="searchQuery"
					type="search"
					class="tags-search-input"
					:maxlength="MAX_TAG_QUERY_CHARS"
					placeholder="筛选标签关键词，如 Cloudflare / macOS / 博客"
					data-tag-search
				>
				<button
					v-if="searchQuery"
					type="button"
					class="tags-clear-btn"
					aria-label="清空标签筛选"
					data-tag-search-clear
					@click="searchQuery = ''"
				>
					清空
				</button>
			</div>

			<div class="tags-sort-group" role="group" aria-label="标签排序方式">
				<button
					v-for="opt in TAG_EXPLORER_SORT_OPTIONS"
					:key="opt.id"
					type="button"
					class="tags-sort-pill"
					:class="{ active: sortBy === opt.id }"
					:data-tag-sort="opt.id"
					:aria-pressed="sortBy === opt.id"
					@click="sortBy = opt.id"
				>
					{{ opt.label }}
				</button>
			</div>
		</div>

		<p class="tags-status" role="status" aria-live="polite" data-tag-explorer-status>
			当前显示 {{ explorer.matchedTags }} / {{ explorer.totalTags }} 个标签
		</p>
	</header>

	<div v-if="explorer.rows.length > 0" class="tags-grid" data-tag-explorer-grid>
		<article
			v-for="row in explorer.rows"
			:key="row.tag"
			class="tag-card reading-card"
			:data-tag-row="row.tag"
		>
			<div class="tag-card-head">
				<NuxtLink :to="row.archiveHref" class="tag-card-link" :data-tag-link="row.tag">
					<span class="tag-hash" aria-hidden="true">#</span>
					<span class="tag-name">{{ row.tag }}</span>
				</NuxtLink>
				<span class="tag-count">{{ row.articleCount }} 篇</span>
			</div>

			<div class="tag-meta">
				<span>总计约 {{ row.totalReadingMinutes }} 分钟</span>
				<span v-if="row.latestDate">最新 {{ row.latestDate }}</span>
				<span v-if="row.bookmarkedCount > 0" class="tag-bookmarked">已收藏 {{ row.bookmarkedCount }}</span>
			</div>

			<div class="tag-coverage">
				<div class="tag-coverage-head">
					<span>个人阅读覆盖</span>
					<span class="tag-coverage-num" data-tag-coverage>{{ row.readCount }}/{{ row.articleCount }} ({{ row.coveragePct }}%)</span>
				</div>
				<div class="tag-progress-track" aria-hidden="true">
					<div class="tag-progress-fill" :style="{ width: `${row.coveragePct}%` }" />
				</div>
			</div>
		</article>
	</div>

	<div v-else class="tags-empty reading-card" data-tag-explorer-empty>
		<p>未找到与“{{ searchQuery }}”匹配的标签。</p>
		<button
			type="button"
			class="tags-reset-btn"
			data-tag-explorer-reset
			@click="resetFilters"
		>
			重置筛选
		</button>
	</div>
</section>
</template>

<style lang="scss" scoped>
.tags-page {
	display: grid;
	gap: 1rem;
	margin: 1rem;

	@media (max-width: $breakpoint-mobile) {
		margin: 0.75rem 0.5rem;
	}
}

.tags-header {
	padding: 1rem 1.2rem;

	> h1 {
		margin-bottom: 0.25em;
		font-size: clamp(1.9rem, 5vw, 2.75rem);
	}

	> p {
		opacity: 0.78;
		font-size: 0.92rem;
		line-height: 1.65;
	}

	@media (max-width: $breakpoint-mobile) {
		padding: 0.9rem 1rem;
		border-radius: 0.85rem;
	}
}

.tags-toolbar {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 0.65rem;
	margin-top: 0.85rem;
}

.tags-search {
	display: flex;
	flex: 1 1 14rem;
	align-items: center;
	gap: 0.45rem;
	padding: 0.38rem 0.7rem;
	border: 1px solid var(--c-border);
	border-radius: 0.65rem;
	background-color: var(--c-bg-soft);
}

.tags-search-icon {
	flex-shrink: 0;
	opacity: 0.6;
}

.tags-search-input {
	flex: 1 1 auto;
	min-width: 0;
	border: none;
	background: transparent;
	font-size: 0.88rem;
	color: var(--c-text-1);
	outline: none;
}

.tags-clear-btn {
	flex-shrink: 0;
	padding: 0.15rem 0.45rem;
	border: 1px solid var(--c-border);
	border-radius: 0.45rem;
	background-color: var(--c-bg-1);
	font-size: 0.78rem;
	color: var(--c-text-2);
	cursor: pointer;

	&:hover {
		border-color: var(--c-primary);
		color: var(--c-primary);
	}
}

.tags-sort-group {
	display: flex;
	flex-wrap: wrap;
	gap: 0.4rem;
}

.tags-sort-pill {
	padding: 0.35rem 0.7rem;
	border: 1px solid var(--c-border);
	border-radius: 999px;
	background-color: var(--c-bg-soft);
	font-size: 0.82rem;
	color: var(--c-text-2);
	cursor: pointer;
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

.tags-status {
	margin-top: 0.65rem;
	font-size: 0.82rem;
	font-variant-numeric: tabular-nums;
	color: var(--c-text-2);
}

.tags-grid {
	display: grid;
	grid-template-columns: repeat(auto-fill, minmax(15.5rem, 1fr));
	gap: 0.75rem;

	@media (max-width: $breakpoint-mobile) {
		grid-template-columns: 1fr;
		gap: 0.6rem;
	}
}

.tag-card {
	display: flex;
	flex-direction: column;
	gap: 0.55rem;
	min-width: 0;
	padding: 0.9rem 1rem;
}

.tag-card-head {
	display: flex;
	align-items: baseline;
	justify-content: space-between;
	gap: 0.5rem;
}

.tag-card-link {
	display: inline-flex;
	align-items: baseline;
	gap: 0.2rem;
	min-width: 0;
	font-size: 1rem;
	font-weight: 700;
	color: var(--c-text-1);
	transition: color 0.2s;

	&:hover {
		color: var(--c-primary);
	}
}

.tag-hash {
	color: var(--c-primary);
}

.tag-name {
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.tag-count {
	flex-shrink: 0;
	padding: 0.1rem 0.5rem;
	border-radius: 999px;
	background-color: var(--c-bg-soft);
	font-size: 0.78rem;
	font-weight: 600;
	font-variant-numeric: tabular-nums;
	color: var(--c-text-2);
}

.tag-meta {
	display: flex;
	flex-wrap: wrap;
	gap: 0.45rem 0.75rem;
	font-size: 0.8rem;
	font-variant-numeric: tabular-nums;
	color: var(--c-text-2);
}

.tag-bookmarked {
	color: var(--c-primary);
}

.tag-coverage {
	margin-top: auto;
	padding-top: 0.25rem;
}

.tag-coverage-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 0.5rem;
	margin-bottom: 0.3rem;
	font-size: 0.76rem;
	color: var(--c-text-2);
}

.tag-coverage-num {
	font-variant-numeric: tabular-nums;
}

.tag-progress-track {
	overflow: hidden;
	width: 100%;
	height: 0.35rem;
	border-radius: 999px;
	background-color: var(--c-bg-soft);
}

.tag-progress-fill {
	height: 100%;
	border-radius: 999px;
	background-color: var(--c-primary);
	transition: width 0.2s ease;
}

.tags-empty {
	display: flex;
	flex-direction: column;
	align-items: center;
	gap: 0.75rem;
	padding: 2rem 1rem;
	text-align: center;
	color: var(--c-text-2);
}

.tags-reset-btn {
	padding: 0.4rem 0.9rem;
	border: 1px solid var(--c-primary);
	border-radius: 999px;
	background-color: var(--c-primary-soft);
	font-size: 0.85rem;
	font-weight: 600;
	color: var(--c-primary);
	cursor: pointer;
}

.sr-only {
	position: absolute;
	overflow: hidden;
	width: 1px;
	height: 1px;
	margin: -1px;
	padding: 0;
	border: 0;
	clip-path: inset(50%);
	white-space: nowrap;
}

@media print {
	.tags-toolbar,
	.tags-empty {
		display: none;
	}
}
</style>
