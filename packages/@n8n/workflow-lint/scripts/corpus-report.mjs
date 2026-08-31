#!/usr/bin/env node
/**
 * Lints every workflow JSON committed to this monorepo and prints a per-rule
 * tally, so a rule change can be judged against ~1000 real workflows instead of
 * unit tests alone. A count that jumps is the signal to go read examples.
 *
 *   node scripts/corpus-report.mjs                  # tally only
 *   node scripts/corpus-report.mjs non-ancestor-reference   # plus every finding
 *
 * Requires `pnpm build` first.
 */
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repoPackages = resolve(packageRoot, '../../../packages');
const { lintWorkflow } = await import(resolve(packageRoot, 'dist/index.js'));

const detail = process.argv[2];

const files = execSync(
	`grep -rl '"connections"' --include=*.json ${repoPackages} | grep -v node_modules`,
	{ encoding: 'utf8', maxBuffer: 1 << 28 },
)
	.trim()
	.split('\n');

const tally = new Map();
let linted = 0;
let skipped = 0;

for (const file of files) {
	let workflow;
	try {
		workflow = JSON.parse(readFileSync(file, 'utf8'));
	} catch {
		skipped++;
		continue;
	}

	// Plenty of JSON in the repo mentions "connections" without being a workflow.
	if (!workflow || !Array.isArray(workflow.nodes) || typeof workflow.connections !== 'object') {
		skipped++;
		continue;
	}

	linted++;
	for (const message of lintWorkflow(workflow).messages) {
		tally.set(message.ruleId, (tally.get(message.ruleId) ?? 0) + 1);
		if (message.ruleId === detail) {
			const where = message.path ? `${message.nodeName} > ${message.path}` : message.nodeName;
			console.log(`${file.replace(`${repoPackages}/`, '')}\n   [${where}] ${message.message}\n`);
		}
	}
}

console.log(`linted ${linted} workflows, skipped ${skipped}\n`);
for (const [ruleId, count] of [...tally].sort((a, b) => b[1] - a[1])) {
	console.log(`${String(count).padStart(5)}  ${ruleId}`);
}
