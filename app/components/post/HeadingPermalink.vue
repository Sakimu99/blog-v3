<script setup lang="ts">
import { buildHeadingPermalink } from '~~/shared/utils/reading-meta'

const props = defineProps<{
	id: string
}>()

const route = useRoute()
const appConfig = useAppConfig()
const copied = ref(false)
let resetTimer: ReturnType<typeof setTimeout> | null = null

function clearResetTimer() {
	if (resetTimer !== null) {
		clearTimeout(resetTimer)
		resetTimer = null
	}
}

function fallbackCopy(text: string): boolean {
	if (typeof document === 'undefined')
		return false
	const textarea = document.createElement('textarea')
	textarea.value = text
	textarea.setAttribute('readonly', '')
	textarea.style.position = 'fixed'
	textarea.style.opacity = '0'
	textarea.style.pointerEvents = 'none'
	document.body.appendChild(textarea)
	try {
		textarea.select()
		return typeof document.execCommand === 'function' && Boolean(document.execCommand('copy'))
	}
	catch {
		return false
	}
	finally {
		textarea.remove()
	}
}

async function copyPermalink() {
	const origin = typeof window !== 'undefined' && window.location?.origin
		? window.location.origin
		: appConfig.url
	const permalink = buildHeadingPermalink(origin, route.path, props.id)
	if (!permalink)
		return

	let ok = false
	if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
		try {
			await navigator.clipboard.writeText(permalink)
			ok = true
		}
		catch {
			ok = fallbackCopy(permalink)
		}
	}
	else {
		ok = fallbackCopy(permalink)
	}

	if (!ok)
		return

	copied.value = true
	clearResetTimer()
	resetTimer = setTimeout(() => {
		copied.value = false
		resetTimer = null
	}, 1800)
}

onBeforeUnmount(() => {
	clearResetTimer()
})
</script>

<template>
<button
	type="button"
	class="heading-copy-btn"
	:class="{ 'is-copied': copied }"
	:aria-label="copied ? '已复制本节链接' : '复制本节链接'"
	:title="copied ? '已复制本节链接' : '复制本节链接'"
	@click="copyPermalink"
>
	<Icon :name="copied ? 'tabler:check' : 'tabler:link'" aria-hidden="true" />
	<span class="sr-only" role="status" aria-live="polite">{{ copied ? '已复制本节链接' : '' }}</span>
</button>
</template>

<style lang="scss" scoped>
.heading-copy-btn {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	width: 1.5rem;
	height: 1.5rem;
	margin-inline-start: 0.4rem;
	border-radius: 0.35rem;
	opacity: 0.45;
	color: var(--c-text-2);
	vertical-align: middle;
	transition: opacity 0.15s, color 0.15s, background-color 0.15s;

	&:hover,
	&:focus-visible,
	&.is-copied {
		opacity: 1;
		background-color: var(--c-primary-soft);
		color: var(--c-primary);
	}

	:where(h2, h3):hover > &,
	:where(h2, h3):focus-within > & {
		opacity: 0.9;
	}

	@media (max-width: $breakpoint-mobile) {
		opacity: 0.8;
	}
}

.sr-only {
	position: absolute;
	overflow: hidden;
	width: 1px;
	height: 1px;
	margin: -1px;
	padding: 0;
	border: 0;
	white-space: nowrap;
	clip-path: inset(50%);
}

@media (prefers-reduced-motion: reduce) {
	.heading-copy-btn {
		transition: none;
	}
}

@media print {
	.heading-copy-btn {
		display: none;
	}
}
</style>
