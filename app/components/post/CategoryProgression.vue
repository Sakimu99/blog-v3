<script setup lang="ts">
import type { ReadingHistoryEntry } from '~~/shared/utils/reading-history'
import { getSafeLocalStorage } from '~~/shared/utils/bookmarks'
import { tryReadReadingHistory } from '~~/shared/utils/reading-history'
import { computeCategoryProgression } from '~/utils/articleProgression'

const props = defineProps<{
	currentPath: string
}>()

const historyEntries = useState<ReadingHistoryEntry[]>('reader-history', () => [])
const historySessionFallback = useState<boolean>('reader-history-session-fallback', () => false)

const { data: categoryPool } = await useAsyncData(
	`category-progression-${props.currentPath}`,
	async () => {
		const query = queryCollection('content')
			.where('stem', 'LIKE', 'posts/%')
			.where('hidden', '=', false)

		if (!import.meta.dev)
			query.where('draft', '=', false)

		return query
			.select('categories', 'date', 'path', 'readingTime', 'title')
			.all()
	},
	{ default: () => [] },
)

onMounted(() => {
	if (historyEntries.value.length === 0 && !historySessionFallback.value) {
		const readResult = tryReadReadingHistory(getSafeLocalStorage())
		if (readResult.ok)
			historyEntries.value = readResult.entries
		else
			historySessionFallback.value = true
	}
})

const progression = computed(() =>
	computeCategoryProgression(props.currentPath, categoryPool.value, historyEntries.value),
)
</script>

<template>
<section
	v-if="progression"
	class="category-progression reading-surface-soft"
	data-category-progression
	:data-progression-category="progression.category"
	:aria-label="`分类「${progression.category}」学习路径进度`"
>
	<div class="progression-head">
		<div class="progression-title-wrap">
			<Icon name="tabler:route-2" aria-hidden="true" />
			<span class="progression-title">
				「{{ progression.category }}」学习路径 · 第 {{ progression.currentOrdinal }} / {{ progression.totalArticles }} 篇
			</span>
		</div>
		<UtilLink
			:to="progression.archiveHref"
			class="progression-archive-link"
			data-progression-archive-link
		>
			查看本分类全部 ({{ progression.totalArticles }})
		</UtilLink>
	</div>

	<div class="progression-meta">
		<span data-progression-stats>
			已完读 {{ progression.finishedArticles }} / {{ progression.totalArticles }} 篇（{{ progression.masteryPct }}%）
		</span>
		<span>· 分类剩余约 {{ progression.remainingMinutes }} / {{ progression.totalMinutes }} 分钟</span>
	</div>

	<div
		class="progression-track"
		role="progressbar"
		:aria-label="`分类 ${progression.category} 完读进度`"
		:aria-valuenow="progression.masteryPct"
		aria-valuemin="0"
		aria-valuemax="100"
	>
		<div class="progression-fill" :style="{ width: `${progression.masteryPct}%` }" />
	</div>

	<div class="progression-next-row">
		<UtilLink
			v-if="progression.nextUnread"
			:to="progression.nextUnread.path"
			class="progression-next-link"
			data-progression-next
		>
			<span class="progression-next-label">下一篇未读 (#{{ progression.nextUnread.ordinal }})</span>
			<span class="progression-next-title">{{ progression.nextUnread.title }}</span>
			<span class="progression-next-time">约 {{ progression.nextUnread.minutes }} 分钟 →</span>
		</UtilLink>
		<span v-else class="progression-mastered" data-progression-mastered>
			{{ progression.isMastered ? '本分类已全部完读，恭喜掌握全部内容！' : '本分类其余篇目均已完读，读完本文即可达成 100% 掌握。' }}
		</span>
	</div>
</section>
</template>

<style lang="scss" scoped>
.category-progression {
	contain: layout;
	display: flex;
	flex-direction: column;
	gap: 0.5rem;
	min-width: 0;
	margin: 1rem 0.5rem 0;
	padding: 0.85rem 1rem;
	border: 1px solid var(--c-border);
	border-radius: 0.85rem;
	font-size: 0.82rem;
	font-variant-numeric: tabular-nums;
}

.progression-head {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: 0.45rem 0.75rem;
}

.progression-title-wrap {
	display: inline-flex;
	align-items: center;
	gap: 0.35rem;
	min-width: 0;
	font-weight: 650;
	color: var(--c-text-1);

	> .iconify {
		flex-shrink: 0;
		color: var(--c-primary);
	}
}

.progression-archive-link {
	font-size: 0.76rem;
	font-weight: 600;
	color: var(--c-primary);

	&:hover {
		text-decoration: underline;
	}
}

.progression-meta {
	display: flex;
	flex-wrap: wrap;
	gap: 0.3rem;
	font-size: 0.76rem;
	color: var(--c-text-2);
}

.progression-track {
	overflow: hidden;
	height: 6px;
	border-radius: 999px;
	background-color: var(--c-bg-soft);
}

.progression-fill {
	height: 100%;
	border-radius: 999px;
	background-color: var(--c-primary);
	transition: width 0.25s ease;
}

.progression-next-row {
	display: flex;
	min-width: 0;
}

.progression-next-link {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: 0.35rem 0.6rem;
	width: 100%;
	min-width: 0;
	padding: 0.45rem 0.65rem;
	border: 1px solid var(--c-border);
	border-radius: 0.6rem;
	background-color: var(--c-bg-1);
	font-size: 0.78rem;
	color: var(--c-text-1);
	transition: border-color 0.2s, color 0.2s;

	&:hover {
		border-color: var(--c-primary);
		color: var(--c-primary);
	}
}

.progression-next-label {
	flex-shrink: 0;
	padding: 0.08rem 0.42rem;
	border-radius: 999px;
	background-color: var(--c-primary-soft);
	font-size: 0.72rem;
	font-weight: 600;
	color: var(--c-primary);
}

.progression-next-title {
	flex: 1 1 12rem;
	min-width: 0;
	overflow: hidden;
	font-weight: 600;
	white-space: nowrap;
	text-overflow: ellipsis;
}

.progression-next-time {
	flex-shrink: 0;
	font-size: 0.74rem;
	color: var(--c-text-2);
}

.progression-mastered {
	font-size: 0.76rem;
	color: var(--c-text-2);
}

@media (prefers-reduced-motion: reduce) {
	.progression-fill {
		transition: none;
	}
}

@media print {
	.category-progression {
		display: none;
	}
}
</style>
