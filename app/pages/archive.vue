<script setup lang="ts">
import type { BookmarkEntry } from '~~/shared/utils/bookmarks'
import type { ReaderFontSize, ReaderLineHeight } from '~~/shared/utils/reader-prefs'
import type { ReadingHistoryEntry } from '~~/shared/utils/reading-history'
import type { ReadingNoteEntry } from '~~/shared/utils/reading-notes'
import type { ArticleProps } from '~/types/article'
import type { ArchiveDurationFilter, ArchiveReadingState } from '~/utils/readingDigest'
import type { ArticleChecklistEntry } from '~/utils/studyChecklist'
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
import { getSafeLocalStorage, tryReadBookmarks, writeBookmarks } from '~~/shared/utils/bookmarks'
import {
	parseReaderBackup,
	READER_BACKUP_FORMAT,
	serializeReaderBackup,
} from '~~/shared/utils/reader-backup'
import {
	getReaderFontSizeCssValue,
	getReaderLineHeightCssValue,
	READER_FONT_SIZE_OPTIONS,
	READER_LINE_HEIGHT_OPTIONS,
	tryReadReaderFontSize,
	tryReadReaderLineHeight,
	writeReaderFontSize,
	writeReaderLineHeight,
} from '~~/shared/utils/reader-prefs'
import {
	computeMonthlyReadingGoalProgress,
	DEFAULT_MONTHLY_READING_GOAL,
	MAX_MONTHLY_READING_GOAL,
	MIN_MONTHLY_READING_GOAL,
	normalizeMonthlyReadingGoal,
	tryReadMonthlyReadingGoal,
	writeMonthlyReadingGoal,
} from '~~/shared/utils/reading-goal'
import {
	formatReadingProgressLabel,
	tryReadReadingHistory,
	writeReadingHistory,
} from '~~/shared/utils/reading-history'
import {
	deleteReadingNote,
	tryReadReadingNotes,
	writeReadingNotes,
} from '~~/shared/utils/reading-notes'
import { computeArchiveInsights } from '~/utils/archiveInsights'
import {
	filterArticlesByTagsIntersection,
	hasArchiveTagSelected,
	MAX_ARCHIVE_SELECTED_TAGS,
	parseArchiveTagList,
	serializeArchiveTagList,
	toggleArchiveTagSelection,
} from '~/utils/archiveTags'
import {
	computeCategoryMasteryMatrix,
} from '~/utils/categoryMastery'
import {
	buildReaderKnowledgePackMarkdown,
} from '~/utils/knowledgePack'
import {
	ARCHIVE_DURATION_OPTIONS,
	ARCHIVE_READING_STATE_OPTIONS,
	buildReadingListMarkdown,
	filterArchiveByReadingState,
} from '~/utils/readingDigest'
import {
	buildStudyNotebookMarkdown,
	filterStudyNotes,
	MAX_NOTE_QUERY_CHARS,
} from '~/utils/readingNotes'
import {
	buildNextReadingQueue,
	extractArchiveYearFacets,
	filterArticlesByYear,
	normalizeArchiveYearParam,
} from '~/utils/readingRecommendations'
import {
	computeReadingStreakHeatmap,
	formatReadingHeatmapCellLabel,
} from '~/utils/readingStreak'
import { tryReadStudyChecklists } from '~/utils/studyChecklist'
import {
	computeTagCooccurrencePairs,
	isTagPairSelected,
} from '~/utils/tagClusters'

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
const selectedTags = ref<string[]>(parseArchiveTagList(route.query.tag))
const tagLimitNotice = ref('')
const selectedYear = ref<string | undefined>(normalizeArchiveYearParam(route.query.year))
const searchQuery = ref<string>(initialParams.query)
const bookmarks = useState<BookmarkEntry[]>('reader-bookmarks', () => [])
const bookmarksSessionFallback = useState<boolean>('reader-bookmarks-session-fallback', () => false)
const historyEntries = useState<ReadingHistoryEntry[]>('reader-history', () => [])
const historySessionFallback = useState<boolean>('reader-history-session-fallback', () => false)
const fontSize = useState<ReaderFontSize>('reader-font-size', () => 'normal')
const fontSizeSessionFallback = useState<boolean>('reader-font-size-session-fallback', () => false)
const lineHeight = useState<ReaderLineHeight>('reader-line-height', () => 'normal')
const lineHeightSessionFallback = useState<boolean>('reader-line-height-session-fallback', () => false)
const readingNotes = useState<ReadingNoteEntry[]>('reader-notes', () => [])
const notesSessionFallback = useState<boolean>('reader-notes-session-fallback', () => false)
const studyChecklists = useState<ArticleChecklistEntry[]>('reader-checklists', () => [])
const checklistsSessionFallback = useState<boolean>('reader-checklists-session-fallback', () => false)
const monthlyGoal = useState<number>('reader-monthly-goal', () => DEFAULT_MONTHLY_READING_GOAL)
const goalSessionFallback = useState<boolean>('reader-monthly-goal-session-fallback', () => false)
const historyStatus = ref('')
const readingState = ref<ArchiveReadingState>('all')
const durationFilter = ref<ArchiveDurationFilter>('all')
const bookmarkedOnly = computed({
	get: () => readingState.value === 'bookmarked',
	set: (val: boolean) => {
		readingState.value = val ? 'bookmarked' : 'all'
	},
})
const showImportPanel = ref(false)
const importDraft = ref('')
const backupStatus = ref('')
const digestStatus = ref('')
const showNotebookPanel = ref(false)
const showInsightsPanel = ref(false)
const showNextReadingPanel = ref(false)
const heatmapNowMs = ref<number>(Date.now())
const notebookQuery = ref('')
const notebookStatus = ref('')
const knowledgePackStatus = ref('')
let backupTimer: ReturnType<typeof setTimeout> | undefined
let digestTimer: ReturnType<typeof setTimeout> | undefined
let notebookTimer: ReturnType<typeof setTimeout> | undefined
let knowledgePackTimer: ReturnType<typeof setTimeout> | undefined
const activeBlobUrls = new Set<string>()
const activeBlobTimers = new Set<ReturnType<typeof setTimeout>>()

const importPreview = computed(() => {
	if (!importDraft.value.trim())
		return null
	return parseReaderBackup(importDraft.value)
})

const previewFontLabel = computed(() => {
	const preview = importPreview.value
	if (!preview?.ok)
		return ''
	return READER_FONT_SIZE_OPTIONS.find(opt => opt.id === preview.data.fontSize)?.label ?? '标准'
})

const previewLineHeightLabel = computed(() => {
	const preview = importPreview.value
	if (!preview?.ok)
		return ''
	return READER_LINE_HEIGHT_OPTIONS.find(opt => opt.id === preview.data.lineHeight)?.label ?? '标准'
})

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
const articleTitleMap = computed(() => new Map(
	listSorted.value
		.filter(article => Boolean(article.path && article.title))
		.map(article => [article.path!, article.title!]),
))
const notedPathSet = computed(() => new Set(
	readingNotes.value
		.filter(item => Boolean(item.content?.trim()))
		.map(item => item.path),
))
const matchedNotedCount = computed(() =>
	listSorted.value.filter(article => Boolean(article.path && notedPathSet.value.has(article.path))).length,
)
const filteredNotebookItems = computed(() =>
	filterStudyNotes(readingNotes.value, notebookQuery.value, articleTitleMap.value).map(entry => ({
		...entry,
		resolvedTitle: articleTitleMap.value.get(entry.path) || entry.title || entry.path,
	})),
)

const facets = computed(() => extractArchiveFacets(listSorted.value))
const yearFacets = computed(() => extractArchiveYearFacets(listSorted.value))

const listFiltered = computed(() => {
	const base = filterArchiveArticles(listSorted.value, {
		category: category.value,
		query: searchQuery.value,
	})
	const byTags = filterArticlesByTagsIntersection(base, selectedTags.value)
	const byYear = filterArticlesByYear(byTags, selectedYear.value)
	return filterArchiveByReadingState(byYear, {
		readingState: readingState.value,
		duration: durationFilter.value,
		bookmarkedPaths: bookmarkedPathSet.value,
		historyEntries: historyEntries.value,
		notesEntries: readingNotes.value,
	})
})

const archiveInsights = computed(() => computeArchiveInsights(listFiltered.value, {
	bookmarks: bookmarks.value,
	readingHistory: historyEntries.value,
	notesEntries: readingNotes.value,
}))

const categoryMastery = computed(() => computeCategoryMasteryMatrix(listSorted.value, {
	readingHistory: historyEntries.value,
	bookmarks: bookmarks.value,
	notesEntries: readingNotes.value,
}))

const tagClusterBridges = computed(() => computeTagCooccurrencePairs(listSorted.value, {
	readingHistory: historyEntries.value,
	maxPairs: 12,
}))

const tagClusterDisplay = computed(() => {
	if (tagClusterBridges.value.pairs.length > 0) {
		return {
			mode: 'bridge' as const,
			pairs: tagClusterBridges.value.pairs,
		}
	}
	const fallback = computeTagCooccurrencePairs(listSorted.value, {
		readingHistory: historyEntries.value,
		minPairCount: 1,
		maxPairs: 6,
	})
	return {
		mode: 'single' as const,
		pairs: fallback.pairs,
	}
})

