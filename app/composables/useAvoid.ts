import type { UseElementBoundingReturn } from '@vueuse/core'
import type { EffectScope } from 'vue'
import { effectScope, onScopeDispose } from 'vue'

export type AvoidTarget = Ref<HTMLElement | null | undefined>

interface ScopedTargetBounds {
	scope: EffectScope
	bounds: UseElementBoundingReturn
}

export function useAvoidTransform(
	originRef: AvoidTarget,
	targets: Ref<AvoidTarget[]>,
) {
	const { height: windowHeight, width: windowWidth } = useWindowSize()
	const targetBounds = shallowRef(new Map<AvoidTarget, ScopedTargetBounds>())
	const originRect = shallowRef({ top: 0, bottom: 0, left: 0, right: 0 })

	function updateOriginPosition() {
		const origin = originRef.value
		if (!origin)
			return
		const style = getComputedStyle(origin)
		const bottom = Number.parseFloat(style.bottom) || 0
		const right = Number.parseFloat(style.insetInlineEnd || style.right) || 0
		originRect.value = {
			top: windowHeight.value - bottom - origin.offsetHeight,
			bottom: windowHeight.value - bottom,
			left: windowWidth.value - right - origin.offsetWidth,
			right: windowWidth.value - right,
		}
	}

	watch([windowHeight, windowWidth], updateOriginPosition)
	onMounted(updateOriginPosition)

	watchImmediate(targets, (list) => {
		const prevMap = targetBounds.value
		const newMap = new Map<AvoidTarget, ScopedTargetBounds>()
		for (const target of list) {
			if (!target.value)
				continue
			const existing = prevMap.get(target)
			if (existing) {
				newMap.set(target, existing)
			}
			else {
				const scope = effectScope(true)
				const bounds = scope.run(() => useElementBounding(target))!
				newMap.set(target, { scope, bounds })
			}
		}
		for (const [target, entry] of prevMap) {
			if (!newMap.has(target))
				entry.scope.stop()
		}
		targetBounds.value = newMap
	}, { deep: true })

	onScopeDispose(() => {
		for (const entry of targetBounds.value.values())
			entry.scope.stop()
		targetBounds.value = new Map()
	})

	const transform = computed(() => {
		if (!originRef.value)
			return ''
		const { bottom: originBottom, left: originLeft, right: originRight, top: originTop } = originRect.value

		const shifts = Array.from(targetBounds.value.values())
			.map(entry => entry.bounds)
			.filter(({ top, bottom, left, right }) => {
				const hasHOverlap = originLeft < right.value && originRight > left.value
				const hasVOverlap = top.value < originBottom && bottom.value > originTop
				return hasHOverlap && hasVOverlap
			})
			.map(({ top }) => originBottom - top.value)

		const maxShift = Math.max(...shifts)
		return maxShift > 0 ? `translateY(-${maxShift + 16}px)` : ''
	})

	return {
		transform,
	}
}

export function useAvoidTarget(
	targetRef: AvoidTarget,
	active?: MaybeRefOrGetter<boolean>,
) {
	const layoutStore = useLayoutStore()

	function add() {
		if (!layoutStore.avoidTargets.includes(targetRef))
			layoutStore.avoidTargets.push(targetRef)
	}

	function remove() {
		const idx = layoutStore.avoidTargets.indexOf(targetRef)
		if (idx > -1)
			layoutStore.avoidTargets.splice(idx, 1)
	}

	watchImmediate([toRef(active), targetRef], ([isActive]) => {
		if (isActive ?? true)
			add()
		else
			remove()
	})

	onUnmounted(remove)
}
