import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { computed, effectScope, nextTick, onScopeDispose, ref, shallowRef, watch } from 'vue'

const buttonTagRe = /<button\b[^>]*>/g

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
	})
})