const readingStreak = computed(() => computeReadingStreakHeatmap(historyEntries.value, {
	nowMs: heatmapNowMs.value,
}))

const monthlyGoalProgress = computed(() => computeMonthlyReadingGoalProgress(
	historyEntries.value,
	monthlyGoal.value,
	{ nowMs: heatmapNowMs.value },
))

const nextReadingQueue = computed(() => buildNextReadingQueue(listSorted.value, {
	bookmarks: bookmarks.value,
	readingHistory: historyEntries.value,
	notesEntries: readingNotes.value,
	limit: 5,
}))

const hasActiveFilters = computed(() =>
	Boolean(
		category.value
		|| selectedTags.value.length > 0
		|| selectedYear.value
		|| searchQuery.value.trim()
		|| readingState.value !== 'all'
		|| durationFilter.value !== 'all',
	),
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

function isTagSelected(name: string): boolean {
	return hasArchiveTagSelected(selectedTags.value, name)
}

function toggleTag(name?: string) {
	if (!name) {
		selectedTags.value = []
		tagLimitNotice.value = ''
		return
	}
	const result = toggleArchiveTagSelection(selectedTags.value, name, MAX_ARCHIVE_SELECTED_TAGS)
	selectedTags.value = result.tags
	tagLimitNotice.value = result.limitReached
		? `最多同时组合 ${MAX_ARCHIVE_SELECTED_TAGS} 个标签交集筛选，请先移除一个已选标签`
		: ''
}

function applyTagPairFilter(tagA: string, tagB: string) {
	if (isTagPairSelected(selectedTags.value, tagA, tagB)) {
		selectedTags.value = []
		tagLimitNotice.value = ''
		return
	}
	selectedTags.value = [tagA, tagB]
	tagLimitNotice.value = ''
}

function adjustMonthlyGoal(delta: number) {
	const nextTarget = normalizeMonthlyReadingGoal(monthlyGoal.value + delta)
	monthlyGoal.value = nextTarget
	const persisted = writeMonthlyReadingGoal(nextTarget, getSafeLocalStorage())
	goalSessionFallback.value = !persisted
}

function toggleYear(year?: string) {
	selectedYear.value = selectedYear.value === year ? undefined : year
}

function resetFilters() {
	category.value = undefined
	selectedTags.value = []
	tagLimitNotice.value = ''
	selectedYear.value = undefined
	searchQuery.value = ''
	readingState.value = 'all'
	durationFilter.value = 'all'
}

function setDigestStatus(message: string) {
	digestStatus.value = message
	if (digestTimer !== undefined)
		clearTimeout(digestTimer)
	digestTimer = setTimeout(() => {
		digestStatus.value = ''
		digestTimer = undefined
	}, 4000)
}

function buildCurrentReadingList() {
	const parts: string[] = []
	if (readingState.value !== 'all') {
		const label = ARCHIVE_READING_STATE_OPTIONS.find(o => o.id === readingState.value)?.label
		if (label)
			parts.push(`状态:${label}`)
	}
	if (durationFilter.value !== 'all') {
		const label = ARCHIVE_DURATION_OPTIONS.find(o => o.id === durationFilter.value)?.label
		if (label)
			parts.push(`时长:${label}`)
	}
	if (category.value)
		parts.push(`分类:${category.value}`)
	if (selectedTags.value.length > 0)
		parts.push(`标签:${selectedTags.value.map(t => `#${t}`).join(' + ')}`)
	if (selectedYear.value)
		parts.push(`年份:${selectedYear.value}`)
	if (searchQuery.value.trim())
		parts.push(`关键词:${searchQuery.value.trim()}`)

	return buildReadingListMarkdown(listFiltered.value, {
		siteOrigin: appConfig.url,
		siteTitle: appConfig.title,
		filterSummary: parts.join(' · ') || '全部文章',
		bookmarkedPaths: bookmarkedPathSet.value,
		historyEntries: historyEntries.value,
		notesEntries: readingNotes.value,
	})
}

async function handleCopyReadingList() {
	const result = buildCurrentReadingList()
	const ok = await copyBackupText(result.markdown)
	setDigestStatus(
		ok
			? `已复制 Markdown 阅读清单（${result.count} 篇）`
			: '剪贴板不可用，请点击「导出清单 (.md)」直接下载文件',
	)
}

function handleDownloadReadingList() {
	if (typeof document === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
		setDigestStatus('当前浏览器环境不支持本地文件下载')
		return
	}
	const result = buildCurrentReadingList()
	const blob = new Blob([result.markdown], { type: 'text/markdown;charset=utf-8' })
	const objectUrl = URL.createObjectURL(blob)
	activeBlobUrls.add(objectUrl)
	try {
		const anchor = document.createElement('a')
		anchor.href = objectUrl
		anchor.download = result.filename
		anchor.style.display = 'none'
		document.body.appendChild(anchor)
		anchor.click()
		anchor.remove()
	}
	finally {
		const timer = setTimeout(() => {
			URL.revokeObjectURL(objectUrl)
			activeBlobUrls.delete(objectUrl)
			activeBlobTimers.delete(timer)
		}, 1000)
		activeBlobTimers.add(timer)
	}
	setDigestStatus(`已导出 ${result.filename}（${result.count} 篇）`)
}

function setNotebookStatus(message: string) {
	notebookStatus.value = message
	if (notebookTimer !== undefined)
		clearTimeout(notebookTimer)
	notebookTimer = setTimeout(() => {
		notebookStatus.value = ''
		notebookTimer = undefined
	}, 4000)
}

function toggleNotebookPanel() {
	showNotebookPanel.value = !showNotebookPanel.value
}

function toggleInsightsPanel() {
	if (!showInsightsPanel.value)
		heatmapNowMs.value = Date.now()
	showInsightsPanel.value = !showInsightsPanel.value
}

function setKnowledgePackStatus(message: string) {
	knowledgePackStatus.value = message
	if (knowledgePackTimer !== undefined)
		clearTimeout(knowledgePackTimer)
	knowledgePackTimer = setTimeout(() => {
		knowledgePackStatus.value = ''
		knowledgePackTimer = undefined
	}, 4000)
}

function buildCurrentKnowledgePack() {
	return buildReaderKnowledgePackMarkdown({
		articles: listSorted.value,
		readingHistory: historyEntries.value,
		bookmarks: bookmarks.value,
		notesEntries: readingNotes.value,
		checklistEntries: studyChecklists.value,
		monthlyGoal: monthlyGoal.value,
		siteOrigin: appConfig.url,
		siteTitle: appConfig.title,
		nowMs: Date.now(),
	})
}

async function handleCopyKnowledgePack() {
	const pack = buildCurrentKnowledgePack()
	const ok = await copyBackupText(pack.markdown)
	setKnowledgePackStatus(
		ok
			? `已复制知识汇总 Markdown（${pack.categoryCount} 分类 · ${pack.bookmarkedCount} 藏 / ${pack.notedCount} 记）`
			: '剪贴板不可用，请点击「导出知识汇总 (.md)」直接下载文件',
	)
}

function handleDownloadKnowledgePack() {
	if (typeof document === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
		setKnowledgePackStatus('当前浏览器环境不支持本地文件下载')
		return
	}
	const pack = buildCurrentKnowledgePack()
	const blob = new Blob([pack.markdown], { type: 'text/markdown;charset=utf-8' })
	const objectUrl = URL.createObjectURL(blob)
	activeBlobUrls.add(objectUrl)
	try {
		const anchor = document.createElement('a')
		anchor.href = objectUrl
		anchor.download = pack.filename
		anchor.style.display = 'none'
		document.body.appendChild(anchor)
		anchor.click()
		anchor.remove()
	}
	finally {
		const timer = setTimeout(() => {
			URL.revokeObjectURL(objectUrl)
			activeBlobUrls.delete(objectUrl)
			activeBlobTimers.delete(timer)
		}, 1000)
		activeBlobTimers.add(timer)
	}
	setKnowledgePackStatus(`已导出 ${pack.filename}（${pack.categoryCount} 分类 · ${pack.notedCount} 记）`)
}

function toggleNextReadingPanel() {
	showNextReadingPanel.value = !showNextReadingPanel.value
}

function handleDeleteNotebookEntry(path: string) {
	const storage = getSafeLocalStorage()
	const next = deleteReadingNote(readingNotes.value, path)
	readingNotes.value = next.entries
	const persisted = writeReadingNotes(next.entries, storage)
	notesSessionFallback.value = !persisted
	setNotebookStatus(
		persisted
			? '已删除该篇学习笔记'
			: '已从当前会话删除该篇学习笔记（浏览器存储受限）',
	)
}

async function handleCopyNotebook() {
	const result = buildStudyNotebookMarkdown(filteredNotebookItems.value, {
		siteOrigin: appConfig.url,
		siteTitle: appConfig.title,
		query: notebookQuery.value,
		titleLookup: articleTitleMap.value,
	})
	const ok = await copyBackupText(result.markdown)
	setNotebookStatus(
		ok
			? `已复制 Markdown 学习笔记本（${result.count} 篇）`
			: '剪贴板不可用，请点击「导出笔记本 (.md)」直接下载文件',
	)
}

function handleDownloadNotebook() {
	if (typeof document === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
		setNotebookStatus('当前浏览器环境不支持本地文件下载')
		return
	}
	const result = buildStudyNotebookMarkdown(filteredNotebookItems.value, {
		siteOrigin: appConfig.url,
		siteTitle: appConfig.title,
		query: notebookQuery.value,
		titleLookup: articleTitleMap.value,
	})
	const blob = new Blob([result.markdown], { type: 'text/markdown;charset=utf-8' })
	const objectUrl = URL.createObjectURL(blob)
	activeBlobUrls.add(objectUrl)
	try {
		const anchor = document.createElement('a')
		anchor.href = objectUrl
		anchor.download = result.filename
		anchor.style.display = 'none'
		document.body.appendChild(anchor)
		anchor.click()
		anchor.remove()
	}
	finally {
		const timer = setTimeout(() => {
			URL.revokeObjectURL(objectUrl)
			activeBlobUrls.delete(objectUrl)
			activeBlobTimers.delete(timer)
		}, 1000)
		activeBlobTimers.add(timer)
	}
	setNotebookStatus(`已导出 ${result.filename}（${result.count} 篇）`)
}

function handleClearHistory() {
	heatmapNowMs.value = Date.now()
	historyEntries.value = []
	const persisted = writeReadingHistory([], getSafeLocalStorage())
	historySessionFallback.value = !persisted
	historyStatus.value = '已清空最近阅读记录'
}

function setBackupStatus(message: string) {
	backupStatus.value = message
	if (backupTimer !== undefined)
		clearTimeout(backupTimer)
	backupTimer = setTimeout(() => {
		backupStatus.value = ''
		backupTimer = undefined
	}, 4000)
}

async function copyBackupText(text: string): Promise<boolean> {
	if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
		try {
			await navigator.clipboard.writeText(text)
			return true
		}
		catch {
			// 降级到隐藏 textarea 复制
		}
	}
	if (typeof document === 'undefined')
		return false
	try {
		const el = document.createElement('textarea')
		el.value = text
		el.setAttribute('readonly', '')
		el.style.position = 'fixed'
		el.style.opacity = '0'
		document.body.appendChild(el)
		el.select()
		const ok = document.execCommand('copy')
		el.remove()
		return ok
	}
	catch {
		return false
	}
}

async function handleExportBackup() {
	const json = serializeReaderBackup({
		fontSize: fontSize.value,
		lineHeight: lineHeight.value,
		monthlyGoal: monthlyGoal.value,
		bookmarks: bookmarks.value,
		history: historyEntries.value,
		notes: readingNotes.value,
	})
	const ok = await copyBackupText(json)
	if (ok) {
		setBackupStatus(`已复制阅读数据备份（收藏 ${bookmarks.value.length} 篇 · 历史 ${historyEntries.value.length} 条 · 笔记 ${readingNotes.value.length} 篇）`)
	}
	else {
		importDraft.value = json
		showImportPanel.value = true
		setBackupStatus('剪贴板不可用，已将备份 JSON 填入下方文本框供手动复制')
	}
}

function toggleImportPanel() {
	showImportPanel.value = !showImportPanel.value
}

function closeImportPanel() {
	showImportPanel.value = false
	importDraft.value = ''
}

function handleApplyBackup() {
	const parsed = parseReaderBackup(importDraft.value)
	if (!parsed.ok) {
		setBackupStatus(parsed.error)
		return
	}
	const storage = getSafeLocalStorage()
	heatmapNowMs.value = Date.now()
	bookmarks.value = parsed.data.bookmarks
	historyEntries.value = parsed.data.history
	readingNotes.value = parsed.data.notes
	fontSize.value = parsed.data.fontSize
	lineHeight.value = parsed.data.lineHeight
	if (typeof document !== 'undefined') {
		document.documentElement.style.setProperty('--article-font-size', getReaderFontSizeCssValue(parsed.data.fontSize))
		document.documentElement.style.setProperty('--article-line-height', getReaderLineHeightCssValue(parsed.data.lineHeight))
	}

	const bmOk = writeBookmarks(parsed.data.bookmarks, storage)
	const histOk = writeReadingHistory(parsed.data.history, storage)
	const notesOk = writeReadingNotes(parsed.data.notes, storage)
	const fontOk = writeReaderFontSize(parsed.data.fontSize, storage)
	const lhOk = writeReaderLineHeight(parsed.data.lineHeight, storage)
	let goalOk = true
	if (parsed.data.monthlyGoal !== undefined) {
		monthlyGoal.value = parsed.data.monthlyGoal
		goalOk = writeMonthlyReadingGoal(parsed.data.monthlyGoal, storage)
		goalSessionFallback.value = !goalOk
	}
	bookmarksSessionFallback.value = !bmOk
	historySessionFallback.value = !histOk
	notesSessionFallback.value = !notesOk
	fontSizeSessionFallback.value = !fontOk
	lineHeightSessionFallback.value = !lhOk

	const fontLabel = READER_FONT_SIZE_OPTIONS.find(opt => opt.id === parsed.data.fontSize)?.label ?? '标准'
	const lhLabel = READER_LINE_HEIGHT_OPTIONS.find(opt => opt.id === parsed.data.lineHeight)?.label ?? '标准'
	const persistedAll = bmOk && histOk && notesOk && fontOk && lhOk && goalOk
	showImportPanel.value = false
	importDraft.value = ''
	setBackupStatus(
		persistedAll
			? `已恢复阅读数据：收藏 ${parsed.data.bookmarks.length} 篇 · 历史 ${parsed.data.history.length} 条 · 笔记 ${parsed.data.notes.length} 篇 · 字号「${fontLabel}」· 行距「${lhLabel}」`
			: `已恢复到当前会话（浏览器存储受限）：收藏 ${parsed.data.bookmarks.length} 篇 · 历史 ${parsed.data.history.length} 条 · 笔记 ${parsed.data.notes.length} 篇 · 字号「${fontLabel}」· 行距「${lhLabel}」`,
	)
}

onMounted(() => {
	heatmapNowMs.value = Date.now()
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
	if (!fontSizeSessionFallback.value) {
		const fontResult = tryReadReaderFontSize(storage)
		if (fontResult.ok)
			fontSize.value = fontResult.size
		else
			fontSizeSessionFallback.value = true
	}
	if (!lineHeightSessionFallback.value) {
		const lhResult = tryReadReaderLineHeight(storage)
		if (lhResult.ok)
			lineHeight.value = lhResult.lineHeight
		else
			lineHeightSessionFallback.value = true
	}
	if (!notesSessionFallback.value) {
		const notesResult = tryReadReadingNotes(storage)
		if (notesResult.ok)
			readingNotes.value = notesResult.entries
		else
			notesSessionFallback.value = true
	}
	if (!checklistsSessionFallback.value) {
		const chkResult = tryReadStudyChecklists(storage)
		if (chkResult.ok)
			studyChecklists.value = chkResult.entries
		else
			checklistsSessionFallback.value = true
	}
	if (!goalSessionFallback.value) {
		const goalResult = tryReadMonthlyReadingGoal(storage)
		if (goalResult.ok)
			monthlyGoal.value = goalResult.targetCount
		else
			goalSessionFallback.value = true
	}
	if (typeof document !== 'undefined') {
		document.documentElement.style.setProperty('--article-font-size', getReaderFontSizeCssValue(fontSize.value))
		document.documentElement.style.setProperty('--article-line-height', getReaderLineHeightCssValue(lineHeight.value))
	}
})

onBeforeUnmount(() => {
	if (backupTimer !== undefined) {
		clearTimeout(backupTimer)
		backupTimer = undefined
	}
	if (digestTimer !== undefined) {
		clearTimeout(digestTimer)
		digestTimer = undefined
	}
	if (notebookTimer !== undefined) {
		clearTimeout(notebookTimer)
		notebookTimer = undefined
	}
	if (knowledgePackTimer !== undefined) {
		clearTimeout(knowledgePackTimer)
		knowledgePackTimer = undefined
	}
	for (const timer of activeBlobTimers)
		clearTimeout(timer)
	activeBlobTimers.clear()
	if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
		for (const url of activeBlobUrls)
			URL.revokeObjectURL(url)
	}
	activeBlobUrls.clear()
})

