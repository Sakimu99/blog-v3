import type { Toc } from '@nuxt/content'
import { DEFAULT_TOC_ACTIVATION_OFFSET, flattenTocIds, resolveActiveTocHeading } from '~~/shared/utils/toc-spy'

interface TocHeadingSnapshot {
	id: string
	offsetTop: number
}

export function useToc(toc: MaybeRefOrGetter<Toc | undefined>) {
	const activeHeadingId = ref<string | undefined>(undefined)
	const tocOffsets = shallowRef<TocHeadingSnapshot[]>([])

	let observer: IntersectionObserver | null = null
	let rafId: number | null = null
	let observedIds: string[] = []

	function getActivationOffset() {
		if (typeof document === 'undefined')
			return DEFAULT_TOC_ACTIVATION_OFFSET
		const raw = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('scroll-margin-top'))
		return Number.isFinite(raw) && raw > 0 ? Math.max(raw + 16, DEFAULT_TOC_ACTIVATION_OFFSET) : DEFAULT_TOC_ACTIVATION_OFFSET
	}

	function computeActiveHeading() {
		if (typeof document === 'undefined' || typeof window === 'undefined')
			return
		const positions: { id: string, top: number }[] = []
		const offsets: TocHeadingSnapshot[] = []
		const scrollY = window.scrollY || window.pageYOffset || 0

		for (const id of observedIds) {
			const el = document.getElementById(id)
			if (!el)
				continue
			const rect = el.getBoundingClientRect()
			positions.push({ id, top: rect.top })
			offsets.push({ id, offsetTop: rect.top + scrollY })
		}

		tocOffsets.value = offsets
		const docEl = document.documentElement
		const viewportHeight = window.innerHeight || 900
		const atBottom = docEl.scrollHeight > viewportHeight && (scrollY + viewportHeight >= docEl.scrollHeight - 4)

		activeHeadingId.value = resolveActiveTocHeading(positions, {
			activationOffset: getActivationOffset(),
			viewportHeight,
			atBottom,
		})
	}

	function scheduleUpdate() {
		if (typeof window === 'undefined' || rafId !== null)
			return
		rafId = window.requestAnimationFrame(() => {
			rafId = null
			computeActiveHeading()
		})
	}

	function disconnectObserver() {
		if (observer) {
			observer.disconnect()
			observer = null
		}
	}

	function bindObserver() {
		disconnectObserver()
		if (typeof document === 'undefined')
			return

		observedIds = flattenTocIds(toValue(toc)?.links)
		if (observedIds.length === 0) {
			activeHeadingId.value = undefined
			tocOffsets.value = []
			return
		}

		if (typeof IntersectionObserver !== 'undefined') {
			observer = new IntersectionObserver(
				() => {
					scheduleUpdate()
				},
				{
					rootMargin: '-80px 0px -65% 0px',
					threshold: [0, 1],
				},
			)
			for (const id of observedIds) {
				const el = document.getElementById(id)
				if (el)
					observer.observe(el)
			}
		}

		computeActiveHeading()
	}

	function scrollToActiveTocItem() {
		const id = activeHeadingId.value
		if (!id || typeof document === 'undefined')
			return
		const tocContainerEl = document.querySelector('#blog-aside')
		const escapedId = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(id) : id.replaceAll('"', '\\"')
		const activeTocEl = document.querySelector(`#blog-aside a[href="#${escapedId}"]`) as HTMLElement | null
		if (!tocContainerEl || !activeTocEl)
			return
		const reducedMotion = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
		// scrollIntoView 触发目录滚动时导致文章持续缓慢滚动并打断正常滚动
		tocContainerEl.scroll({
			top: Math.max(0, activeTocEl.offsetTop - 48),
			behavior: reducedMotion ? 'auto' : 'smooth',
		})
	}

	watch(activeHeadingId, scrollToActiveTocItem)

	onMounted(() => {
		bindObserver()
		window.addEventListener('scroll', scheduleUpdate, { passive: true })
		window.addEventListener('resize', scheduleUpdate, { passive: true })
	})

	watch(
		() => toValue(toc)?.links,
		() => {
			if (import.meta.client)
				nextTick(bindObserver)
		},
		{ deep: true },
	)

	onBeforeUnmount(() => {
		disconnectObserver()
		if (rafId !== null && typeof window !== 'undefined') {
			window.cancelAnimationFrame(rafId)
			rafId = null
		}
		if (typeof window !== 'undefined') {
			window.removeEventListener('scroll', scheduleUpdate)
			window.removeEventListener('resize', scheduleUpdate)
		}
	})

	return {
		tocOffsets,
		activeHeadingId,
	}
}
