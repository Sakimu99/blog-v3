<script setup lang="ts">
import { computeReadingProgress } from '~~/shared/utils/related-posts'

const progress = ref(0)

let rafId: number | null = null
let resizeObserver: ResizeObserver | null = null

function updateProgress() {
	rafId = null
	if (typeof window === 'undefined' || typeof document === 'undefined')
		return
	const doc = document.documentElement
	progress.value = computeReadingProgress(window.scrollY, doc.scrollHeight, window.innerHeight)
}

function scheduleUpdate() {
	if (typeof window === 'undefined' || rafId !== null)
		return
	rafId = window.requestAnimationFrame(updateProgress)
}

onMounted(() => {
	updateProgress()
	window.addEventListener('scroll', scheduleUpdate, { passive: true })
	window.addEventListener('resize', scheduleUpdate, { passive: true })
	if (typeof ResizeObserver !== 'undefined') {
		resizeObserver = new ResizeObserver(scheduleUpdate)
		resizeObserver.observe(document.documentElement)
	}
})

onBeforeUnmount(() => {
	if (typeof window !== 'undefined') {
		if (rafId !== null) {
			window.cancelAnimationFrame(rafId)
			rafId = null
		}
		window.removeEventListener('scroll', scheduleUpdate)
		window.removeEventListener('resize', scheduleUpdate)
	}
	resizeObserver?.disconnect()
	resizeObserver = null
})
</script>

<template>
<div class="reading-progress" aria-hidden="true">
	<div
		class="reading-progress-bar"
		:style="{ transform: `scaleX(${progress})` }"
	/>
</div>
</template>

<style lang="scss" scoped>
.reading-progress {
	contain: layout style paint;
	position: fixed;
	inset-block-start: 0;
	inset-inline: 0;
	z-index: calc(var(--z-index-popover) + 10);
	height: 3px;
	pointer-events: none;
}

.reading-progress-bar {
	width: 100%;
	height: 100%;
	background: linear-gradient(90deg, var(--c-primary), var(--c-accent));
	transform-origin: var(--start) center;
	transition: transform 0.08s linear;
	will-change: transform;
}

@media (prefers-reduced-motion: reduce) {
	.reading-progress-bar {
		transition: none;
	}
}

@media print {
	.reading-progress {
		display: none;
	}
}
</style>
