<script setup lang="ts">
import { computeReadingProgress } from '~~/shared/utils/related-posts'
import { estimateRemainingMinutes, formatRemainingReadingLabel } from '~/utils/archiveInsights'

const props = defineProps<{
	readingMinutes?: number
}>()

const progress = ref(0)
const hasMounted = ref(false)

const progressPct = computed(() => Math.round(progress.value * 100))
const remainingMinutes = computed(() =>
	props.readingMinutes && props.readingMinutes > 0
		? estimateRemainingMinutes(props.readingMinutes, progressPct.value)
		: 0,
)
const remainingLabel = computed(() =>
	props.readingMinutes && props.readingMinutes > 0
		? formatRemainingReadingLabel(props.readingMinutes, progressPct.value)
		: '',
)
const showRemainingPill = computed(() =>
	hasMounted.value && Boolean(remainingLabel.value) && progress.value > 0.02,
)
const remainingState = computed(() => (remainingMinutes.value === 0 ? 'done' : 'reading'))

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
	hasMounted.value = true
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
	<div class="reading-progress-track">
		<div
			class="reading-progress-bar"
			:style="{ transform: `scaleX(${progress})` }"
		/>
	</div>
	<div
		v-if="showRemainingPill"
		class="reading-progress-pill"
		:class="{ 'is-done': remainingState === 'done' }"
		data-reading-remaining
		:data-reading-remaining-state="remainingState"
	>
		<span class="reading-progress-pill-pct">{{ progressPct }}%</span>
		<span class="reading-progress-pill-sep">·</span>
		<span>{{ remainingLabel }}</span>
	</div>
</div>
</template>

<style lang="scss" scoped>
.reading-progress {
	position: fixed;
	inset-block-start: 0;
	inset-inline: 0;
	z-index: calc(var(--z-index-popover) + 10);
	height: 3px;
	pointer-events: none;
}

.reading-progress-track {
	contain: layout style paint;
	width: 100%;
	height: 3px;
}

.reading-progress-bar {
	width: 100%;
	height: 100%;
	background: linear-gradient(90deg, var(--c-primary), var(--c-accent));
	transform-origin: var(--start) center;
	transition: transform 0.08s linear;
	will-change: transform;
}

.reading-progress-pill {
	position: fixed;
	inset-block-start: 0.6rem;
	inset-inline-end: 0.75rem;
	display: inline-flex;
	align-items: center;
	gap: 0.3rem;
	padding: 0.2rem 0.62rem;
	border: 1px solid var(--c-border);
	border-radius: 999px;
	background-color: var(--ld-bg-card);
	box-shadow: 0 2px 10px var(--ld-shadow);
	backdrop-filter: blur(8px);
	font-size: 0.74rem;
	font-variant-numeric: tabular-nums;
	line-height: 1.3;
	color: var(--c-text-2);
	white-space: nowrap;
	pointer-events: none;

	&.is-done {
		border-color: var(--c-primary);
		color: var(--c-primary);
	}

	@media (max-width: $breakpoint-mobile) {
		inset-block-start: 0.45rem;
		inset-inline-end: 0.5rem;
		padding: 0.16rem 0.5rem;
		font-size: 0.7rem;
	}
}

.reading-progress-pill-pct {
	font-weight: 600;
	color: var(--c-primary);
}

.reading-progress-pill-sep {
	opacity: 0.55;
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
