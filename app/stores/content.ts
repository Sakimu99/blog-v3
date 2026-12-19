import type { Toc } from '@nuxt/content'

export const useContentStore = defineStore('content', () => {
	const router = useRouter()
	const toc = ref<Toc>()
	const meta = ref()
	// SSR 下 <BlogAside> 与 <NuxtPage> 并行渲染：挂起当前文章加载任务，
	// 供 WidgetToc 在服务端等待 toc/meta 写入后再输出，避免预渲染退化为
	// "暂无目录信息" 并导致客户端 Hydration mismatch。
	let pendingReady: Promise<void> | null = null

	function beginContentLoad() {
		let resolve!: () => void
		const task = new Promise<void>((r) => {
			resolve = r
		})
		pendingReady = task
		return () => {
			resolve()
			if (pendingReady === task)
				pendingReady = null
		}
	}

	async function waitContentReady() {
		await pendingReady
	}

	// 离开 /(.*)* 路由 ([...slug].vue) 时清除文章数据
	router.beforeEach((to, from) => {
		if (to.name !== from.name) {
			toc.value = undefined
			meta.value = undefined
		}
	})

	return {
		toc,
		meta,
		beginContentLoad,
		waitContentReady,
	}
})
