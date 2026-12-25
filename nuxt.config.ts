import { resolve } from 'node:path'
import { arch, env, version as nodeVersion, platform } from 'node:process'
import { pathToFileURL } from 'node:url'
import { name as ciName, CLOUDFLARE_PAGES, GITHUB_ACTIONS, NETLIFY } from 'ci-info'
import { mapValues } from 'es-toolkit/object'
import { pascalCase } from 'es-toolkit/string'
import blogConfig from './blog.config'
import packageJson from './package.json'
import redirectList from './redirects.json'
import { findLatestPublishedDate } from './scripts/framework/sitemap-lastmod'
import { resolveShareImageUrl } from './shared/utils/share-image'

const latestPostDate = findLatestPublishedDate(resolve('./content/posts'))

function pluginPath(path: string) {
	return pathToFileURL(resolve(`./remark-plugins/${path}.ts`)).href
}

// 此处配置无需修改
export default defineNuxtConfig({
	app: {
		head: {
			meta: [
				{ name: 'author', content: [blogConfig.author.name, blogConfig.author.email].filter(Boolean).join(', ') },
				{ name: 'color-scheme', content: 'light' },
				// 站点默认分享图；首页与文章页会按页面覆盖
				{ property: 'og:image', content: resolveShareImageUrl(undefined, blogConfig.url) },
				{ name: 'twitter:image', content: resolveShareImageUrl(undefined, blogConfig.url) },
				// 此处为元数据的生成器标识，不建议修改
				{ 'name': 'generator', 'content': `${pascalCase(packageJson.name)} ${packageJson.version}`, 'data-github-repo': packageJson.homepage },
				{ name: 'mobile-web-app-capable', content: 'yes' },
			],
			link: [
				{ rel: 'icon', href: blogConfig.favicon },
				{ rel: 'alternate', type: 'application/atom+xml', href: '/atom.xml' },
				{ rel: 'alternate', type: 'application/feed+json', title: `${blogConfig.title} (JSON Feed)`, href: '/feed.json' },
				// 站点背景图为 LCP 元素，但由 CSS 引入导致发现过晚，此处提前声明
				// 壁纸带 6px 模糊且阅读面板 90%+ 不透明，无需原图（2560px/274KB）：桌面 1280px、移动端 640px，
				// 与 color.scss 的 --site-bg-image 断点（$breakpoint-mobile = 768px）保持一致。
				{ rel: 'preload', as: 'image', href: '/assets/bg/yuki-1280.webp', media: 'not all and (max-width: 768px)', fetchpriority: 'high' },
				{ rel: 'preload', as: 'image', href: '/assets/bg/yuki-640.webp', media: '(max-width: 768px)', fetchpriority: 'high' },
				{ rel: 'preload', as: 'font', type: 'font/woff2', href: '/fonts/InterVariable-latin.woff2', crossorigin: 'anonymous' },
				// InterVariable 与 JetBrains Mono 已在 font.scss 自托管拉丁可变子集（/fonts/*）；
				// KaTeX 与 Noto Serif SC 仅在文章包含数学公式或 type: story 时于 [...slug].vue 按需注入。
				// 抖音美好体 "DOUYINSANSBOLD-GB"（中文标题按 unicode-range 分片）
				{ rel: 'stylesheet', href: 'https://fonts.bytedance.com/dfd/api/v1/css?family=DOUYINSANSBOLD-GB&display=swap', media: 'print', onload: 'this.media="all"' },
			],
			templateParams: {
				separator: '|',
			},
			titleTemplate: `%s %separator ${blogConfig.title}`,
			script: blogConfig.scripts,
		},
		rootAttrs: {
			id: 'blog-root',
		},
	},

	compatibilityDate: '2024-08-03',

	components: [
		{ path: '~/components/partial', prefix: 'Z' },
		'~/components',
	],

	css: [
		'@/assets/css/animation.scss',
		'@/assets/css/article.scss',
		'@/assets/css/color.scss',
		'@/assets/css/font.scss',
		'@/assets/css/main.scss',
		'@/assets/css/reusable.scss',
	],

	// @keep-sorted
	experimental: {
		extractAsyncDataHandlers: true,
		typescriptPlugin: true,
	},

	features: {
		inlineStyles: false,
	},

	nitro: {
		devProxy: {
			'/api/probes': { target: 'http://127.0.0.1:8787', changeOrigin: true },
		},
		prerender: {
			// 修复部分平台会在文章路径后添加 `/`，导致闪现 404 错误
			// https://github.com/nuxt/content/issues/2378
			autoSubfolderIndex: CLOUDFLARE_PAGES || GITHUB_ACTIONS || NETLIFY ? false : undefined,
		},
	},

	// @keep-sorted
	routeRules: {
		...mapValues(redirectList, to => ({ redirect: { to, statusCode: 308 as const } })),
		'/api/search.json': { prerender: true, headers: { 'Content-Type': 'application/json; charset=utf-8', 'X-Robots-Tag': 'noindex, nofollow' } },
		'/api/stats': { prerender: true, headers: { 'Content-Type': 'application/json; charset=utf-8', 'X-Robots-Tag': 'noindex, nofollow' } },
		'/atom.xml': { prerender: true, headers: { 'Content-Type': 'application/atom+xml; charset=utf-8' } },
		'/favicon.ico': { redirect: { to: blogConfig.favicon } },
		'/feed.json': { prerender: true, headers: { 'Content-Type': 'application/feed+json; charset=utf-8' } },
		'/search-index.json': { prerender: true, headers: { 'Content-Type': 'application/json; charset=utf-8', 'X-Robots-Tag': 'noindex, nofollow' } },
		'/zhilu.opml': { prerender: true, headers: { 'Content-Type': 'text/x-opml; charset=utf-8' } },
	},

	runtimeConfig: {
		// @keep-sorted
		public: {
			arch,
			buildTime: new Date().toISOString(),
			// EdgeOne 检测暂时不可用
			ci: env.TENCENTCLOUD_RUNENV === 'SCF' ? 'EdgeOne' : ciName || '',
			nodeVersion,
			platform,
		},
	},

	/** 在生产环境启用 sourcemap */
	// sourcemap: true,

	typescript: {
		nodeTsConfig: {
			// @keep-sorted
			include: [
				'../remark-plugins/**/*.ts',
				'../scripts/**/*.ts',
			],
		},
	},

	vite: {
		build: {
			// 全站 CSS 合并为单个长缓存 immutable 样式表，将首页与文章页的阻塞 CSS 请求从 11 个降为 1 个
			cssCodeSplit: false,
		},
		css: {
			preprocessorOptions: {
				scss: {
					additionalData: '@use "@/assets/css/_variable.scss" as *;',
				},
			},
		},
		define: {
			/** 在生产环境启用 Vue DevTools */
			// __VUE_PROD_DEVTOOLS__: 'true',
			/** 在生产环境启用 Vue 水合不匹配详情 */
			// __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'true',
		},
		optimizeDeps: {
			// @keep-sorted
			include: ['@shikijs/colorized-brackets', '@shikijs/transformers', '@unhead/schema-org/vue', '@vue/devtools-core', '@vue/devtools-kit', 'embla-carousel-autoplay', 'embla-carousel-vue', 'embla-carousel-wheel-gestures', 'es-toolkit/array', 'es-toolkit/math', 'es-toolkit/object', 'es-toolkit/promise', 'es-toolkit/string', 'minisearch', 'plain-shiki', 'shiki/themes/catppuccin-latte.mjs', 'vue-tippy'],
		},
		server: {
			allowedHosts: true,
		},
	},

	// @keep-sorted
	modules: [
		'@bikariya/image-viewer',
		'@bikariya/modals',
		'@bikariya/shiki',
		'@nuxt/a11y',
		'@nuxt/content',
		'@nuxt/hints',
		'@nuxt/icon',
		'@nuxt/image',
		'@nuxtjs/seo',
		'@pinia/nuxt',
		'@vueuse/nuxt',
		'nuxt-llms',
		'unplugin-yaml/nuxt',
	],

	content: {
		build: {
			markdown: {
				highlight: false,
				// @keep-sorted
				remarkPlugins: {
					[pluginPath('remark-music')]: {},
					'remark-math': {},
					'remark-reading-time': {},
				},
				// @keep-sorted
				rehypePlugins: {
					[pluginPath('rehype-meta-slots')]: {},
					'rehype-katex': {},
				},
				toc: { depth: 4, searchDepth: 4 },
			},
		},
		experimental: {
			sqliteConnector: 'native',
		},
	},

	hooks: {
		'ready': () => {
			console.info(`
================================
${pascalCase(packageJson.name)} ${packageJson.version}
${packageJson.homepage}
================================
`)
		},
		'components:extend': (components) => {
			// BlogHeader 已在侧栏静态引入，同步全局注册以支持 MDC `:blog-header` 且避免 Vite 静/动态混引告警
			const header = components.find(c => c.pascalName === 'BlogHeader')
			if (header)
				header.global = 'sync'
		},
		'content:file:afterParse': (ctx) => {
			const { permalink, path } = ctx.content as Record<string, string | undefined>
			// 优先使用自定义链接（permalink/abbrlink），其次隐藏基于文件路由的 URL 中的 /posts 前缀
			if (permalink)
				ctx.content.path = permalink
			else if (blogConfig.article.hidePostPrefix && path?.startsWith('/posts/'))
				ctx.content.path = path.slice('/posts'.length)
		},
	},

	icon: {
		fallbackToApi: false,
		customCollections: [
			{ prefix: 'zi', dir: './app/assets/icons' },
		],
		clientBundle: {
			scan: {
				globInclude: ['**\/*.{vue,jsx,tsx,ts,md,mdc,mdx}'],
			},
		},
	},

	image: {
		// 尽量以这些密度点对点显示
		densities: [1, 1.5, 2],
		format: ['avif', 'webp'],
		// Neylify 下 netlify 处理器无法显示站外图片，ipx 处理器无法显示站内图片，需彻底禁用
		// https://github.com/nuxt/image/issues/1353
		provider: NETLIFY ? 'none' : undefined,
	},

	linkChecker: {
		// @keep-sorted
		skipInspections: [
			'no-baseless',
			'no-non-ascii-chars',
			// 历史已发布文章含下划线（10002-ide_init_config_win / 10003-terminal_better_macos），
			// 为保持外链与 Giscus 讨论映射稳定不改路径
			'no-underscores',
			'no-uppercase-chars',
		],
	},

	llms: {
		domain: blogConfig.url,
		title: blogConfig.title,
		description: blogConfig.description,
		contentRawMarkdown: false,
		sections: [
			{
				title: 'Site',
				links: [
					{ title: 'Home', href: blogConfig.url, description: blogConfig.description },
					{ title: 'Archive', href: new URL('/archive', blogConfig.url).href, description: 'Chronological archive of all published posts' },
					{ title: 'Tags', href: new URL('/tags', blogConfig.url).href, description: 'Interactive tag knowledge explorer with local reading coverage' },
					{ title: 'Atom Feed', href: new URL('/atom.xml', blogConfig.url).href, description: 'Atom 1.0 syndication feed' },
					{ title: 'JSON Feed', href: new URL('/feed.json', blogConfig.url).href, description: 'JSON Feed 1.1 syndication feed' },
					{ title: 'Sitemap', href: new URL('/sitemap.xml', blogConfig.url).href, description: 'XML sitemap of indexable pages' },
				],
			},
			{
				title: 'Content',
				contentCollection: 'content',
				contentFilters: [
					{ field: 'extension', operator: '=', value: 'md' },
					{ field: 'hidden', operator: '=', value: false },
					{ field: 'draft', operator: '=', value: false },
				],
			},
		],
	},

	ogImage: {
		enabled: false,
	},

	robots: {
		disableNuxtContentIntegration: true,
		disallow: blogConfig.article.robotsNotIndex,
	},

	schemaOrg: {
		identity: {
			type: 'Person',
			name: blogConfig.author.name,
			url: blogConfig.author.homepage,
			image: resolveShareImageUrl(undefined, blogConfig.url),
		},
	},

	site: {
		name: blogConfig.title,
		url: blogConfig.url,
		defaultLocale: blogConfig.language,
	},

	sitemap: {
		// 页面图片 URL 已在 HTML 中实体转义，自动抓取会被二次转义为 &amp;amp; 且混入第三方 favicon。
		discoverImages: false,
		urls: latestPostDate
			? [
					{ loc: '/', lastmod: latestPostDate },
					{ loc: '/archive', lastmod: latestPostDate },
					{ loc: '/tags', lastmod: latestPostDate },
				]
			: [],
	},
})
