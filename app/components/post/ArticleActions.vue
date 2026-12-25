<script setup lang="ts">
import type { BookmarkEntry } from '~~/shared/utils/bookmarks'
import type { CitationFormat } from '~~/shared/utils/citation'
import type { ReaderFontSize, ReaderLineHeight } from '~~/shared/utils/reader-prefs'
import type { ReadingHistoryEntry } from '~~/shared/utils/reading-history'
import type { ReadingNoteEntry } from '~~/shared/utils/reading-notes'
import type { ArticleOutlineHeading } from '~/utils/articleOutline'
import type { ArticleChecklistEntry } from '~/utils/studyChecklist'
import {
	getSafeLocalStorage,
	isBookmarked,
	toggleBookmark,
	tryReadBookmarks,
	writeBookmarks,
} from '~~/shared/utils/bookmarks'
import {
	buildArticleCitations,
	CITATION_FORMAT_OPTIONS,
} from '~~/shared/utils/citation'
import {
	buildCanonicalArticleUrl,
	buildMarkdownCitation,
	getReaderFontSizeCssValue,
	getReaderLineHeightCssValue,
	READER_FONT_SIZE_OPTIONS,
	READER_LINE_HEIGHT_OPTIONS,
	tryReadReaderFocusMode,
	tryReadReaderFontSize,
	tryReadReaderLineHeight,
	writeReaderFocusMode,
	writeReaderFontSize,
	writeReaderLineHeight,
} from '~~/shared/utils/reader-prefs'
import {
	recordReadingHistory,
	tryReadReadingHistory,
	writeReadingHistory,
} from '~~/shared/utils/reading-history'
import {
	countNoteChars,
	deleteReadingNote,
	getReadingNoteByPath,
	MAX_NOTE_CHARS,
	tryReadReadingNotes,
	upsertReadingNote,
	writeReadingNotes,
} from '~~/shared/utils/reading-notes'
import {
	buildArticleOutlineMarkdown,
	flattenArticleHeadings,
	MIN_OUTLINE_HEADINGS,
} from '~/utils/articleOutline'
import { buildArticleShareBrief } from '~/utils/articleSummaryCard'
import { formatArticleNoteMarkdown } from '~/utils/readingNotes'
import {
	addChecklistItem,
	clearChecklistForPath,
	countChecklistProgress,
	getChecklistForPath,
	MAX_CHECKLIST_ITEM_CHARS,
	MAX_CHECKLIST_ITEMS_PER_ARTICLE,
	removeChecklistItem,
	toggleChecklistItem,
	tryReadStudyChecklists,
	writeStudyChecklists,
} from '~/utils/studyChecklist'

const props = defineProps<{
	title?: string
	description?: string
	path?: string
	date?: string
	author?: string
	readingMinutes?: number
	tags?: readonly string[]
	categories?: readonly string[]
	tocLinks?: readonly ArticleOutlineHeading[]
}>()

const appConfig = useAppConfig()
const fontSize = useState<ReaderFontSize>('reader-font-size', () => 'normal')
const fontSizeSessionFallback = useState<boolean>('reader-font-size-session-fallback', () => false)
const lineHeight = useState<ReaderLineHeight>('reader-line-height', () => 'normal')
const lineHeightSessionFallback = useState<boolean>('reader-line-height-session-fallback', () => false)
const focusMode = useState<boolean>('reader-focus-mode', () => false)
const focusModeSessionFallback = useState<boolean>('reader-focus-mode-session-fallback', () => false)
const bookmarks = useState<BookmarkEntry[]>('reader-bookmarks', () => [])
const bookmarksSessionFallback = useState<boolean>('reader-bookmarks-session-fallback', () => false)
const historyEntries = useState<ReadingHistoryEntry[]>('reader-history', () => [])
const historySessionFallback = useState<boolean>('reader-history-session-fallback', () => false)
const readingNotes = useState<ReadingNoteEntry[]>('reader-notes', () => [])
const notesSessionFallback = useState<boolean>('reader-notes-session-fallback', () => false)
const studyChecklists = useState<ArticleChecklistEntry[]>('reader-checklists', () => [])
const checklistsSessionFallback = useState<boolean>('reader-checklists-session-fallback', () => false)
const bookmarked = computed(() => isBookmarked(bookmarks.value, props.path))
const savedNote = computed(() => getReadingNoteByPath(readingNotes.value, props.path))
const hasSavedNote = computed(() => Boolean(savedNote.value?.content))
const showNotes = ref(false)
const noteDraft = ref('')
const noteCharCount = computed(() => countNoteChars(noteDraft.value))
const showChecklist = ref(false)
const checklistDraft = ref('')
const articleChecklistItems = computed(() => getChecklistForPath(studyChecklists.value, props.path))
const checklistProgress = computed(() => countChecklistProgress(articleChecklistItems.value))
const showCitation = ref(false)
const showShortcutsHelp = ref(false)
const shortcutsTriggerRef = useTemplateRef<HTMLButtonElement>('shortcuts-trigger')
const shortcutsCloseRef = useTemplateRef<HTMLButtonElement>('shortcuts-close')
const citationFormat = ref<CitationFormat>('markdown')
const citationBundle = computed(() => buildArticleCitations({
	title: props.title,
	author: props.author || appConfig.author.name,
	date: props.date,
	path: props.path || '/',
	siteOrigin: appConfig.url,
	siteName: appConfig.title,
}))
const activeCitationText = computed(() => citationBundle.value[citationFormat.value])
const outlineHeadings = computed(() => flattenArticleHeadings(props.tocLinks))
const hasOutline = computed(() => outlineHeadings.value.length >= MIN_OUTLINE_HEADINGS)
const statusMessage = ref('')
let statusTimer: ReturnType<typeof setTimeout> | undefined
let historyTimer: ReturnType<typeof setTimeout> | undefined
let historyRafId: number | undefined
let latestProgressPct = 0

