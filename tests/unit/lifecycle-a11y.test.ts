import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { computed, effectScope, nextTick, onScopeDispose, ref, shallowRef, watch } from 'vue'

const buttonTagRe = /<button\b[^>]*>/g
const buttonTypeBindingRe = /(?:^|\s):?type\s*=/

function walkVueFiles(dir: string, out: string[] = []): string[] {
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const full = join(dir, entry.name)
		if (entry.isDirectory())
			walkVueFiles(full, out)
		else if (entry.name.endsWith('.vue'))
			out.push(full)
	}
	return out
}

afterEach(() => {
	vi.unstubAllGlobals()
	vi.resetModules()
})

describe('interactive component lifecycle & a11y contracts', () => {
	it('disposes per-target effectScopes in useAvoidTransform when targets are removed or parent disposes', async () => {
		let createdCount = 0
		let disposedCount = 0

		vi.stubGlobal('ref', ref)
		vi.stubGlobal('shallowRef', shallowRef)
		vi.stubGlobal('computed', computed)
		vi.stubGlobal('watch', watch)
		vi.stubGlobal('onMounted', vi.fn())
		vi.stubGlobal('watchImmediate', (src: unknown, cb: (val: unknown) => void, opts?: Record<string, unknown>) =>
			watch(src as never, cb as never, { ...opts, immediate: true }))
		vi.stubGlobal('useWindowSize', () => ({ height: ref(900), width: ref(1440) }))
		vi.stubGlobal('useElementBounding', () => {
			createdCount++
			onScopeDispose(() => {
				disposedCount++
			})
			return {
				top: ref(700),
				bottom: ref(880),
				left: ref(1200),
				right: ref(1420),
			}
		})

		const { useAvoidTransform } = await import('~~/app/composables/useAvoid')

		const origin = ref<HTMLElement | null>(null)
		const t1 = ref<HTMLElement | null>({} as HTMLElement)
		const t2 = ref<HTMLElement | null>({} as HTMLElement)
		const targets = ref([t1, t2])

		const parentScope = effectScope()
		parentScope.run(() => {
			useAvoidTransform(origin, targets)
		})

		expect(createdCount).toBe(2)
		expect(disposedCount).toBe(0)

		// Removing t1 must immediately stop its dedicated effectScope (no ResizeObserver/scroll leak)
		targets.value = [t2]
		await nextTick()
		expect(createdCount).toBe(2)
		expect(disposedCount).toBe(1)

		// Stopping parent scope must dispose remaining target scopes cleanly
		parentScope.stop()
		expect(disposedCount).toBe(2)
	})

	it('enforces abort/cache/query-cap, unmount cancellation, listener cleanup, and button type hygiene', () => {
		const searchSrc = readFileSync('app/components/popover/Search.vue', 'utf8')
		expect(searchSrc).toContain('AbortController')
		expect(searchSrc).toContain('getCachedData')
		expect(searchSrc).toContain('maxSearchQueryLength')
		expect(searchSrc).toContain('target.isConnected')
		expect(searchSrc).toContain('onBeforeUnmount')

		const commentSrc = readFileSync('app/components/post/Comment.vue', 'utf8')
		const mountBody = commentSrc.slice(commentSrc.indexOf('function mountGiscus'), commentSrc.indexOf('function onHashChange'))
		expect(mountBody).toContain('window.removeEventListener(\'hashchange\', onHashChange)')

		const lightboxSrc = readFileSync('app/components/popover/Lightbox.vue', 'utf8')
		expect(lightboxSrc).toContain('@keydown.escape.prevent="$emit(\'close\')"')
		expect(lightboxSrc).toContain('target.isConnected')
		expect(lightboxSrc).toContain('onBeforeUnmount')

		const prosePreSrc = readFileSync('app/components/content/ProsePre.vue', 'utf8')
		expect(prosePreSrc).toContain('ref(Boolean(meta.value.wrap))')
		expect(prosePreSrc).toContain('if (unmounted)')

		const orderToggleSrc = readFileSync('app/components/post/OrderToggle.vue', 'utf8')
		const buttons = orderToggleSrc.match(buttonTagRe) ?? []
		expect(buttons.length).toBeGreaterThanOrEqual(5)
		for (const btn of buttons)
			expect(btn).toContain('type="button"')

		// Repo-wide invariant: zero untyped <button> tags across all Vue SFCs in app/
		const untypedButtons: string[] = []
		for (const file of walkVueFiles('app')) {
			const src = readFileSync(file, 'utf8')
			for (const match of src.matchAll(buttonTagRe)) {
				if (!buttonTypeBindingRe.test(match[0]))
					untypedButtons.push(`${file}: ${match[0].slice(0, 80)}`)
			}
		}
		expect(untypedButtons).toEqual([])

		// Dynamic ZButton defaults to type="button" when rendered as <button>
		const buttonCompSrc = readFileSync('app/components/partial/Button.vue', 'utf8')
		expect(buttonCompSrc).toContain(':type="to ? undefined : (type ?? \'button\')"')

		// Copy.vue disposes plain-shiki highlight mount & guards unmount
		const copyCompSrc = readFileSync('app/components/content/Copy.vue', 'utf8')
		expect(copyCompSrc).toContain('shikiMount?.dispose()')
		expect(copyCompSrc).toContain('onBeforeUnmount')

		// ReadingProgress.vue uses passive listeners, ResizeObserver, aria-hidden, and full unmount cleanup
		const progressSrc = readFileSync('app/components/post/ReadingProgress.vue', 'utf8')
		expect(progressSrc).toContain('aria-hidden="true"')
		expect(progressSrc).toContain('{ passive: true }')
		expect(progressSrc).toContain('ResizeObserver')
		expect(progressSrc).toContain('cancelAnimationFrame')
		expect(progressSrc).toContain('removeEventListener(\'scroll\'')
		expect(progressSrc).toContain('resizeObserver?.disconnect()')

		// HeadingPermalink.vue uses explicit type="button", polite live status, timer cleanup, and zero innerHTML
		const permalinkSrc = readFileSync('app/components/post/HeadingPermalink.vue', 'utf8')
		expect(permalinkSrc).toContain('type="button"')
		expect(permalinkSrc).toContain('aria-live="polite"')
		expect(permalinkSrc).toContain('clearTimeout')
		expect(permalinkSrc).toContain('onBeforeUnmount')
		expect(permalinkSrc).not.toContain('innerHTML')

		// useToc.ts uses IntersectionObserver + passive listeners + full unmount cleanup
		const tocComposableSrc = readFileSync('app/composables/useToc.ts', 'utf8')
		expect(tocComposableSrc).toContain('IntersectionObserver')
		expect(tocComposableSrc).toContain('{ passive: true }')
		expect(tocComposableSrc).toContain('observer.disconnect()')
		expect(tocComposableSrc).toContain('cancelAnimationFrame')
		expect(tocComposableSrc).toContain('removeEventListener(\'scroll\'')
		expect(tocComposableSrc).toContain('onBeforeUnmount')

		// archive.vue uses zero-WASM client filtering, bookmark filter pill, reading history strip, live status region, and zero innerHTML
		const archiveSrc = readFileSync('app/pages/archive.vue', 'utf8')
		expect(archiveSrc).toContain('role="status"')
		expect(archiveSrc).toContain('aria-live="polite"')
		expect(archiveSrc).toContain('filterArchiveArticles')
		expect(archiveSrc).toContain('data-archive-bookmarks')
		expect(archiveSrc).toContain('tryReadBookmarks')
		expect(archiveSrc).toContain('data-archive-history')
		expect(archiveSrc).toContain('data-archive-history-clear')
		expect(archiveSrc).not.toContain('innerHTML')
		expect(archiveSrc).not.toContain('v-html')

		// ArticleActions.vue uses explicit type="button", bookmark toggle, passive history scroll cleanup, aria-pressed, aria-live, timer cleanup, and zero innerHTML
		const actionsSrc = readFileSync('app/components/post/ArticleActions.vue', 'utf8')
		expect(actionsSrc).toContain('type="button"')
		expect(actionsSrc).toContain('data-action-bookmark')
		expect(actionsSrc).toContain('toggleBookmark')
		expect(actionsSrc).toContain('{ passive: true }')
		expect(actionsSrc).toContain('removeEventListener(\'scroll\'')
		expect(actionsSrc).toContain('cancelAnimationFrame')
		expect(actionsSrc).toContain(':aria-pressed=')
		expect(actionsSrc).toContain('aria-live="polite"')
		expect(actionsSrc).toContain('clearTimeout')
		expect(actionsSrc).toContain('onBeforeUnmount')
		expect(actionsSrc).not.toContain('innerHTML')
		expect(actionsSrc).not.toContain('v-html')

		// CommandPalette.vue uses on-demand AbortController, dialog a11y, editable-target guard, unmount cleanup, and zero innerHTML/v-html
		const paletteSrc = readFileSync('app/components/blog/CommandPalette.vue', 'utf8')
		expect(paletteSrc).toContain('AbortController')
		expect(paletteSrc).toContain('role="dialog"')
		expect(paletteSrc).toContain('aria-modal="true"')
		expect(paletteSrc).toContain('aria-live="polite"')
		expect(paletteSrc).toContain('isEditableKeyboardTarget')
		expect(paletteSrc).toContain('target.isConnected')
		expect(paletteSrc).toContain('onBeforeUnmount')
		expect(paletteSrc).not.toContain('innerHTML')
		expect(paletteSrc).not.toContain('v-html')
	})
})
