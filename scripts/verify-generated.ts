import { resolve } from 'node:path'
import { exit } from 'node:process'
import { verifyGeneratedOutput } from './framework/verify-generated'

const publicDir = resolve('.output/public')
const errors = verifyGeneratedOutput(publicDir)

if (errors.length > 0) {
	console.error(`verify:generated failed with ${errors.length} error(s):`)
	for (const err of errors)
		console.error(`  - ${err}`)
	exit(1)
}

console.info(`verify:generated passed (${publicDir})`)
