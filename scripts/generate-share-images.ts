/**
 * 生成社交分享图（og:image / twitter:image / Article JSON-LD image）。
 *
 * 文章封面通常是 1~3MB 的 PNG，直接作为 og:image 会让微信/QQ/X/Slack 的抓取变慢甚至失败。
 * 此脚本把 public/assets/cover/* 转成 1200×630 的 JPEG（通常 10~70KB），输出到 public/assets/share/。
 * 新增封面后运行 `pnpm share-images`，并提交生成的文件；tests/unit/share-image.test.ts 会校验遗漏。
 */
import { mkdir, readdir } from 'node:fs/promises'
import { extname, join, parse } from 'node:path'
import sharp from 'sharp'
import { SHARE_IMAGE_DEFAULT_NAME, SHARE_IMAGE_HEIGHT, SHARE_IMAGE_WIDTH } from '../shared/utils/share-image'

const coverDir = 'public/assets/cover'
const outDir = 'public/assets/share'
const defaultSource = 'public/assets/Yuki.webp'
const coverExtensions = new Set(['.png', '.jpg', '.jpeg', '.webp'])

async function render(source: string, target: string, position?: string | number, quality = 82) {
	const info = await sharp(source)
		.flatten({ background: '#ffffff' })
		.resize(SHARE_IMAGE_WIDTH, SHARE_IMAGE_HEIGHT, { fit: 'cover', position })
		.jpeg({ quality, mozjpeg: true })
		.toFile(target)
	console.info(`${target}  ${(info.size / 1024).toFixed(1)}KB`)
}

await mkdir(outDir, { recursive: true })

for (const file of await readdir(coverDir)) {
	if (!coverExtensions.has(extname(file).toLowerCase()))
		continue
	await render(join(coverDir, file), join(outDir, `${parse(file).name}.jpg`))
}

// 站点默认分享图：壁纸按画面主体（人物）裁切；画面细节密集，降低质量以保持 <100KB
await render(defaultSource, join(outDir, `${SHARE_IMAGE_DEFAULT_NAME}.jpg`), sharp.strategy.attention, 70)
