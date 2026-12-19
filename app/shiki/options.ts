import type { BundledLanguage, CodeToHastOptions } from 'shiki'
import { transformerColorizedBrackets } from '@shikijs/colorized-brackets'
import {
	transformerNotationDiff,
	transformerNotationErrorLevel,
	transformerNotationFocus,
	transformerNotationHighlight,
	transformerNotationWordHighlight,
	transformerRenderIndentGuides,
	transformerRenderWhitespace,
} from '@shikijs/transformers'

export type CustomTransformerOptions = Array<
	| 'ignoreColorizedBrackets'
	| 'ignoreRenderWhitespace'
	| 'ignoreRenderIndentGuides'
>

type ShikiOptions = CodeToHastOptions<BundledLanguage, string>

/**
 * 独立于 app/shiki.config.ts，避免 @bikariya/shiki 在应用启动时把
 * @shikijs/vscode-textmate / @shikijs/transformers / @shikijs/colorized-brackets
 * 打入首页入口 bundle；仅在渲染代码块的组件挂载后按需动态导入。
 */
export function getShikiOptions(
	lang: string,
	transformerOptions?: CustomTransformerOptions,
	extraShikiOptions?: Omit<ShikiOptions, 'lang'>,
): ShikiOptions {
	return {
		...useShikiStore().options,
		lang,
		transformers: [
			transformerNotationDiff(),
			transformerNotationHighlight(),
			transformerNotationWordHighlight(),
			transformerNotationFocus(),
			transformerNotationErrorLevel(),
			transformerOptions?.includes('ignoreRenderIndentGuides') || ['ansi', 'log', 'text'].includes(lang)
				? {}
				: transformerRenderIndentGuides(),
			transformerOptions?.includes('ignoreRenderWhitespace') || ['ansi', 'log', 'text'].includes(lang)
				? {}
				: transformerRenderWhitespace(),
			transformerOptions?.includes('ignoreColorizedBrackets')
				? {}
				: transformerColorizedBrackets(),
			{
				root: hast => ({
					type: 'root',
					children: (hast.children[0] as any).children[0].children,
				}),
				line(node, line) {
					node.properties['data-line'] = line
				},
			},
		],
		...extraShikiOptions,
	}
}
