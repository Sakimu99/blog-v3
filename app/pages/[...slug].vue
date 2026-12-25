<script setup lang="ts">
import { hasKatexContent, isContentHidden } from '~~/shared/utils/content'
import { resolveShareImageUrl } from '~~/shared/utils/share-image'
import { toInstantString } from '~~/shared/utils/time'
import { resolveArticleReadingMinutes } from '~/utils/readingDigest'

const route = useRoute()

const layoutStore = useLayoutStore()
const contentStore = useContentStore()
const { toc, meta } = storeToRefs(contentStore)
const finishContentLoad = contentStore.beginContentLoad()
layoutStore.setAside(['toc'])

let post: Ref<Awaited<ReturnType<ReturnType<typeof queryCollection<'content'>>['first']>> | undefined>
try {
	const result = await useAsyncData(
		route.path,
		() => queryCollection('content').path(route.path).first(),
	)
	post = result.data

	if (post.value && isContentHidden(post.value.hidden, post.value.draft)) {
		post.value = null
		toc.value = undefined
		meta.value = undefined
	}
	else {
		toc.value = post.value?.body.toc
		meta.value = post.value?.meta
	}
}
finally {
	finishContentLoad()
}

const excerpt = computed(() => post.value?.description || '')
const articleReadingMinutes = computed(() =>
	post.value ? resolveArticleReadingMinutes(post.value) : 0,
)

function setTocAndMeta() {
	toc.value = post.value?.body.toc
	meta.value = post.value?.meta
}

if (post.value) {
	const appConfig = useAppConfig()
	// 封面原图常达 1MB+，分享卡片/结构化数据使用预生成的 1200×630 JPEG
	const shareImage = resolveShareImageUrl(post.value.image, appConfig.url)
	const publishedIso = post.value.date ? toInstantString(post.value.date) : undefined
	const modifiedIso = (post.value.updated || post.value.date) ? toInstantString(post.value.updated || post.value.date!) : undefined
	useSeoMeta({
		title: post.value.title,
		ogType: 'article',
		ogImage: shareImage,
		twitterImage: shareImage,
		description: post.value.description,
		articlePublishedTime: publishedIso,
		articleModifiedTime: modifiedIso,
		articleAuthor: [post.value.author || appConfig.author.name],
		articleSection: post.value.categories?.[0],
		articleTag: post.value.tags,
	})

	// 仅在文章实际包含 KaTeX 公式或使用 story 字体主题时加载对应外部样式，避免全站白白请求
	const extraLinks: Array<Record<string, string>> = []
	if (hasKatexContent(post.value.body)) {
		extraLinks.push({
			rel: 'stylesheet',
			href: 'https://lib.baomitu.com/KaTeX/0.16.9/katex.min.css',
			media: 'print',
			onload: 'this.media="all"',
		})
	}
	if (post.value.type === 'story') {
		extraLinks.push(
			{ rel: 'preconnect', href: 'https://fonts.gstatic.cn', crossorigin: '' },
			{
				rel: 'stylesheet',
				href: 'https://fonts.googleapis.cn/css2?family=Noto+Serif+SC:wght@200..900&display=swap',
				media: 'print',
				onload: 'this.media="all"',
			},
		)
	}
	if (extraLinks.length)
		useHead({ link: extraLinks })

	// 文章页此前仅有 @nuxtjs/seo 默认的 WebSite/WebPage，缺少 Article，
	// 搜索引擎无法识别发布时间、作者与正文实体，拿不到富摘要。
	// 结构化数据要求绝对 URL，而 frontmatter 的 image 两种写法都有
	// （assets/... 与 /assets/...），schema-org 不会代为补全，需在此归一化。
	useSchemaOrg([
		defineArticle({
			'@type': 'BlogPosting',
			'headline': post.value.title,
			'description': post.value.description,
			'image': shareImage,
			'datePublished': publishedIso,
			'dateModified': modifiedIso,
			'wordCount': post.value.readingTime?.words,
			'author': { name: post.value.author || appConfig.author.name, url: appConfig.author.homepage },
			'keywords': post.value.tags,
			'articleSection': post.value.categories,
		}),
	])

	layoutStore.setAside(post.value.meta?.aside as WidgetName[] | undefined)
}
else {
	const event = useRequestEvent()
	event && setResponseStatus(event, 404)
	route.meta.title = '404'
	useSeoMeta({
		title: '404 页面未找到',
		robots: 'noindex, nofollow',
	})
	layoutStore.setAside(['blog-log'])
}

if (import.meta.dev) {
	watchEffect(() => {
		setTocAndMeta()
		layoutStore.setAside(post.value?.meta?.aside as WidgetName[] | undefined)
	})
}
</script>

<template>
<template v-if="post">
	<PostReadingProgress :reading-minutes="articleReadingMinutes" />
	<div class="post-reading reading-card">
		<PostHeader v-bind="post" />
		<PostArticleActions
			:title="post.title"
			:description="post.description"
			:path="post.path"
			:date="post.date"
			:author="post.author"
			:reading-minutes="articleReadingMinutes"
			:tags="post.tags"
			:categories="post.categories"
			:toc-links="post.body.toc?.links"
		/>
		<PostExcerpt v-if="excerpt" :excerpt />
		<!-- 使用 float-in 动画会导致搜索跳转不准确 -->
		<ContentRenderer
			class="article"
			:class="getPostTypeClassName(post?.type, { prefix: 'md' })"
			:value="post"
			tag="article"
		/>
	</div>

	<PostFooter v-bind="post" />
	<PostCategoryProgression v-if="post.path" :current-path="post.path" />
	<PostRelatedPosts :current-path="post.path" :categories="post.categories" :tags="post.tags" />
	<PostSurround />
	<PostComment />
</template>

<ZError
	v-else
	icon="line-md:document-delete-twotone"
	title="内容为空或页面不存在"
>
	<template #operation>
		<ZButton text="返回主页" to="/" />
		<ZButton text="浏览归档" to="/archive" />
	</template>
</ZError>
</template>

<style lang="scss" scoped>
.post-reading {
	margin: 0.5rem;
	padding: 0.35rem;

	@media (max-width: $breakpoint-mobile) {
		margin: 0;
		padding: 0;
		border: none;
		background: none;
		box-shadow: none;
		backdrop-filter: none;
	}
}
</style>