watch(
	[category, selectedTags, selectedYear, searchQuery],
	([nextCategory, nextTags, nextYear, nextQuery]) => {
		if (!import.meta.client)
			return
		const serializedTags = serializeArchiveTagList(nextTags, MAX_ARCHIVE_SELECTED_TAGS)
		const desired = buildArchiveQueryParams({
			category: nextCategory,
			tag: serializedTags,
			query: nextQuery,
		})
		const desiredYear = normalizeArchiveYearParam(nextYear)
		const currentParsed = parseArchiveQueryParams(route.query)
		const currentTags = serializeArchiveTagList(parseArchiveTagList(route.query.tag, MAX_ARCHIVE_SELECTED_TAGS), MAX_ARCHIVE_SELECTED_TAGS)
		const current = buildArchiveQueryParams({
			category: currentParsed.category,
			tag: currentTags,
			query: currentParsed.query,
		})
		const currentYear = normalizeArchiveYearParam(route.query.year)
		if (
			desired.category === current.category
			&& desired.tag === current.tag
			&& desired.q === current.q
			&& desiredYear === currentYear
		) {
			return
		}
		const mergedQuery: Record<string, any> = { ...route.query }
		delete mergedQuery.category
		delete mergedQuery.tag
		delete mergedQuery.q
		delete mergedQuery.year
		Object.assign(mergedQuery, desired)
		if (desiredYear)
			mergedQuery.year = desiredYear
		router.replace({ query: mergedQuery })
	},
	{ deep: true },
)

