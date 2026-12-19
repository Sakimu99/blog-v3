import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const installedCollections = ['catppuccin', 'line-md', 'ri', 'simple-icons', 'tabler'] as const
const customPrefix = 'zi'
const iconLiteralPattern = /['"`]([a-z][a-z0-9-]*:[a-z0-9-]+)['"`]/g
const knownIconPrefixes = new Set([
	...installedCollections,
	customPrefix,
	'arcticons',
	'devicon',
	'icon-park-solid',
	'material-symbols',
	'ph',
	'uim',
])

function loadInstalledIconSets() {
	const map = new Map<string, Set<string>>()
	for (const name of installedCollections) {
		const raw = JSON.parse(readFileSync(join('node_modules', '@iconify-json', name, 'icons.json'), 'utf8')) as {
			icons: Record<string, unknown>
			aliases?: Record<string, unknown>
		}
		map.set(name, new Set([...Object.keys(raw.icons), ...Object.keys(raw.aliases ?? {})]))
	}
	return map
}

function collectReferencedIcons() {
	const found = new Set<string>()
	const scanFile = (filePath: string) => {
		const content = readFileSync(filePath, 'utf8')
		for (const match of content.matchAll(iconLiteralPattern)) {
			const token = match[1]!
			const prefix = token.split(':')[0]!
			if (knownIconPrefixes.has(prefix))
				found.add(token)
		}
	}
	const walk = (dir: string) => {
		for (const entry of readdirSync(dir, { withFileTypes: true })) {
			const fullPath = join(dir, entry.name)
			if (entry.isDirectory()) {
				walk(fullPath)
			}
			else if (/\.(?:vue|ts)$/.test(entry.name)) {
				scanFile(fullPath)
			}
		}
	}
	walk('app')
	walk('shared')
	scanFile('blog.config.ts')
	return [...found].sort()
}

describe('local icon bundle coverage', () => {
	it('resolves every referenced icon locally without falling back to api.iconify.design', () => {
		const sets = loadInstalledIconSets()
		const customIconsDir = join('app', 'assets', 'icons')
		const customFiles = new Set(
			readdirSync(customIconsDir)
				.filter(f => f.endsWith('.svg'))
				.map(f => f.replace(/\.svg$/, '').replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase()),
		)

		const missing: string[] = []
		for (const icon of collectReferencedIcons()) {
			const [prefix, name] = icon.split(':') as [string, string]
			if (prefix === customPrefix) {
				if (!customFiles.has(name))
					missing.push(icon)
				continue
			}
			const set = sets.get(prefix)
			if (!set || !set.has(name))
				missing.push(icon)
		}

		expect(existsSync(join('node_modules', '@iconify-json', 'tabler', 'icons.json'))).toBe(true)
		expect(missing).toEqual([])
	})
})
