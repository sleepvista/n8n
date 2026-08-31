import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { formatResult } from './format';
import { lintWorkflow } from './lint';
import { RULE_IDS } from './rules';
import type { LintOptions, LintResult, RuleSetting } from './types';

const USAGE = `Usage: n8n-workflow-lint [options] <file-or-directory...>

Static analysis for n8n workflow JSON. Directories are searched for .json files.

Options:
  --json                 Emit machine-readable JSON instead of text
  --quiet                Report errors only, hiding warnings
  --max-warnings <n>     Exit non-zero when more than n warnings are found
  --rule <id>=<setting>  Override a rule: error, warning or off (repeatable)
  --no-color             Disable coloured output
  -h, --help             Show this message

Rules:
${[...RULE_IDS]
	.sort()
	.map((id) => `  ${id}`)
	.join('\n')}

Exit codes: 0 clean, 1 problems found, 2 bad usage or unreadable input.`;

interface CliOptions {
	json: boolean;
	quiet: boolean;
	color: boolean;
	maxWarnings: number;
	lint: LintOptions;
	paths: string[];
}

class UsageError extends Error {}

function parseArgs(argv: string[]): CliOptions {
	const options: CliOptions = {
		json: false,
		quiet: false,
		color: process.stdout.isTTY,
		maxWarnings: Number.POSITIVE_INFINITY,
		lint: { rules: {} },
		paths: [],
	};

	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i];

		switch (arg) {
			case '--json':
				options.json = true;
				break;
			case '--quiet':
				options.quiet = true;
				break;
			case '--no-color':
				options.color = false;
				break;
			case '--max-warnings': {
				const value = Number(argv[++i]);
				if (!Number.isInteger(value) || value < 0) {
					throw new UsageError('--max-warnings expects a non-negative integer');
				}
				options.maxWarnings = value;
				break;
			}
			case '--rule': {
				const value = argv[++i];
				const separator = value?.indexOf('=') ?? -1;
				if (value === undefined || separator === -1) {
					throw new UsageError('--rule expects <id>=<error|warning|off>');
				}
				const id = value.slice(0, separator);
				const setting = value.slice(separator + 1);
				if (setting !== 'error' && setting !== 'warning' && setting !== 'off') {
					throw new UsageError(`Invalid setting "${setting}" for rule "${id}"`);
				}
				(options.lint.rules as Record<string, RuleSetting>)[id] = setting;
				break;
			}
			default:
				if (arg.startsWith('-')) throw new UsageError(`Unknown option "${arg}"`);
				options.paths.push(arg);
		}
	}

	if (options.paths.length === 0) throw new UsageError('No input files given');
	return options;
}

/** Expands directories to the .json files inside them, recursively. */
function collectFiles(target: string): string[] {
	const stats = statSync(target);
	if (!stats.isDirectory()) return [target];

	return readdirSync(target, { withFileTypes: true }).flatMap((entry) => {
		const child = join(target, entry.name);
		if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : collectFiles(child);
		return entry.name.endsWith('.json') ? [child] : [];
	});
}

function withoutWarnings(result: LintResult): LintResult {
	const messages = result.messages.filter((message) => message.severity === 'error');
	return { messages, errorCount: result.errorCount, warningCount: 0 };
}

/** Runs the CLI over `argv` and returns the process exit code. */
export function run(argv: string[]): number {
	if (argv.length === 0) {
		process.stderr.write(`${USAGE}\n`);
		return 2;
	}

	if (argv.includes('-h') || argv.includes('--help')) {
		process.stdout.write(`${USAGE}\n`);
		return 0;
	}

	let options: CliOptions;
	try {
		options = parseArgs(argv);
	} catch (error) {
		if (!(error instanceof UsageError)) throw error;
		process.stderr.write(`${error.message}\n\n${USAGE}\n`);
		return 2;
	}

	let files: string[];
	try {
		files = options.paths.flatMap(collectFiles);
	} catch (error) {
		process.stderr.write(`${(error as Error).message}\n`);
		return 2;
	}

	const reports: Array<{ file: string; result: LintResult }> = [];
	let errorCount = 0;
	let warningCount = 0;

	for (const file of files) {
		let workflow: unknown;
		try {
			workflow = JSON.parse(readFileSync(file, 'utf8'));
		} catch (error) {
			process.stderr.write(`${file}: could not read as JSON (${(error as Error).message})\n`);
			return 2;
		}

		let result: LintResult;
		try {
			result = lintWorkflow(workflow as never, options.lint);
		} catch (error) {
			process.stderr.write(`${(error as Error).message}\n`);
			return 2;
		}

		errorCount += result.errorCount;
		warningCount += result.warningCount;
		reports.push({ file, result: options.quiet ? withoutWarnings(result) : result });
	}

	if (options.json) {
		process.stdout.write(`${JSON.stringify({ reports, errorCount, warningCount }, null, 2)}\n`);
	} else {
		const rendered = reports
			.map(({ file, result }) => formatResult(result, file, { color: options.color }))
			.join('\n\n');
		process.stdout.write(`${rendered}\n`);
	}

	if (errorCount > 0) return 1;
	return warningCount > options.maxWarnings ? 1 : 0;
}