watch(
	() => route.query,
	(rawQuery) => {
		const parsed = parseArchiveQueryParams(rawQuery)
		const parsedTags = parseArchiveTagList(rawQuery.tag, MAX_ARCHIVE_SELECTED_TAGS)
		const parsedYear = normalizeArchiveYearParam(rawQuery.year)
		if (category.value !== parsed.category)
			category.value = parsed.category
		if (serializeArchiveTagList(selectedTags.value) !== serializeArchiveTagList(parsedTags))
			selectedTags.value = parsedTags
		if (selectedYear.value !== parsedYear)
			selectedYear.value = parsedYear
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

		<div class="archive-backup-row" role="group" aria-label="本地阅读数据备份与恢复">
			<span class="archive-filter-label">阅读数据</span>
			<div class="archive-backup-actions">
				<button
					type="button"
					class="archive-pill"
					data-backup-export
					@click="handleExportBackup"
				>
					<Icon name="tabler:download" aria-hidden="true" />
					<span>导出阅读数据</span>
				</button>
				<button
					type="button"
					class="archive-pill"
					:class="{ active: showImportPanel }"
					data-backup-toggle
					:aria-expanded="showImportPanel"
					aria-controls="archive-backup-panel"
					@click="toggleImportPanel"
				>
					<Icon name="tabler:upload" aria-hidden="true" />
					<span>导入恢复</span>
				</button>
				<button
					type="button"
					class="archive-pill"
					:class="{ active: showNotebookPanel }"
					data-notebook-toggle
					:aria-expanded="showNotebookPanel"
					aria-controls="archive-notebook-panel"
					@click="toggleNotebookPanel"
				>
					<Icon name="tabler:notebook" aria-hidden="true" />
					<span>学习笔记本</span>
					<span class="archive-pill-count">{{ readingNotes.length }}</span>
				</button>
				<button
					type="button"
					class="archive-pill"
					:class="{ active: showInsightsPanel }"
					data-insights-toggle
					:aria-expanded="showInsightsPanel"
					aria-controls="archive-insights-panel"
					@click="toggleInsightsPanel"
				>
					<Icon name="tabler:chart-bar" aria-hidden="true" />
					<span>归档洞察</span>
					<span class="archive-pill-count">{{ archiveInsights.completionPct }}%</span>
				</button>
				<button
					type="button"
					class="archive-pill"
					:class="{ active: showNextReadingPanel }"
					data-next-reading-toggle
					:aria-expanded="showNextReadingPanel"
					aria-controls="archive-next-reading-panel"
					@click="toggleNextReadingPanel"
				>
					<Icon name="tabler:sparkles" aria-hidden="true" />
					<span>下一步推荐</span>
					<span class="archive-pill-count">{{ nextReadingQueue.length }}</span>
				</button>
				<span
					class="archive-backup-status"
					role="status"
					aria-live="polite"
					data-backup-status
				>
					{{ backupStatus }}
				</span>
			</div>
		</div>

		<div class="archive-filter-group">
			<span class="archive-filter-label">阅读状态</span>
			<div class="archive-filter-pills" role="group" aria-label="按阅读状态筛选">
				<button
					v-for="item in ARCHIVE_READING_STATE_OPTIONS"
					:key="item.id"
					type="button"
					class="archive-pill"
					:class="{ active: readingState === item.id }"
					:data-archive-reading-state="item.id"
					:aria-pressed="readingState === item.id"
					@click="readingState = item.id"
				>
					<span>{{ item.label }}</span>
					<span v-if="item.id === 'noted'" class="archive-pill-count">{{ matchedNotedCount }}</span>
				</button>
			</div>
		</div>

		<div class="archive-filter-group">
			<span class="archive-filter-label">阅读时长</span>
			<div class="archive-filter-pills" role="group" aria-label="按阅读时长筛选">
				<button
					v-for="item in ARCHIVE_DURATION_OPTIONS"
					:key="item.id"
					type="button"
					class="archive-pill"
					:class="{ active: durationFilter === item.id }"
					:data-archive-duration="item.id"
					:aria-pressed="durationFilter === item.id"
					@click="durationFilter = item.id"
				>
					{{ item.label }}
				</button>
				<button
					type="button"
					class="archive-pill"
					data-reading-list-copy
					@click="handleCopyReadingList"
				>
					<Icon name="tabler:markdown" aria-hidden="true" />
					<span>复制 Markdown</span>
				</button>
				<button
					type="button"
					class="archive-pill"
					data-reading-list-download
					@click="handleDownloadReadingList"
				>
					<Icon name="tabler:file-download" aria-hidden="true" />
					<span>导出清单 (.md)</span>
				</button>
				<span
					class="archive-backup-status"
					role="status"
					aria-live="polite"
					data-reading-list-status
				>
					{{ digestStatus }}
				</span>
			</div>
		</div>

		<div
			v-if="showImportPanel"
			id="archive-backup-panel"
			class="archive-backup-panel"
			data-backup-panel
		>
			<label class="archive-backup-label" for="archive-backup-input">
				粘贴阅读数据备份 JSON（格式：{{ READER_BACKUP_FORMAT }}，上限 64 KiB）
			</label>
			<textarea
				id="archive-backup-input"
				v-model="importDraft"
				class="archive-backup-textarea"
				rows="5"
				spellcheck="false"
				placeholder="{ &quot;format&quot;: &quot;blog-reader-backup-1&quot;, ... }"
			/>
			<div v-if="importPreview?.ok" class="archive-backup-preview" data-backup-preview>
				将恢复：收藏 {{ importPreview.data.bookmarks.length }} 篇 · 阅读历史 {{ importPreview.data.history.length }} 条 · 笔记 {{ importPreview.data.notes.length }} 篇 · 字号「{{ previewFontLabel }}」· 行距「{{ previewLineHeightLabel }}」<span v-if="importPreview.data.monthlyGoal !== undefined"> · 月目标 {{ importPreview.data.monthlyGoal }} 篇</span>
				<span v-if="importPreview.droppedBookmarks > 0 || importPreview.droppedHistory > 0 || importPreview.droppedNotes > 0">
					（已自动过滤 {{ importPreview.droppedBookmarks + importPreview.droppedHistory + importPreview.droppedNotes }} 条无效或超限记录）
				</span>
			</div>
			<p v-else-if="importPreview && !importPreview.ok" class="archive-backup-error" role="alert" data-backup-error>
				{{ importPreview.error }}
			</p>
			<div class="archive-backup-panel-actions">
				<button
					type="button"
					class="archive-reset-btn"
					data-backup-apply
					:disabled="!importPreview?.ok"
					@click="handleApplyBackup"
				>
					确认恢复
				</button>
				<button
					type="button"
					class="archive-pill"
					data-backup-cancel
					@click="closeImportPanel"
				>
					取消
				</button>
			</div>
		</div>

		<div
			v-if="showNotebookPanel"
			id="archive-notebook-panel"
			class="archive-notebook-panel"
			data-notebook-panel
		>
			<div class="archive-notebook-toolbar">
				<label class="sr-only" for="archive-notebook-search">按文章标题或笔记内容检索学习笔记本</label>
				<div class="archive-search-box archive-notebook-search-box">
					<Icon name="tabler:search" class="archive-search-icon" aria-hidden="true" />
					<input
						id="archive-notebook-search"
						v-model="notebookQuery"
						type="search"
						class="archive-search-input"
						:maxlength="MAX_NOTE_QUERY_CHARS"
						autocomplete="off"
						spellcheck="false"
						placeholder="按文章标题或笔记正文检索…"
						data-notebook-search
					>
					<button
						v-if="notebookQuery"
						type="button"
						class="archive-search-clear"
						aria-label="清空笔记本检索关键词"
						@click="notebookQuery = ''"
					>
						清空
					</button>
				</div>
				<div class="archive-backup-panel-actions">
					<button
						type="button"
						class="archive-pill"
						data-notebook-copy
						@click="handleCopyNotebook"
					>
						<Icon name="tabler:markdown" aria-hidden="true" />
						<span>复制笔记本</span>
					</button>
					<button
						type="button"
						class="archive-pill"
						data-notebook-download
						@click="handleDownloadNotebook"
					>
						<Icon name="tabler:file-download" aria-hidden="true" />
						<span>导出笔记本 (.md)</span>
					</button>
				</div>
			</div>
			<p class="archive-backup-status" role="status" aria-live="polite" data-notebook-status>
				{{ notebookStatus }}
			</p>
			<p v-if="filteredNotebookItems.length === 0" class="archive-notebook-empty" data-notebook-empty>
				{{ readingNotes.length === 0 ? '还没有保存任何文章学习笔记，可在任意文章页点击「笔记」按钮记录。' : '没有匹配当前关键词的学习笔记。' }}
			</p>
			<div v-else class="archive-notebook-list">
				<article
					v-for="note in filteredNotebookItems"
					:key="note.path"
					class="archive-notebook-card"
					:data-notebook-item="note.path"
				>
					<div class="archive-notebook-card-head">
						<UtilLink :to="note.path" class="archive-notebook-link">
							{{ note.resolvedTitle }}
						</UtilLink>
						<button
							type="button"
							class="archive-history-clear"
							:data-notebook-delete="note.path"
							@click="handleDeleteNotebookEntry(note.path)"
						>
							删除笔记
						</button>
					</div>
					<p class="archive-notebook-body">
						{{ note.content }}
					</p>
				</article>
			</div>
		</div>

		<div v-if="yearFacets.length" class="archive-filter-group">
			<span class="archive-filter-label">年份</span>
			<div class="archive-filter-pills" role="group" aria-label="按年份筛选">
				<button
					type="button"
					class="archive-pill"
					:class="{ active: !selectedYear }"
					data-archive-year="all"
					:aria-pressed="!selectedYear"
					@click="toggleYear(undefined)"
				>
					全部年份
				</button>
				<button
					v-for="item in yearFacets"
					:key="item.year"
					type="button"
					class="archive-pill"
					:class="{ active: selectedYear === item.year }"
					:data-archive-year="item.year"
					:aria-pressed="selectedYear === item.year"
					@click="toggleYear(item.year)"
				>
					<span>{{ item.year }}</span>
					<span class="archive-pill-count">{{ item.count }}</span>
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
					:class="{ active: selectedTags.length === 0 }"
					data-archive-tag-all
					:aria-pressed="selectedTags.length === 0"
					@click="toggleTag(undefined)"
				>
					全部标签
				</button>
				<button
					v-for="item in facets.tags"
					:key="item.name"
					type="button"
					class="archive-pill"
					:class="{ active: isTagSelected(item.name) }"
					:data-archive-tag="item.name"
					:aria-pressed="isTagSelected(item.name)"
					@click="toggleTag(item.name)"
				>
					<span>#{{ item.name }}</span>
					<span class="archive-pill-count">{{ item.count }}</span>
				</button>
			</div>
		</div>
		<div v-if="selectedTags.length > 0 || tagLimitNotice" class="archive-active-tags-row">
			<div v-if="selectedTags.length > 0" class="archive-active-tags-list" role="group" aria-label="已选交集标签">
				<span class="archive-filter-label">交集已选 ({{ selectedTags.length }}/{{ MAX_ARCHIVE_SELECTED_TAGS }})</span>
				<button
					v-for="tagName in selectedTags"
					:key="tagName"
					type="button"
					class="archive-pill active"
					:data-active-tag-chip="tagName"
					:aria-label="`移除标签 ${tagName}`"
					@click="toggleTag(tagName)"
				>
					<span>#{{ tagName }}</span>
					<span aria-hidden="true">×</span>
				</button>
				<button
					type="button"
					class="archive-history-clear"
					data-clear-selected-tags
					@click="toggleTag(undefined)"
				>
					清空标签
				</button>
			</div>
			<p v-if="tagLimitNotice" class="archive-backup-status" role="status" aria-live="polite" data-tag-limit-notice>
				{{ tagLimitNotice }}
			</p>
		</div>
	</section>

	<section
		v-if="showNextReadingPanel"
		id="archive-next-reading-panel"
		class="archive-next-panel reading-surface-soft"
		data-next-reading-panel
		aria-label="下一步推荐阅读"
	>
		<div class="archive-insights-head">
			<div class="archive-insights-title-wrap">
				<Icon name="tabler:sparkles" aria-hidden="true" />
				<h2 class="archive-insights-title">
					下一步推荐阅读
				</h2>
				<span class="archive-insights-scope">本地智能排序 · 最多 5 篇</span>
			</div>
			<button
				type="button"
				class="archive-history-clear"
				data-next-reading-close
				@click="showNextReadingPanel = false"
			>
				收起
			</button>
		</div>
		<p v-if="nextReadingQueue.length === 0" class="archive-notebook-empty" data-next-reading-empty>
			暂无个性化推荐：阅读、收藏或记录任意文章笔记后，将在此自动编排下一步必读队列。
		</p>
		<div v-else class="archive-history-grid">
			<UtilLink
				v-for="item in nextReadingQueue"
				:key="item.path"
				:to="item.path"
				class="archive-history-link archive-next-link"
				:data-next-reading-item="item.path"
			>
				<span class="archive-next-main">
					<span class="archive-history-item-title">{{ item.title }}</span>
					<span class="archive-next-meta">约 {{ item.minutes }} 分钟</span>
				</span>
				<span
					class="archive-history-badge"
					:data-next-reading-reason="item.reasonCode"
				>
					{{ item.reasonLabel }}
				</span>
			</UtilLink>
		</div>
	</section>

	<section
		v-if="showInsightsPanel"
		id="archive-insights-panel"
		class="archive-insights-panel reading-surface-soft"
		data-insights-panel
		aria-label="归档与阅读洞察"
	>
		<div class="archive-insights-head">
			<div class="archive-insights-title-wrap">
				<Icon name="tabler:chart-bar" aria-hidden="true" />
				<h2 class="archive-insights-title">
					归档与阅读洞察
				</h2>
				<span class="archive-insights-scope">
					{{ hasActiveFilters ? `当前筛选 · ${archiveInsights.totalArticles} 篇` : `全站统计 · ${archiveInsights.totalArticles} 篇` }}
				</span>
			</div>
			<div class="archive-insights-actions">
				<button
					type="button"
					class="archive-history-clear archive-insights-export"
					data-knowledge-pack-copy
					@click="handleCopyKnowledgePack"
				>
					复制知识汇总
				</button>
				<button
					type="button"
					class="archive-history-clear archive-insights-export"
					data-knowledge-pack-download
					@click="handleDownloadKnowledgePack"
				>
					导出知识汇总 (.md)
				</button>
				<button
					type="button"
					class="archive-history-clear archive-insights-close"
					data-insights-close
					@click="showInsightsPanel = false"
				>
					收起
				</button>
			</div>
		</div>
		<p
			v-if="knowledgePackStatus"
			class="archive-backup-status"
			role="status"
			aria-live="polite"
			data-knowledge-pack-status
		>
			{{ knowledgePackStatus }}
		</p>

		<div class="archive-insights-kpis">
			<div class="archive-insights-kpi">
				<span class="archive-insights-kpi-label">文章与篇幅</span>
				<strong class="archive-insights-kpi-value">{{ archiveInsights.totalArticles }} 篇</strong>
				<span class="archive-insights-kpi-sub">共 {{ archiveInsights.totalMinutes }} 分钟 · 均长 {{ archiveInsights.avgMinutes }} 分钟</span>
			</div>
			<div class="archive-insights-kpi">
				<span class="archive-insights-kpi-label">阅读完成度</span>
				<strong class="archive-insights-kpi-value" data-insights-completion>{{ archiveInsights.completionPct }}%</strong>
				<span class="archive-insights-kpi-sub">已读完 {{ archiveInsights.finishedCount }} · 阅读中 {{ archiveInsights.readingCount }} · 未读 {{ archiveInsights.unreadCount }}</span>
			</div>
			<div class="archive-insights-kpi">
				<span class="archive-insights-kpi-label">阅读时长进度</span>
				<strong class="archive-insights-kpi-value">{{ archiveInsights.readMinutes }} 分钟</strong>
				<span class="archive-insights-kpi-sub">剩余约 {{ archiveInsights.remainingMinutes }} 分钟待读</span>
			</div>
			<div class="archive-insights-kpi">
				<span class="archive-insights-kpi-label">个人沉淀</span>
				<strong class="archive-insights-kpi-value">{{ archiveInsights.bookmarkedCount }} 藏 · {{ archiveInsights.notedCount }} 记</strong>
				<span class="archive-insights-kpi-sub">已收藏 {{ archiveInsights.bookmarkedCount }} 篇 · 有笔记 {{ archiveInsights.notedCount }} 篇</span>
			</div>
		</div>

		<div
			class="archive-insights-progress"
			role="progressbar"
			aria-label="个人归档阅读完成比例"
			:aria-valuenow="archiveInsights.completionPct"
			aria-valuemin="0"
			aria-valuemax="100"
		>
			<div
				class="archive-insights-progress-fill"
				:style="{ width: `${archiveInsights.completionPct}%` }"
			/>
		</div>

		<div class="archive-goal-card" data-insights-goal>
			<div class="archive-streak-head">
				<h3 class="archive-insights-subhead">
					{{ monthlyGoalProgress.monthKey }} 月度完读目标
				</h3>
				<div class="archive-streak-metrics">
					<span class="archive-streak-chip" data-goal-progress-text>
						已完读 {{ monthlyGoalProgress.finishedCount }} / {{ monthlyGoalProgress.targetCount }} 篇（{{ monthlyGoalProgress.completionPct }}%）
					</span>
					<span class="archive-streak-chip" data-goal-remaining-text>
						剩余 {{ monthlyGoalProgress.remainingCount }} 篇
					</span>
					<span
						class="archive-streak-chip archive-goal-pace"
						:data-goal-pace-status="monthlyGoalProgress.paceStatus"
					>
						{{ monthlyGoalProgress.paceLabel }}
					</span>
					<span class="archive-goal-controls" role="group" aria-label="调整月度阅读目标">
						<button
							type="button"
							class="archive-goal-step-btn"
							data-goal-dec
							aria-label="减少月度阅读目标"
							:disabled="monthlyGoal <= MIN_MONTHLY_READING_GOAL"
							@click="adjustMonthlyGoal(-1)"
						>
							−
						</button>
						<span class="archive-goal-target-val" data-goal-target>{{ monthlyGoal }} 篇/月</span>
						<button
							type="button"
							class="archive-goal-step-btn"
							data-goal-inc
							aria-label="增加月度阅读目标"
							:disabled="monthlyGoal >= MAX_MONTHLY_READING_GOAL"
							@click="adjustMonthlyGoal(1)"
						>
							+
						</button>
					</span>
				</div>
			</div>
			<div
				class="archive-insights-progress"
				role="progressbar"
				aria-label="当月阅读目标完成进度"
				:aria-valuenow="monthlyGoalProgress.completionPct"
				aria-valuemin="0"
				aria-valuemax="100"
			>
				<div
					class="archive-insights-progress-fill"
					:style="{ width: `${monthlyGoalProgress.completionPct}%` }"
				/>
			</div>
		</div>

		<div class="archive-streak-card" data-insights-heatmap>
			<div class="archive-streak-head">
				<h3 class="archive-insights-subhead">
					近 {{ readingStreak.days }} 天阅读活跃热力图
				</h3>
				<div class="archive-streak-metrics">
					<span class="archive-streak-chip" data-streak-current>当前连击 {{ readingStreak.currentStreakDays }} 天</span>
					<span class="archive-streak-chip" data-streak-longest>最长连击 {{ readingStreak.longestStreakDays }} 天</span>
					<span class="archive-streak-chip" data-streak-7d>近 7 日活跃 {{ readingStreak.activeDaysLast7 }} 天</span>
					<span class="archive-streak-chip" data-streak-finished>28 天完读 {{ readingStreak.finishedLast28 }} 篇</span>
				</div>
			</div>
			<div
				class="archive-heatmap-grid"
				role="list"
				aria-label="近 28 天每日阅读活跃热力图"
			>
				<span
					v-for="cell in readingStreak.cells"
					:key="cell.dateKey"
					role="listitem"
					class="archive-heatmap-cell"
					:class="[`level-${cell.level}`, { 'is-today': cell.isToday }]"
					:data-heatmap-cell="cell.dateKey"
					:data-heatmap-level="cell.level"
					:title="formatReadingHeatmapCellLabel(cell)"
					:aria-label="formatReadingHeatmapCellLabel(cell)"
				/>
			</div>
			<div class="archive-heatmap-foot">
				<span class="archive-heatmap-range">
					{{ readingStreak.cells[0]?.shortLabel }} — {{ readingStreak.cells[readingStreak.cells.length - 1]?.shortLabel }} · 28 天活跃 {{ readingStreak.activeDaysLast28 }} 天（{{ readingStreak.activeRatePct }}%）
				</span>
				<span class="archive-heatmap-legend" aria-hidden="true">
					<span>少</span>
					<span class="archive-heatmap-swatch level-0" />
					<span class="archive-heatmap-swatch level-1" />
					<span class="archive-heatmap-swatch level-2" />
					<span class="archive-heatmap-swatch level-3" />
					<span class="archive-heatmap-swatch level-4" />
					<span>多</span>
				</span>
			</div>
		</div>

		<div v-if="archiveInsights.totalArticles > 0" class="archive-insights-columns">
			<div class="archive-insights-col">
				<h3 class="archive-insights-subhead">
					年度发布节奏
				</h3>
				<div class="archive-insights-bars">
					<div
						v-for="item in archiveInsights.years"
						:key="item.year"
						class="archive-insights-bar-row"
						:data-insights-year="item.year"
					>
						<span class="archive-insights-bar-label">{{ item.year }}</span>
						<span class="archive-insights-bar-track" aria-hidden="true">
							<span class="archive-insights-bar-fill" :style="{ width: `${item.barPct}%` }" />
						</span>
						<span class="archive-insights-bar-meta">{{ item.count }} 篇 · {{ item.minutes }} 分钟</span>
					</div>
				</div>
			</div>

			<div v-if="archiveInsights.topTags.length" class="archive-insights-col">
				<h3 class="archive-insights-subhead">
					Top-5 热门标签（点击筛选）
				</h3>
				<div class="archive-insights-tag-list">
					<button
						v-for="item in archiveInsights.topTags"
						:key="item.tag"
						type="button"
						class="archive-insights-tag-btn"
						:class="{ active: isTagSelected(item.tag) }"
						:data-insights-tag="item.tag"
						:aria-pressed="isTagSelected(item.tag)"
						@click="toggleTag(item.tag)"
					>
						<span class="archive-insights-tag-name">#{{ item.tag }}</span>
						<span class="archive-insights-bar-track" aria-hidden="true">
							<span class="archive-insights-bar-fill" :style="{ width: `${item.barPct}%` }" />
						</span>
						<span class="archive-insights-bar-meta">{{ item.count }} 篇 ({{ item.sharePct }}%)</span>
					</button>
				</div>
			</div>
		</div>

		<div v-if="categoryMastery.rows.length > 0" class="archive-mastery-card" data-insights-category-matrix>
			<div class="archive-streak-head">
				<h3 class="archive-insights-subhead">
					分类掌握度与剩余时长（点击分类筛选）
				</h3>
				<div class="archive-streak-metrics">
					<span class="archive-streak-chip" data-mastery-summary>
						{{ categoryMastery.totalCategories }} 分类 · 完读率 {{ categoryMastery.overallMasteryPct }}% · 剩余约 {{ categoryMastery.remainingMinutes }} 分钟
					</span>
				</div>
			</div>
			<div class="archive-mastery-list" role="list" aria-label="各分类阅读掌握度矩阵">
				<template v-for="row in categoryMastery.rows" :key="row.category">
					<button
						v-if="row.filterable"
						type="button"
						role="listitem"
						class="archive-mastery-row is-filterable"
						:class="{ active: category === row.category }"
						:data-mastery-category="row.category"
						:data-mastery-total="row.totalArticles"
						:data-mastery-pct="row.masteryPct"
						:aria-pressed="category === row.category"
						@click="toggleCategory(row.category)"
					>
						<span class="archive-mastery-name">{{ row.category }}</span>
						<span class="archive-insights-bar-track archive-mastery-track" aria-hidden="true">
							<span class="archive-insights-bar-fill" :style="{ width: `${row.masteryPct}%` }" />
						</span>
						<span class="archive-mastery-metrics">
							<span>{{ row.finishedArticles }}/{{ row.totalArticles }} 完读 ({{ row.masteryPct }}%)</span>
							<span v-if="row.inProgressArticles > 0">· 在读 {{ row.inProgressArticles }}</span>
							<span>· 剩 {{ row.remainingMinutes }}/{{ row.totalMinutes }} 分</span>
							<span v-if="row.bookmarkedArticles > 0 || row.notedArticles > 0">· {{ row.bookmarkedArticles }}藏/{{ row.notedArticles }}记</span>
						</span>
					</button>
					<div
						v-else
						role="listitem"
						class="archive-mastery-row"
						:data-mastery-category="row.category"
						:data-mastery-total="row.totalArticles"
						:data-mastery-pct="row.masteryPct"
					>
						<span class="archive-mastery-name">{{ row.category }}</span>
						<span class="archive-insights-bar-track archive-mastery-track" aria-hidden="true">
							<span class="archive-insights-bar-fill" :style="{ width: `${row.masteryPct}%` }" />
						</span>
						<span class="archive-mastery-metrics">
							<span>{{ row.finishedArticles }}/{{ row.totalArticles }} 完读 ({{ row.masteryPct }}%)</span>
							<span v-if="row.inProgressArticles > 0">· 在读 {{ row.inProgressArticles }}</span>
							<span>· 剩 {{ row.remainingMinutes }}/{{ row.totalMinutes }} 分</span>
							<span v-if="row.bookmarkedArticles > 0 || row.notedArticles > 0">· {{ row.bookmarkedArticles }}藏/{{ row.notedArticles }}记</span>
						</span>
					</div>
				</template>
			</div>
		</div>

		<div
			v-if="tagClusterDisplay.pairs.length > 0"
			class="archive-clusters-card"
			data-insights-tag-clusters
			:data-cluster-mode="tagClusterDisplay.mode"
		>
			<div class="archive-streak-head">
				<h3 class="archive-insights-subhead">
					{{ tagClusterDisplay.mode === 'bridge' ? '标签共现主题桥接（点击应用双标签交集筛选）' : '主题标签组合桥接（点击应用双标签交集筛选）' }}
				</h3>
				<div class="archive-streak-metrics">
					<span class="archive-streak-chip">
						{{ tagClusterDisplay.mode === 'bridge' ? `跨篇桥接 ${tagClusterDisplay.pairs.length} 组` : `推荐组合 ${tagClusterDisplay.pairs.length} 组` }}
					</span>
				</div>
			</div>
			<div class="archive-clusters-grid" role="list" aria-label="标签共现主题桥接列表">
				<button
					v-for="pair in tagClusterDisplay.pairs"
					:key="pair.pairKey"
					type="button"
					role="listitem"
					class="archive-cluster-btn"
					:class="{ active: isTagPairSelected(selectedTags, pair.tagA, pair.tagB) }"
					:data-tag-cluster-pair="`${pair.tagA},${pair.tagB}`"
					:aria-pressed="isTagPairSelected(selectedTags, pair.tagA, pair.tagB)"
					@click="applyTagPairFilter(pair.tagA, pair.tagB)"
				>
					<span class="archive-cluster-labels">#{{ pair.tagA }} + #{{ pair.tagB }}</span>
					<span class="archive-cluster-meta">
						{{ pair.pairCount }} 篇 · J={{ pair.jaccardPct }}% · 已读 {{ pair.finishedCount }} / 未读 {{ pair.unreadCount }}
					</span>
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

	&:disabled {
		opacity: 0.45;
		cursor: not-allowed;
	}
}

.archive-backup-row {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 0.45rem 0.65rem;
	min-width: 0;
}

.archive-backup-actions {
	display: flex;
	flex: 1 1 auto;
	flex-wrap: wrap;
	align-items: center;
	gap: 0.45rem;
	min-width: 0;
}

.archive-backup-status {
	font-size: 0.78rem;
	color: var(--c-primary);
	overflow-wrap: anywhere;
}

.archive-backup-panel {
	display: flex;
	flex-direction: column;
	gap: 0.5rem;
	min-width: 0;
	padding: 0.75rem;
	border: 1px dashed var(--c-border);
	border-radius: 0.65rem;
	background-color: var(--c-bg-1);
}

.archive-backup-label {
	font-size: 0.78rem;
	font-weight: 600;
	color: var(--c-text-2);
}

.archive-backup-textarea {
	width: 100%;
	min-width: 0;
	padding: 0.5rem 0.65rem;
	border: 1px solid var(--c-border);
	border-radius: 0.5rem;
	background-color: var(--c-bg-soft);
	font-family: var(--font-monospace);
	font-size: 0.78rem;
	line-height: 1.45;
	color: var(--c-text-1);
	resize: vertical;

	&:focus {
		border-color: var(--c-primary);
		outline: none;
	}
}

.archive-backup-preview {
	font-size: 0.78rem;
	font-weight: 600;
	color: var(--c-primary);
	overflow-wrap: anywhere;
}

.archive-backup-error {
	margin: 0;
	font-size: 0.78rem;
	color: var(--c-danger, #C0392B);
	overflow-wrap: anywhere;
}

.archive-backup-panel-actions {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 0.45rem;
}

.archive-notebook-panel {
	display: flex;
	flex-direction: column;
	gap: 0.55rem;
	min-width: 0;
	padding: 0.75rem;
	border: 1px dashed var(--c-border);
	border-radius: 0.65rem;
	background-color: var(--c-bg-1);
}

.archive-notebook-toolbar {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: 0.5rem;
	min-width: 0;
}

.archive-notebook-search-box {
	flex: 1 1 13rem;
}

.archive-notebook-empty {
	margin: 0;
	font-size: 0.8rem;
	color: var(--c-text-3);
}

.archive-notebook-list {
	display: flex;
	flex-direction: column;
	gap: 0.5rem;
	min-width: 0;
}

.archive-notebook-card {
	display: flex;
	flex-direction: column;
	gap: 0.35rem;
	min-width: 0;
	padding: 0.6rem 0.75rem;
	border: 1px solid var(--c-border);
	border-radius: 0.55rem;
	background-color: var(--c-bg-soft);
}

.archive-notebook-card-head {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: 0.4rem;
	min-width: 0;
}

.archive-notebook-link {
	min-width: 0;
	font-size: 0.84rem;
	font-weight: 600;
	color: var(--c-text-1);
	overflow-wrap: anywhere;
	transition: color 0.2s;

	&:hover {
		color: var(--c-primary);
	}
}

.archive-notebook-body {
	margin: 0;
	font-size: 0.8rem;
	line-height: 1.55;
	white-space: pre-wrap;
	overflow-wrap: anywhere;
	color: var(--c-text-2);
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

.archive-insights-panel {
	display: flex;
	flex-direction: column;
	gap: 0.75rem;
	min-width: 0;
	margin: 0.65rem 0 0.85rem;
	padding: 0.9rem 1rem;
	border: 1px solid var(--c-border);
	border-radius: 0.85rem;
}

.archive-next-panel {
	display: flex;
	flex-direction: column;
	gap: 0.65rem;
	min-width: 0;
	margin: 0.65rem 0 0.85rem;
	padding: 0.85rem 1rem;
	border: 1px solid var(--c-border);
	border-radius: 0.85rem;

	@media print {
		display: none;
	}
}

.archive-next-main {
	display: flex;
	flex-direction: column;
	gap: 0.12rem;
	min-width: 0;
}

.archive-next-meta {
	font-size: 0.7rem;
	font-variant-numeric: tabular-nums;
	color: var(--c-text-3);
}

.archive-insights-head {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: 0.5rem;
}

.archive-insights-title-wrap {
	display: inline-flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 0.45rem;
	color: var(--c-text-1);
}

.archive-insights-title {
	margin: 0;
	font-size: 0.92rem;
	font-weight: 650;
}

.archive-insights-scope {
	padding: 0.1rem 0.48rem;
	border-radius: 999px;
	background-color: var(--c-primary-soft);
	font-size: 0.72rem;
	font-variant-numeric: tabular-nums;
	color: var(--c-primary);
}

.archive-insights-kpis {
	display: grid;
	grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
	gap: 0.55rem;
	min-width: 0;
}

.archive-insights-kpi {
	display: flex;
	flex-direction: column;
	gap: 0.18rem;
	min-width: 0;
	padding: 0.6rem 0.72rem;
	border: 1px solid var(--c-border);
	border-radius: 0.65rem;
	background-color: var(--c-bg-1);
}

.archive-insights-kpi-label {
	font-size: 0.72rem;
	color: var(--c-text-3);
}

.archive-insights-kpi-value {
	font-size: 1.05rem;
	font-variant-numeric: tabular-nums;
	font-weight: 700;
	color: var(--c-text-1);
}

.archive-insights-kpi-sub {
	font-size: 0.72rem;
	font-variant-numeric: tabular-nums;
	color: var(--c-text-2);
}

.archive-insights-progress {
	overflow: hidden;
	width: 100%;
	height: 6px;
	border-radius: 999px;
	background-color: var(--c-bg-soft);
}

.archive-insights-progress-fill {
	height: 100%;
	border-radius: 999px;
	background: linear-gradient(90deg, var(--c-primary), var(--c-accent));
	transition: width 0.2s ease;
}

.archive-streak-card,
.archive-goal-card {
	display: flex;
	flex-direction: column;
	gap: 0.5rem;
	min-width: 0;
	padding: 0.65rem 0.75rem;
	border: 1px solid var(--c-border);
	border-radius: 0.65rem;
	background-color: var(--c-bg-1);
}

.archive-active-tags-row {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 0.45rem 0.65rem;
	min-width: 0;
}

.archive-active-tags-list {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 0.4rem;
	min-width: 0;
}

.archive-goal-pace {
	font-weight: 600;
	color: var(--c-primary);
}

.archive-goal-controls {
	display: inline-flex;
	align-items: center;
	gap: 0.3rem;
}

.archive-goal-step-btn {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	width: 1.45rem;
	height: 1.45rem;
	border: 1px solid var(--c-border);
	border-radius: 999px;
	background-color: var(--c-bg-soft);
	font-size: 0.82rem;
	font-weight: 700;
	line-height: 1;
	color: var(--c-text-1);
	cursor: pointer;
	transition: border-color 0.2s, color 0.2s;

	&:hover:not(:disabled) {
		border-color: var(--c-primary);
		color: var(--c-primary);
	}

	&:disabled {
		opacity: 0.4;
		cursor: not-allowed;
	}
}

.archive-goal-target-val {
	font-size: 0.74rem;
	font-variant-numeric: tabular-nums;
	font-weight: 600;
	color: var(--c-text-1);
}

.archive-streak-head {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: 0.4rem 0.65rem;
	min-width: 0;
}

.archive-streak-metrics {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 0.35rem;
	min-width: 0;
}

.archive-streak-chip {
	padding: 0.1rem 0.45rem;
	border-radius: 999px;
	background-color: var(--c-bg-soft);
	font-size: 0.72rem;
	font-variant-numeric: tabular-nums;
	color: var(--c-text-2);
}

.archive-heatmap-grid {
	display: grid;
	grid-template-columns: repeat(14, minmax(0, 1fr));
	gap: 0.3rem;
	min-width: 0;

	@media (max-width: $breakpoint-mobile) {
		grid-template-columns: repeat(7, minmax(0, 1fr));
	}
}

.archive-heatmap-cell {
	display: block;
	aspect-ratio: 1;
	min-height: 0.85rem;
	border: 1px solid var(--c-border);
	border-radius: 0.28rem;
	background-color: var(--c-bg-soft);

	&.level-1 {
		border-color: transparent;
		background-color: var(--c-primary-soft);
		background-color: color-mix(in srgb, var(--c-primary) 26%, var(--c-bg-soft));
	}

	&.level-2 {
		border-color: transparent;
		background-color: var(--c-primary-soft);
		background-color: color-mix(in srgb, var(--c-primary) 50%, var(--c-bg-soft));
	}

	&.level-3 {
		border-color: transparent;
		background-color: var(--c-primary);
		background-color: color-mix(in srgb, var(--c-primary) 76%, var(--c-bg-soft));
	}

	&.level-4 {
		border-color: transparent;
		background-color: var(--c-primary);
	}

	&.is-today {
		box-shadow: 0 0 0 1.5px var(--c-primary);
	}
}

.archive-heatmap-foot {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: 0.35rem 0.65rem;
	font-size: 0.72rem;
	font-variant-numeric: tabular-nums;
	color: var(--c-text-3);
}

.archive-heatmap-range {
	min-width: 0;
}

.archive-heatmap-legend {
	display: inline-flex;
	align-items: center;
	gap: 0.22rem;
}

.archive-heatmap-swatch {
	display: inline-block;
	width: 0.65rem;
	height: 0.65rem;
	border: 1px solid var(--c-border);
	border-radius: 0.18rem;
	background-color: var(--c-bg-soft);

	&.level-1 {
		border-color: transparent;
		background-color: var(--c-primary-soft);
		background-color: color-mix(in srgb, var(--c-primary) 26%, var(--c-bg-soft));
	}

	&.level-2 {
		border-color: transparent;
		background-color: var(--c-primary-soft);
		background-color: color-mix(in srgb, var(--c-primary) 50%, var(--c-bg-soft));
	}

	&.level-3 {
		border-color: transparent;
		background-color: var(--c-primary);
		background-color: color-mix(in srgb, var(--c-primary) 76%, var(--c-bg-soft));
	}

	&.level-4 {
		border-color: transparent;
		background-color: var(--c-primary);
	}
}

.archive-insights-columns {
	display: grid;
	grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
	gap: 0.85rem;
	min-width: 0;
}

.archive-insights-col {
	display: flex;
	flex-direction: column;
	gap: 0.45rem;
	min-width: 0;
}

.archive-insights-subhead {
	margin: 0;
	font-size: 0.78rem;
	font-weight: 600;
	color: var(--c-text-2);
}

.archive-insights-bars,
.archive-insights-tag-list {
	display: flex;
	flex-direction: column;
	gap: 0.35rem;
	min-width: 0;
}

.archive-insights-bar-row {
	display: grid;
	grid-template-columns: 3.4rem minmax(0, 1fr) auto;
	align-items: center;
	gap: 0.5rem;
	min-width: 0;
	padding: 0.25rem 0.45rem;
	border-radius: 0.5rem;
	background-color: var(--c-bg-1);
	font-size: 0.76rem;
	font-variant-numeric: tabular-nums;
}

.archive-insights-tag-btn {
	display: grid;
	grid-template-columns: minmax(4.5rem, 7rem) minmax(0, 1fr) auto;
	align-items: center;
	gap: 0.5rem;
	width: 100%;
	min-width: 0;
	padding: 0.3rem 0.5rem;
	border: 1px solid var(--c-border);
	border-radius: 0.55rem;
	background-color: var(--c-bg-1);
	font-size: 0.76rem;
	font-variant-numeric: tabular-nums;
	color: var(--c-text-1);
	text-align: start;
	cursor: pointer;
	transition: border-color 0.2s, background-color 0.2s, color 0.2s;

	&:hover,
	&.active {
		border-color: var(--c-primary);
		background-color: var(--c-primary-soft);
		color: var(--c-primary);
	}
}

.archive-insights-bar-label,
.archive-insights-tag-name {
	min-width: 0;
	overflow: hidden;
	font-weight: 600;
	white-space: nowrap;
	text-overflow: ellipsis;
}

.archive-insights-bar-track {
	overflow: hidden;
	height: 6px;
	border-radius: 999px;
	background-color: var(--c-bg-soft);
}

.archive-insights-bar-fill {
	display: block;
	height: 100%;
	border-radius: 999px;
	background-color: var(--c-primary);
}

.archive-insights-bar-meta {
	flex-shrink: 0;
	font-size: 0.72rem;
	color: var(--c-text-2);
}

.archive-mastery-card {
	display: flex;
	flex-direction: column;
	gap: 0.5rem;
	min-width: 0;
	padding: 0.65rem 0.75rem;
	border: 1px solid var(--c-border);
	border-radius: 0.7rem;
	background-color: var(--c-bg-1);
}

.archive-mastery-list {
	display: flex;
	flex-direction: column;
	gap: 0.35rem;
	min-width: 0;
}

.archive-mastery-row {
	display: grid;
	grid-template-columns: minmax(4.5rem, 7.5rem) minmax(3.5rem, 1fr) auto;
	align-items: center;
	gap: 0.45rem 0.6rem;
	width: 100%;
	min-width: 0;
	padding: 0.38rem 0.55rem;
	border: 1px solid var(--c-border);
	border-radius: 0.55rem;
	background-color: var(--c-bg-soft);
	font-size: 0.76rem;
	font-variant-numeric: tabular-nums;
	color: var(--c-text-1);
	text-align: start;

	&.is-filterable {
		cursor: pointer;
		transition: border-color 0.2s, background-color 0.2s, color 0.2s;

		&:hover,
		&.active {
			border-color: var(--c-primary);
			background-color: var(--c-primary-soft);
			color: var(--c-primary);
		}
	}

	@media (max-width: $breakpoint-mobile) {
		grid-template-columns: minmax(0, 1fr);
		gap: 0.25rem;
	}
}

.archive-mastery-name {
	min-width: 0;
	overflow: hidden;
	font-weight: 600;
	white-space: nowrap;
	text-overflow: ellipsis;
}

.archive-mastery-track {
	min-width: 3rem;
}

.archive-mastery-metrics {
	display: flex;
	flex-wrap: wrap;
	gap: 0.25rem;
	font-size: 0.72rem;
	color: var(--c-text-2);
}

.archive-clusters-card {
	display: flex;
	flex-direction: column;
	gap: 0.45rem;
	min-width: 0;
	padding: 0.65rem 0.75rem;
	border: 1px solid var(--c-border);
	border-radius: 0.7rem;
	background-color: var(--c-bg-1);
}

.archive-clusters-grid {
	display: grid;
	grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
	gap: 0.4rem;
	min-width: 0;
}

.archive-cluster-btn {
	display: flex;
	flex-direction: column;
	gap: 0.18rem;
	min-width: 0;
	padding: 0.42rem 0.6rem;
	border: 1px solid var(--c-border);
	border-radius: 0.55rem;
	background-color: var(--c-bg-soft);
	font-size: 0.76rem;
	font-variant-numeric: tabular-nums;
	color: var(--c-text-1);
	text-align: start;
	cursor: pointer;
	transition: border-color 0.2s, background-color 0.2s, color 0.2s;

	&:hover,
	&.active {
		border-color: var(--c-primary);
		background-color: var(--c-primary-soft);
		color: var(--c-primary);
	}
}

.archive-cluster-labels {
	min-width: 0;
	overflow: hidden;
	font-weight: 600;
	white-space: nowrap;
	text-overflow: ellipsis;
}

.archive-cluster-meta {
	font-size: 0.71rem;
	color: var(--c-text-2);
}

@media (prefers-reduced-motion: reduce) {
	.archive-insights-progress-fill {
		transition: none;
	}
}

@media print {
	.archive-insights-panel {
		break-inside: avoid;
		border-color: #CCC;
		background: #FFF;
		box-shadow: none;
	}

	.archive-streak-card,
	.archive-goal-card,
	.archive-mastery-card,
	.archive-clusters-card {
		break-inside: avoid;
		border-color: #CCC;
		background: #FFF;
	}

	.archive-heatmap-cell,
	.archive-heatmap-swatch,
	.archive-insights-bar-fill {
		print-color-adjust: exact;
		-webkit-print-color-adjust: exact;
	}

	.archive-goal-controls,
	.archive-insights-actions,
	.archive-insights-close {
		display: none;
	}
}

.archive-insights-actions {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 0.35rem;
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
