<script setup lang="ts">
import type { NuxtError } from '#app'

const props = defineProps<{
	error: NuxtError & { url?: string }
}>()

const layoutStore = useLayoutStore()
layoutStore.setAside(['blog-log'])

const statusCode = computed(() => props.error.statusCode ?? props.error.status ?? 500)
const isNotFound = computed(() => statusCode.value === 404)
const errorTitle = computed(() => isNotFound.value
	? '404 页面未找到'
	: `[${statusCode.value}] ${props.error.statusMessage || props.error.message || '页面加载异常'}`)
const errorMessage = computed(() => isNotFound.value
	? `访问的路径${props.error.url ? ` ${props.error.url}` : ''} 不存在或已迁移`
	: props.error.url)
// 仅在开发环境展示堆栈，避免生产环境向访客泄露内部实现路径
const debugStack = import.meta.dev ? props.error.stack : undefined

useSeoMeta({
	title: isNotFound.value ? '404 页面未找到' : `错误 ${statusCode.value}`,
	robots: 'noindex, nofollow',
})
</script>

<template>
<BlogSkipToContent />
<NuxtLoadingIndicator />
<NuxtRouteAnnouncer :style="{ position: 'absolute' }" />
<div class="site-scene" aria-hidden="true">
	<div class="site-scene__image" />
	<div class="site-scene__veil" />
</div>
<div id="layout-shell">
	<BlogSidebar />
	<div id="content">
		<main id="main-content" tabindex="-1">
			<div class="app-error">
				<ZError
					:code="debugStack"
					:message="errorMessage"
					:title="errorTitle"
				>
					<template #operation>
						<ZButton text="返回主页" @click="clearError({ redirect: '/' })" />
						<ZButton text="浏览归档" @click="clearError({ redirect: '/archive' })" />
						<ZButton v-if="!isNotFound" text="尝试忽略" @click="clearError()" />
					</template>
				</ZError>
			</div>
			<BlogFooter />
		</main>
		<BlogAside />
	</div>
</div>
<BlogPanel />
<div id="modals-host">
	<BikariyaModals />
</div>
</template>

<style lang="scss" scoped>
.app-error {
	margin: 1rem;
}
</style>