function applyFontSizeCss(size: ReaderFontSize) {
	if (typeof document === 'undefined')
		return
	document.documentElement.style.setProperty('--article-font-size', getReaderFontSizeCssValue(size))
}

function applyLineHeightCss(lh: ReaderLineHeight) {
	if (typeof document === 'undefined')
		return
	document.documentElement.style.setProperty('--article-line-height', getReaderLineHeightCssValue(lh))
}

function applyFocusModeAttr(enabled: boolean) {
	if (typeof document === 'undefined')
		return
	if (enabled)
		document.documentElement.setAttribute('data-reader-focus', 'true')
	else
		document.documentElement.removeAttribute('data-reader-focus')
}

function showStatus(msg: string) {
	statusMessage.value = msg
	if (statusTimer !== undefined)
		clearTimeout(statusTimer)
	statusTimer = setTimeout(() => {
		statusMessage.value = ''
		statusTimer = undefined
	}, 2400)
}

function selectFontSize(size: ReaderFontSize) {
	fontSize.value = size
	applyFontSizeCss(size)
	const persisted = writeReaderFontSize(size, getSafeLocalStorage())
	fontSizeSessionFallback.value = !persisted
	const label = READER_FONT_SIZE_OPTIONS.find(opt => opt.id === size)?.label ?? '标准'
	showStatus(`正文字号已切换为${label}`)
}

function selectLineHeight(lh: ReaderLineHeight) {
	lineHeight.value = lh
	applyLineHeightCss(lh)
	const persisted = writeReaderLineHeight(lh, getSafeLocalStorage())
	lineHeightSessionFallback.value = !persisted
	const label = READER_LINE_HEIGHT_OPTIONS.find(opt => opt.id === lh)?.label ?? '标准'
	showStatus(`正文行距已切换为${label}`)
}

function handleToggleFocusMode() {
	const next = !focusMode.value
	focusMode.value = next
	applyFocusModeAttr(next)
	const persisted = writeReaderFocusMode(next, getSafeLocalStorage())
	focusModeSessionFallback.value = !persisted
	showStatus(next ? '已开启专注阅读模式' : '已退出专注阅读模式')
}

