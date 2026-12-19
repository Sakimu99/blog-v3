import { defineConfig } from '#shiki/config'

export default defineConfig({
	// 站点固定为亮色主题，避免构建和客户端加载未使用的暗色代码高亮主题。
	// 高亮转换器选项已拆至 app/shiki/options.ts 按需懒加载，不在此处引入。
	themes: {
		light: () => import('shiki/themes/catppuccin-latte.mjs'),
	},
})
