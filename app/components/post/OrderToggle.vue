<script setup lang="ts">
import type { ArticleOrderType } from '~/types/article'

const props = defineProps<{
	// 强制允许或禁止升序
	enableAscending?: boolean
	disableAscending?: boolean
	categories?: (string | undefined)[]
	secretDelay?: string
}>()

const appConfig = useAppConfig()
const orderMap = computed(() => appConfig.article.order)
// 配置文件中允许升序时，且未明确禁用升序时，允许升序
const allowAscending = computed(() => appConfig.pagination.allowAscending ? !props.disableAscending : props.enableAscending)

const category = defineModel<string>('category')
const sortOrder = defineModel<ArticleOrderType>('sortOrder', { default: 'date' })
const isAscending = defineModel<boolean>('isAscending')

function toggleOrder() {
	const orderKeys = Object.keys(orderMap.value) as (ArticleOrderType)[]
	sortOrder.value = orderKeys[(orderKeys.indexOf(sortOrder.value) + 1) % orderKeys.length] || 'date'
}

function toggleDirection() {
	if (!allowAscending.value)
		return
	isAscending.value = !isAscending.value
}
</script>

<template>
<div class="order-toggle" :style="{ '--secret-delay': secretDelay }">
	<slot />

	<ZDropdown trigger="focusin" tabindex="0">
		<button type="button" :disabled="!categories">
			<Icon :name="getCategoryIcon(category)" />
			<span class="order-text">{{ category ?? '全部分类' }}</span>
		</button>

		<template #content="{ hide }">
			<button type="button" :class="{ active: !category }" @click="hide(), category = undefined">
				<Icon :name="getCategoryIcon()" />
				<span>全部分类</span>
			</button>

			<button v-for="item in categories" :key="item" type="button" :class="{ active: item === category }" @click="hide(), category = item">
				<Icon :name="getCategoryIcon(item)" />
				<span>{{ item }}</span>
			</button>
		</template>
	</ZDropdown>

	<span>
		<button v-if="allowAscending" type="button" aria-label="切换排序方向" @click="toggleDirection">
			<Icon name="tabler:sort-descending" class="toggle-direction" :class="{ ascending: isAscending }" />
		</button>

		<button type="button" @click="toggleOrder">
			<Icon v-if="!allowAscending" name="tabler:sort-descending" />
			<span class="order-text">{{ orderMap[sortOrder] || sortOrder }}</span>
		</button>
	</span>
</div>
</template>

<style lang="scss" scoped>
.order-toggle {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 1rem;
	color: var(--c-text-2);

	> span {
		display: inline-flex;
		flex-wrap: wrap;
		gap: 0.35rem;
	}

	:deep(button), :deep(a) {
		max-width: 100%;
		transition: color 0.2s;

		&:hover {
			color: var(--c-primary);
		}
	}

	.toggle-direction {
		display: inline-block;
		margin-inline-end: 0.1em;
		transition: transform 0.2s;

		&.ascending {
			transform: scaleY(-1);
		}
	}

	@media (max-width: $breakpoint-mobile) {
		gap: 0.5rem;

		> span {
			width: 100%;
		}
	}
}

:deep(.secret-container) {
	margin-inline-end: auto;

	@media (max-width: $breakpoint-mobile) {
		flex-basis: 100%;
		order: 3;
		margin-inline-end: 0;
	}
}

.order-text {
	display: inline-block;
	overflow: hidden;
	max-width: 12em;
	vertical-align: bottom;
	white-space: nowrap;
	text-overflow: ellipsis;

	@media (max-width: $breakpoint-mobile) {
		max-width: min(46vw, 10em);
	}
}

.iconify + span {
	margin-inline-start: 0.2em;
}
</style>