async function copyText(text: string): Promise<boolean> {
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

async function handleCopyUrl() {
	const url = buildCanonicalArticleUrl(props.path || '/', appConfig.url)
	const ok = await copyText(url)
	showStatus(ok ? '已复制文章链接' : '复制失败，请手动复制地址栏链接')
}

async function handleCopyMarkdown() {
	const citation = buildMarkdownCitation(props.title || '', props.path || '/', appConfig.url)
	const ok = await copyText(citation)
	showStatus(ok ? '已复制 Markdown 引用' : '复制失败，请稍后重试')
}

async function handleCopyShareBrief() {
	const brief = buildArticleShareBrief(
		{
			title: props.title,
			description: props.description,
			path: props.path || '/',
			readingMinutes: props.readingMinutes,
			tags: props.tags,
			categories: props.categories,
			siteOrigin: appConfig.url,
			siteTitle: appConfig.title,
		},
		{
			noteExcerpt: savedNote.value?.content || noteDraft.value,
		},
	)
	const ok = await copyText(brief.text)
	showStatus(
		ok
			? (brief.hasNoteExcerpt ? '已复制分享摘要（含笔记摘录）' : '已复制分享摘要')
			: '复制失败，请稍后重试',
	)
}

async function handleCopyOutline() {
	const url = buildCanonicalArticleUrl(props.path || '/', appConfig.url)
	const markdown = buildArticleOutlineMarkdown(props.title || '', url, props.tocLinks)
	if (!markdown) {
		showStatus('当前文章暂无可复制的目录大纲')
		return
	}
	const ok = await copyText(markdown)
	showStatus(ok ? `已复制目录大纲（${outlineHeadings.value.length} 节）` : '复制失败，请稍后重试')
}

async function handleCopyCitation() {
	const ok = await copyText(activeCitationText.value)
	const label = CITATION_FORMAT_OPTIONS.find(opt => opt.id === citationFormat.value)?.label ?? '引用'
	showStatus(ok ? `已复制 ${label} 引用` : '复制失败，请手动选中预览内容复制')
}

function handlePrint() {
	if (typeof window !== 'undefined' && typeof window.print === 'function')
		window.print()
}

function toggleNotesPanel() {
	showNotes.value = !showNotes.value
	if (showNotes.value)
		noteDraft.value = savedNote.value?.content ?? ''
}

function toggleChecklistPanel() {
	showChecklist.value = !showChecklist.value
}

function loadLatestChecklists(storage: ReturnType<typeof getSafeLocalStorage>) {
	let baseEntries = studyChecklists.value
	if (!checklistsSessionFallback.value) {
		const readResult = tryReadStudyChecklists(storage)
		if (readResult.ok)
			baseEntries = readResult.entries
		else
			checklistsSessionFallback.value = true
	}
	return baseEntries
}

function handleAddChecklistItem() {
	const storage = getSafeLocalStorage()
	const baseEntries = loadLatestChecklists(storage)
	const next = addChecklistItem(baseEntries, {
		path: props.path,
		title: props.title,
		text: checklistDraft.value,
	})
	if (next.limitReached) {
		showStatus(`每篇文章最多添加 ${MAX_CHECKLIST_ITEMS_PER_ARTICLE} 项学习要点`)
		return
	}
	if (next.duplicate) {
		showStatus('该学习要点已在清单中')
		return
	}
	if (!next.added) {
		showStatus('请输入学习要点后再添加')
		return
	}
	studyChecklists.value = next.entries
	const persisted = writeStudyChecklists(next.entries, storage)
	checklistsSessionFallback.value = !persisted
	checklistDraft.value = ''
	showStatus(persisted ? '已添加到本文学习清单' : '已添加（浏览器存储受限，仅本次会话有效）')
}

function handleToggleChecklistItem(itemId: string) {
	const storage = getSafeLocalStorage()
	const baseEntries = loadLatestChecklists(storage)
	const next = toggleChecklistItem(baseEntries, props.path, itemId)
	if (!next.changed)
		return
	studyChecklists.value = next.entries
	const persisted = writeStudyChecklists(next.entries, storage)
	checklistsSessionFallback.value = !persisted
}

function handleRemoveChecklistItem(itemId: string) {
	const storage = getSafeLocalStorage()
	const baseEntries = loadLatestChecklists(storage)
	const next = removeChecklistItem(baseEntries, props.path, itemId)
	if (!next.changed)
		return
	studyChecklists.value = next.entries
	const persisted = writeStudyChecklists(next.entries, storage)
	checklistsSessionFallback.value = !persisted
	showStatus('已移除该条学习要点')
}

function handleClearChecklist() {
	const storage = getSafeLocalStorage()
	const baseEntries = loadLatestChecklists(storage)
	const next = clearChecklistForPath(baseEntries, props.path)
	studyChecklists.value = next.entries
	const persisted = writeStudyChecklists(next.entries, storage)
	checklistsSessionFallback.value = !persisted
	checklistDraft.value = ''
	showStatus(next.changed ? '已清空本文学习清单' : '清单当前为空')
}

function handleSaveNote() {
	const storage = getSafeLocalStorage()
	let baseEntries = readingNotes.value
	if (!notesSessionFallback.value) {
		const readResult = tryReadReadingNotes(storage)
		if (readResult.ok)
			baseEntries = readResult.entries
		else
			notesSessionFallback.value = true
	}
	const next = upsertReadingNote(baseEntries, {
		path: props.path,
		title: props.title,
		content: noteDraft.value,
	})
	readingNotes.value = next.entries
	const persisted = writeReadingNotes(next.entries, storage)
	notesSessionFallback.value = !persisted
	if (next.saved) {
		noteDraft.value = getReadingNoteByPath(next.entries, props.path)?.content ?? ''
		showStatus(persisted ? '学习笔记已保存到本地' : '学习笔记已保存（浏览器存储受限，仅本次会话有效）')
	}
	else if (next.removed) {
		noteDraft.value = ''
		showStatus('学习笔记已清空')
	}
	else {
		showStatus('请输入笔记内容后再保存')
	}
}

function handleClearNote() {
	const storage = getSafeLocalStorage()
	let baseEntries = readingNotes.value
	if (!notesSessionFallback.value) {
		const readResult = tryReadReadingNotes(storage)
		if (readResult.ok)
			baseEntries = readResult.entries
		else
			notesSessionFallback.value = true
	}
	const next = deleteReadingNote(baseEntries, props.path)
	readingNotes.value = next.entries
	const persisted = writeReadingNotes(next.entries, storage)
	notesSessionFallback.value = !persisted
	noteDraft.value = ''
	showStatus(next.removed ? '已清空本文学习笔记' : '已清空当前草稿')
}

async function handleCopyNoteMarkdown() {
	const md = formatArticleNoteMarkdown({
		title: props.title,
		path: props.path,
		content: noteDraft.value || savedNote.value?.content || '',
		siteOrigin: appConfig.url,
	})
	if (!md) {
		showStatus('暂无可复制的笔记内容')
		return
	}
	const ok = await copyText(md)
	showStatus(ok ? '已复制笔记 Markdown' : '复制失败，请手动复制笔记内容')
}

watch(
	() => props.path,
	() => {
		showNotes.value = false
		showChecklist.value = false
		showShortcutsHelp.value = false
		noteDraft.value = savedNote.value?.content ?? ''
		checklistDraft.value = ''
	},
)

function isEditableKeyboardTarget(target: EventTarget | null): boolean {
	if (!target || typeof HTMLElement === 'undefined' || !(target instanceof HTMLElement))
		return false
	if (target.isContentEditable)
		return true
	const tag = target.tagName
	if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT')
		return true
	return Boolean(target.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]'))
}

function openShortcutsHelp() {
	showShortcutsHelp.value = true
	nextTick(() => {
		shortcutsCloseRef.value?.focus()
	})
}

function closeShortcutsHelp() {
	if (!showShortcutsHelp.value)
		return
	showShortcutsHelp.value = false
	nextTick(() => {
		shortcutsTriggerRef.value?.focus()
	})
}

function toggleShortcutsHelp() {
	if (showShortcutsHelp.value)
		closeShortcutsHelp()
	else
		openShortcutsHelp()
}

function onReaderKeydown(event: KeyboardEvent) {
	if (event.isComposing)
		return
	if (event.key === 'Escape' && showShortcutsHelp.value) {
		event.preventDefault()
		closeShortcutsHelp()
		return
	}
	if (event.ctrlKey || event.metaKey || event.altKey)
		return
	if (isEditableKeyboardTarget(event.target))
		return

	// 若站内搜索等其他模态弹窗已打开，避免单键阅读快捷键干扰
	if (typeof document !== 'undefined') {
		const activeDialog = document.querySelector('[role="dialog"]')
		if (activeDialog && !activeDialog.hasAttribute('data-shortcuts-dialog'))
			return
	}

	if (event.key === '?') {
		event.preventDefault()
		toggleShortcutsHelp()
		return
	}
	if (showShortcutsHelp.value)
		return
	if (event.key === 'b' || event.key === 'B') {
		event.preventDefault()
		handleToggleBookmark()
	}
	else if (event.key === 'n' || event.key === 'N') {
		event.preventDefault()
		toggleNotesPanel()
	}
}

function handleToggleBookmark() {
	const storage = getSafeLocalStorage()
	let baseEntries = bookmarks.value
	if (!bookmarksSessionFallback.value) {
		const readResult = tryReadBookmarks(storage)
		if (readResult.ok)
			baseEntries = readResult.entries
		else
			bookmarksSessionFallback.value = true
	}
	const next = toggleBookmark(baseEntries, {
		path: props.path,
		title: props.title,
	})
	bookmarks.value = next.entries
	const persisted = writeBookmarks(next.entries, storage)
	bookmarksSessionFallback.value = !persisted
	if (next.bookmarked)
		showStatus(persisted ? '已加入本地收藏夹' : '已收藏（浏览器存储受限，仅本次会话有效）')
	else
		showStatus('已从本地收藏夹移除')
}

function computeCurrentScrollPct(): number {
	if (typeof window === 'undefined' || typeof document === 'undefined')
		return 0
	const scrollable = document.documentElement.scrollHeight - window.innerHeight
	if (scrollable <= 0)
		return 100
	return Math.max(0, Math.min(100, Math.round((window.scrollY / scrollable) * 100)))
}

function flushReadingHistory(progressPct = latestProgressPct) {
	if (!props.path)
		return
	const storage = getSafeLocalStorage()
	let baseEntries = historyEntries.value
	if (!historySessionFallback.value) {
		const readResult = tryReadReadingHistory(storage)
		if (readResult.ok)
			baseEntries = readResult.entries
		else
			historySessionFallback.value = true
	}
	const next = recordReadingHistory(baseEntries, {
		path: props.path,
		title: props.title,
		progressPct,
	})
	historyEntries.value = next
	if (!writeReadingHistory(next, storage))
		historySessionFallback.value = true
}

function onHistoryScroll() {
	if (historyRafId !== undefined)
		return
	historyRafId = window.requestAnimationFrame(() => {
		historyRafId = undefined
		const nextPct = computeCurrentScrollPct()
		if (nextPct > latestProgressPct) {
			latestProgressPct = nextPct
			if (historyTimer !== undefined)
				clearTimeout(historyTimer)
			historyTimer = setTimeout(() => {
				historyTimer = undefined
				flushReadingHistory(latestProgressPct)
			}, 300)
		}
	})
}

onMounted(() => {
	const storage = getSafeLocalStorage()
	if (!fontSizeSessionFallback.value) {
		const fontResult = tryReadReaderFontSize(storage)
		if (fontResult.ok)
			fontSize.value = fontResult.size
		else
			fontSizeSessionFallback.value = true
	}
	applyFontSizeCss(fontSize.value)
	if (!lineHeightSessionFallback.value) {
		const lhResult = tryReadReaderLineHeight(storage)
		if (lhResult.ok)
			lineHeight.value = lhResult.lineHeight
		else
			lineHeightSessionFallback.value = true
	}
	applyLineHeightCss(lineHeight.value)
	if (!focusModeSessionFallback.value) {
		const focusResult = tryReadReaderFocusMode(storage)
		if (focusResult.ok)
			focusMode.value = focusResult.focusMode
		else
			focusModeSessionFallback.value = true
	}
	applyFocusModeAttr(focusMode.value)
	if (!bookmarksSessionFallback.value) {
		const readResult = tryReadBookmarks(storage)
		if (readResult.ok)
			bookmarks.value = readResult.entries
		else
			bookmarksSessionFallback.value = true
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
	noteDraft.value = savedNote.value?.content ?? ''
	latestProgressPct = computeCurrentScrollPct()
	flushReadingHistory(latestProgressPct)
	window.addEventListener('scroll', onHistoryScroll, { passive: true })
	window.addEventListener('keydown', onReaderKeydown)
})

onBeforeUnmount(() => {
	applyFocusModeAttr(false)
	if (typeof window !== 'undefined') {
		window.removeEventListener('scroll', onHistoryScroll)
		window.removeEventListener('keydown', onReaderKeydown)
	}
	if (historyRafId !== undefined && typeof window !== 'undefined') {
		window.cancelAnimationFrame(historyRafId)
		historyRafId = undefined
	}
	if (historyTimer !== undefined) {
		clearTimeout(historyTimer)
		historyTimer = undefined
	}
	flushReadingHistory(Math.max(latestProgressPct, computeCurrentScrollPct()))
	if (statusTimer !== undefined) {
		clearTimeout(statusTimer)
		statusTimer = undefined
	}
})
</script>

<template>
<div class="article-actions reading-surface-soft" aria-label="阅读偏好与快捷分享">
	<div class="actions-group" role="group" aria-label="正文字号调节">
		<span class="actions-label">字号</span>
		<button
			v-for="opt in READER_FONT_SIZE_OPTIONS"
			:key="opt.id"
			type="button"
			class="action-pill"
			:class="{ active: fontSize === opt.id }"
			:data-reader-font="opt.id"
			:aria-pressed="fontSize === opt.id"
			@click="selectFontSize(opt.id)"
		>
			{{ opt.label }}
		</button>
	</div>

	<div class="actions-group" role="group" aria-label="正文行距调节">
		<span class="actions-label">行距</span>
		<button
			v-for="opt in READER_LINE_HEIGHT_OPTIONS"
			:key="opt.id"
			type="button"
			class="action-pill"
			:class="{ active: lineHeight === opt.id }"
			:data-reader-line-height="opt.id"
			:aria-pressed="lineHeight === opt.id"
			@click="selectLineHeight(opt.id)"
		>
			{{ opt.label }}
		</button>
	</div>

	<div class="actions-group actions-share" role="group" aria-label="文章快捷操作">
		<button
			type="button"
			class="action-btn"
			:class="{ active: focusMode }"
			data-action-focus
			:aria-pressed="focusMode"
			@click="handleToggleFocusMode"
		>
			<Icon :name="focusMode ? 'tabler:arrows-minimize' : 'tabler:arrows-maximize'" aria-hidden="true" />
			<span>{{ focusMode ? '退出专注' : '专注阅读' }}</span>
		</button>
		<button
			type="button"
			class="action-btn"
			:class="{ active: bookmarked }"
			data-action-bookmark
			:aria-pressed="bookmarked"
			@click="handleToggleBookmark"
		>
			<Icon :name="bookmarked ? 'tabler:bookmark-filled' : 'tabler:bookmark'" aria-hidden="true" />
			<span>{{ bookmarked ? '已收藏' : '收藏' }}</span>
		</button>
		<button
			type="button"
			class="action-btn"
			data-action-copy-url
			@click="handleCopyUrl"
		>
			<Icon name="tabler:link" aria-hidden="true" />
			<span>复制链接</span>
		</button>
		<button
			type="button"
			class="action-btn"
			data-action-copy-brief
			@click="handleCopyShareBrief"
		>
			<Icon name="tabler:share-3" aria-hidden="true" />
			<span>复制分享</span>
		</button>
		<button
			type="button"
			class="action-btn"
			data-action-copy-md
			@click="handleCopyMarkdown"
		>
			<Icon name="tabler:markdown" aria-hidden="true" />
			<span>复制 Markdown</span>
		</button>
		<button
			v-if="hasOutline"
			type="button"
			class="action-btn"
			data-action-copy-outline
			@click="handleCopyOutline"
		>
			<Icon name="tabler:list-tree" aria-hidden="true" />
			<span>复制大纲</span>
		</button>
		<button
			type="button"
			class="action-btn"
			:class="{ active: showCitation }"
			data-action-citation
			:aria-expanded="showCitation"
			aria-controls="article-citation-panel"
			@click="showCitation = !showCitation"
		>
			<Icon name="tabler:quote" aria-hidden="true" />
			<span>引用格式</span>
		</button>
		<button
			type="button"
			class="action-btn"
			:class="{ active: showNotes || hasSavedNote }"
			data-action-notes
			:aria-expanded="showNotes"
			aria-controls="article-notes-panel"
			@click="toggleNotesPanel"
		>
			<Icon :name="hasSavedNote ? 'tabler:notebook' : 'tabler:notes'" aria-hidden="true" />
			<span>{{ hasSavedNote ? '笔记 · 已记' : '笔记' }}</span>
		</button>
		<button
			type="button"
			class="action-btn"
			:class="{ active: showChecklist || checklistProgress.total > 0 }"
			data-action-checklist
			:aria-expanded="showChecklist"
			aria-controls="article-checklist-panel"
			@click="toggleChecklistPanel"
		>
			<Icon name="tabler:list-check" aria-hidden="true" />
			<span>{{ checklistProgress.total > 0 ? `学习清单 · ${checklistProgress.done}/${checklistProgress.total}` : '学习清单' }}</span>
		</button>
		<button
			type="button"
			class="action-btn"
			data-action-print
			@click="handlePrint"
		>
			<Icon name="tabler:printer" aria-hidden="true" />
			<span>打印</span>
		</button>
		<button
			ref="shortcuts-trigger"
			type="button"
			class="action-btn"
			:class="{ active: showShortcutsHelp }"
			data-action-shortcuts
			:aria-expanded="showShortcutsHelp"
			aria-controls="article-shortcuts-dialog"
			@click="toggleShortcutsHelp"
		>
			<Icon name="tabler:keyboard" aria-hidden="true" />
			<span>快捷键</span>
		</button>
	</div>

	<div
		v-if="showShortcutsHelp"
		class="shortcuts-backdrop"
		@click.self="closeShortcutsHelp"
	>
		<div
			id="article-shortcuts-dialog"
			class="shortcuts-dialog reading-surface-soft"
			role="dialog"
			aria-modal="true"
			aria-labelledby="article-shortcuts-title"
			data-shortcuts-dialog
		>
			<div class="shortcuts-head">
				<h2 id="article-shortcuts-title" class="shortcuts-title">
					阅读键盘快捷键
				</h2>
				<button
					ref="shortcuts-close"
					type="button"
					class="action-pill"
					data-shortcuts-close
					@click="closeShortcutsHelp"
				>
					关闭 (Esc)
				</button>
			</div>
			<p class="shortcuts-hint">
				仅在未聚焦输入框时生效，避免干扰搜索与笔记输入。
			</p>
			<ul class="shortcuts-list">
				<li class="shortcuts-row">
					<kbd class="shortcuts-kbd">Ctrl / ⌘ + K</kbd>
					<span>打开站内全局检索</span>
				</li>
				<li class="shortcuts-row">
					<kbd class="shortcuts-kbd">b</kbd>
					<span>收藏 / 取消收藏本文</span>
				</li>
				<li class="shortcuts-row">
					<kbd class="shortcuts-kbd">n</kbd>
					<span>展开 / 收起本地学习笔记</span>
				</li>
				<li class="shortcuts-row">
					<kbd class="shortcuts-kbd">?</kbd>
					<span>打开 / 关闭快捷键速查</span>
				</li>
				<li class="shortcuts-row">
					<kbd class="shortcuts-kbd">Esc</kbd>
					<span>关闭当前弹窗</span>
				</li>
			</ul>
		</div>
	</div>

	<div
		v-if="showNotes"
		id="article-notes-panel"
		class="notes-panel"
		data-notes-panel
	>
		<div class="notes-header">
			<label class="notes-label" for="article-note-input">
				本文学习笔记（仅存本机浏览器，支持归档页一键备份与清单导出）
			</label>
			<span class="notes-counter" data-notes-counter>
				{{ noteCharCount }} / {{ MAX_NOTE_CHARS }}
			</span>
		</div>
		<textarea
			id="article-note-input"
			v-model="noteDraft"
			class="notes-textarea"
			:maxlength="MAX_NOTE_CHARS"
			rows="4"
			spellcheck="false"
			placeholder="记录核心结论、关键命令或后续待办…"
			data-notes-input
		/>
		<div class="notes-actions">
			<button
				type="button"
				class="action-btn active"
				data-notes-save
				@click="handleSaveNote"
			>
				<Icon name="tabler:device-floppy" aria-hidden="true" />
				<span>保存笔记</span>
			</button>
			<button
				type="button"
				class="action-btn"
				data-notes-copy
				:disabled="!noteDraft.trim() && !hasSavedNote"
				@click="handleCopyNoteMarkdown"
			>
				<Icon name="tabler:markdown" aria-hidden="true" />
				<span>复制笔记 Markdown</span>
			</button>
			<button
				type="button"
				class="action-btn"
				data-notes-clear
				:disabled="!noteDraft.trim() && !hasSavedNote"
				@click="handleClearNote"
			>
				<Icon name="tabler:trash" aria-hidden="true" />
				<span>清空笔记</span>
			</button>
		</div>
	</div>

	<div
		v-if="showChecklist"
		id="article-checklist-panel"
		class="notes-panel checklist-panel"
		data-checklist-panel
	>
		<div class="notes-header">
			<label class="notes-label" for="article-checklist-input">
				本文关键要点学习清单（仅存本机浏览器，将同步纳入归档知识汇总）
			</label>
			<span class="notes-counter" data-checklist-counter>
				已完成 {{ checklistProgress.done }} / {{ checklistProgress.total }}（上限 {{ MAX_CHECKLIST_ITEMS_PER_ARTICLE }}）
			</span>
		</div>
		<form class="checklist-form" @submit.prevent="handleAddChecklistItem">
			<input
				id="article-checklist-input"
				v-model="checklistDraft"
				type="text"
				class="checklist-input"
				:maxlength="MAX_CHECKLIST_ITEM_CHARS"
				autocomplete="off"
				spellcheck="false"
				placeholder="添加一条可执行要点或复盘项，按回车确认…"
				data-checklist-input
			>
			<button
				type="submit"
				class="action-btn active"
				data-checklist-add
				:disabled="!checklistDraft.trim() || checklistProgress.total >= MAX_CHECKLIST_ITEMS_PER_ARTICLE"
			>
				<span>添加要点</span>
			</button>
			<button
				v-if="checklistProgress.total !== 0"
				type="button"
				class="action-btn"
				data-checklist-clear
				@click="handleClearChecklist"
			>
				<Icon name="tabler:trash" aria-hidden="true" />
				<span>清空清单</span>
			</button>
		</form>
		<p v-if="articleChecklistItems.length === 0" class="checklist-empty" data-checklist-empty>
			还没有添加学习要点，记录 2–3 条实操检查项有助于后续复盘。
		</p>
		<ul v-else class="checklist-items" aria-label="文章学习要点清单">
			<li
				v-for="item in articleChecklistItems"
				:key="item.id"
				class="checklist-row"
				:class="{ 'is-done': item.done }"
				:data-checklist-item="item.id"
				:data-checklist-done="item.done ? 'true' : 'false'"
			>
				<button
					type="button"
					class="checklist-toggle"
					:data-checklist-toggle="item.id"
					:aria-pressed="item.done"
					@click="handleToggleChecklistItem(item.id)"
				>
					<span class="checklist-box" aria-hidden="true">{{ item.done ? '✓' : '' }}</span>
					<span class="checklist-text">{{ item.text }}</span>
				</button>
				<button
					type="button"
					class="checklist-remove"
					:data-checklist-delete="item.id"
					:aria-label="`移除要点：${item.text}`"
					@click="handleRemoveChecklistItem(item.id)"
				>
					移除
				</button>
			</li>
		</ul>
	</div>

	<div
		v-if="showCitation"
		id="article-citation-panel"
		class="citation-panel"
		data-citation-panel
	>
		<div class="citation-toolbar">
			<div class="citation-formats" role="group" aria-label="选择引用格式">
				<button
					v-for="opt in CITATION_FORMAT_OPTIONS"
					:key="opt.id"
					type="button"
					class="action-pill"
					:class="{ active: citationFormat === opt.id }"
					:data-citation-format="opt.id"
					:aria-pressed="citationFormat === opt.id"
					@click="citationFormat = opt.id"
				>
					{{ opt.label }}
				</button>
			</div>
			<button
				type="button"
				class="action-btn"
				data-citation-copy
				@click="handleCopyCitation"
			>
				<Icon name="tabler:copy" aria-hidden="true" />
				<span>复制引用</span>
			</button>
		</div>
		<pre class="citation-preview" data-citation-preview>{{ activeCitationText }}</pre>
	</div>

	<span
		class="actions-status"
		:class="{ visible: Boolean(statusMessage) }"
		role="status"
		aria-live="polite"
	>
		{{ statusMessage }}
	</span>
</div>
</template>

<style lang="scss" scoped>
.article-actions {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: 0.5rem 0.85rem;
	min-width: 0;
	margin: 0.75rem 1rem 0;
	padding: 0.55rem 0.85rem;
	border: 1px solid var(--c-border);
	border-radius: 0.75rem;
	font-size: 0.82rem;

	@media (max-width: $breakpoint-mobile) {
		margin: 0.5rem 0.75rem 0;
		padding: 0.55rem 0.7rem;
	}
}

.actions-group {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 0.35rem;
	min-width: 0;
}

.actions-label {
	margin-inline-end: 0.15rem;
	font-size: 0.78rem;
	font-weight: 600;
	color: var(--c-text-3);
}

.action-pill,
.action-btn {
	display: inline-flex;
	align-items: center;
	gap: 0.25rem;
	padding: 0.22rem 0.6rem;
	border: 1px solid var(--c-border);
	border-radius: 999px;
	background-color: var(--c-bg-1);
	font-size: 0.78rem;
	line-height: 1.4;
	color: var(--c-text-2);
	transition: border-color 0.2s, background-color 0.2s, color 0.2s;

	&:hover {
		border-color: var(--c-primary);
		color: var(--c-primary);
	}
}

.action-pill.active,
.action-btn.active {
	border-color: var(--c-primary);
	background-color: var(--c-primary-soft);
	font-weight: 600;
	color: var(--c-primary);
}

.actions-status {
	flex-basis: 100%;
	min-height: 0;
	font-size: 0.78rem;
	color: var(--c-primary);

	&:not(.visible) {
		position: absolute;
		overflow: hidden;
		width: 1px;
		height: 1px;
		padding: 0;
		border: 0;
		white-space: nowrap;
		clip-path: inset(50%);
	}
}

.citation-panel {
	display: flex;
	flex-basis: 100%;
	flex-direction: column;
	gap: 0.5rem;
	min-width: 0;
	padding-top: 0.5rem;
	border-top: 1px dashed var(--c-border);
}

.citation-toolbar {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: 0.4rem;
	min-width: 0;
}

.citation-formats {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 0.35rem;
	min-width: 0;
}

.citation-preview {
	overflow-x: auto;
	max-width: 100%;
	margin: 0;
	padding: 0.55rem 0.7rem;
	border: 1px solid var(--c-border);
	border-radius: 0.55rem;
	background-color: var(--c-bg-1);
	font-family: var(--font-monospace);
	font-size: 0.76rem;
	line-height: 1.5;
	white-space: pre-wrap;
	overflow-wrap: anywhere;
	color: var(--c-text-1);
}

.notes-panel {
	display: flex;
	flex-basis: 100%;
	flex-direction: column;
	gap: 0.5rem;
	min-width: 0;
	padding-top: 0.5rem;
	border-top: 1px dashed var(--c-border);
}

.notes-header {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: 0.35rem 0.75rem;
}

.notes-label {
	font-size: 0.76rem;
	font-weight: 600;
	color: var(--c-text-2);
}

.notes-counter {
	font-family: var(--font-monospace);
	font-size: 0.74rem;
	color: var(--c-text-3);
}

.notes-textarea {
	width: 100%;
	min-height: 5.5rem;
	padding: 0.55rem 0.7rem;
	border: 1px solid var(--c-border);
	border-radius: 0.55rem;
	background-color: var(--c-bg-1);
	font-size: 0.82rem;
	line-height: 1.6;
	color: var(--c-text-1);
	resize: vertical;

	&:focus-visible {
		border-color: var(--c-primary);
	}
}

.notes-actions {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 0.4rem;
}

.checklist-form {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 0.4rem;
	min-width: 0;
}

.checklist-input {
	flex: 1 1 13rem;
	min-width: 0;
	padding: 0.35rem 0.65rem;
	border: 1px solid var(--c-border);
	border-radius: 0.55rem;
	background-color: var(--c-bg-1);
	font-size: 0.8rem;
	color: var(--c-text-1);

	&:focus-visible {
		border-color: var(--c-primary);
	}
}

.checklist-empty {
	margin: 0;
	font-size: 0.76rem;
	color: var(--c-text-3);
}

.checklist-items {
	display: flex;
	flex-direction: column;
	gap: 0.35rem;
	margin: 0;
	padding: 0;
	list-style: none;
}

.checklist-row {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 0.5rem;
	min-width: 0;
	padding: 0.32rem 0.5rem;
	border: 1px solid var(--c-border);
	border-radius: 0.5rem;
	background-color: var(--c-bg-1);
	font-size: 0.78rem;

	&.is-done .checklist-text {
		text-decoration: line-through;
		color: var(--c-text-3);
	}
}

.checklist-toggle {
	display: inline-flex;
	flex: 1 1 auto;
	align-items: center;
	gap: 0.45rem;
	min-width: 0;
	padding: 0;
	border: 0;
	background: transparent;
	font-size: inherit;
	color: var(--c-text-1);
	text-align: start;
	cursor: pointer;
}

.checklist-box {
	display: inline-flex;
	flex-shrink: 0;
	align-items: center;
	justify-content: center;
	width: 1rem;
	height: 1rem;
	border: 1px solid var(--c-border);
	border-radius: 0.25rem;
	background-color: var(--c-bg-soft);
	font-size: 0.7rem;
	font-weight: 700;
	color: var(--c-primary);
}

.checklist-text {
	min-width: 0;
	overflow-wrap: anywhere;
}

.checklist-remove {
	flex-shrink: 0;
	padding: 0.14rem 0.45rem;
	border: 1px solid var(--c-border);
	border-radius: 999px;
	background-color: transparent;
	font-size: 0.72rem;
	color: var(--c-text-3);
	cursor: pointer;

	&:hover {
		border-color: var(--c-primary);
		color: var(--c-primary);
	}
}

.shortcuts-backdrop {
	display: flex;
	align-items: center;
	justify-content: center;
	position: fixed;
	inset: 0;
	padding: 1rem;
	background-color: rgb(0 0 0 / 45%);
	backdrop-filter: blur(4px);
	z-index: calc(var(--z-index-popover) + 20);
}

.shortcuts-dialog {
	width: min(100%, 24rem);
	padding: 1rem 1.1rem;
	border: 1px solid var(--c-border);
	border-radius: 0.9rem;
	box-shadow: 0 12px 32px var(--ld-shadow);
	background-color: var(--c-bg-1);
}

.shortcuts-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 0.75rem;
}

.shortcuts-title {
	margin: 0;
	font-size: 0.98rem;
	font-weight: 650;
	color: var(--c-text-1);
}

.shortcuts-hint {
	margin: 0.45rem 0 0.7rem;
	font-size: 0.76rem;
	color: var(--c-text-3);
}

.shortcuts-list {
	display: flex;
	flex-direction: column;
	gap: 0.45rem;
	margin: 0;
	padding: 0;
	list-style: none;
}

.shortcuts-row {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 0.75rem;
	padding: 0.35rem 0.5rem;
	border-radius: 0.5rem;
	background-color: var(--c-bg-soft);
	font-size: 0.8rem;
	color: var(--c-text-2);
}

.shortcuts-kbd {
	padding: 0.12rem 0.45rem;
	border: 1px solid var(--c-border);
	border-radius: 0.35rem;
	background-color: var(--c-bg-1);
	font-family: var(--font-monospace);
	font-size: 0.75rem;
	font-weight: 600;
	color: var(--c-text-1);
}

@media print {
	.shortcuts-backdrop {
		display: none;
	}
}
</style>
