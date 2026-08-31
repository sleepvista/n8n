import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { run } from '../cli';
import type { LintResult } from '../types';
import { expressionNode, node, trigger, workflow } from './fixtures';

let directory: string;
let stdout: string[];
let stderr: string[];

interface CliJsonOutput {
	errorCount: number;
	warningCount: number;
	reports: Array<{ file: string; result: LintResult }>;
}

function parseOutput(text: string): CliJsonOutput {
	try {
		return JSON.parse(text) as CliJsonOutput;
	} catch (error) {
		throw new Error(`CLI did not emit valid JSON: ${(error as Error).message}`);
	}
}

function write(name: string, contents: unknown): string {
	const file = join(directory, name);
	writeFileSync(file, JSON.stringify(contents));
	return file;
}

const clean = () =>
	workflow(
		[trigger(), node('Fetch'), expressionNode('Set', "={{ $('Fetch').item.json.id }}")],
		[
			['Trigger', 'Fetch'],
			['Fetch', 'Set'],
		],
	);

const broken = () =>
	workflow(
		[trigger(), expressionNode('Set', "={{ $('Ghost').item.json.id }}")],
		[['Trigger', 'Set']],
	);

beforeEach(() => {
	directory = mkdtempSync(join(tmpdir(), 'workflow-lint-'));
	stdout = [];
	stderr = [];
	vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
		stdout.push(String(chunk));
		return true;
	});
	vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
		stderr.push(String(chunk));
		return true;
	});
});

afterEach(() => {
	vi.restoreAllMocks();
	rmSync(directory, { recursive: true, force: true });
});

describe('cli', () => {
	it('exits 0 and says so on a clean workflow', () => {
		const code = run([write('clean.json', clean()), '--no-color']);

		expect(code).toBe(0);
		expect(stdout.join('')).toContain('no problems found');
	});

	it('exits 1 and names the rule on a workflow with an error', () => {
		const code = run([write('broken.json', broken()), '--no-color']);

		expect(code).toBe(1);
		expect(stdout.join('')).toContain('broken-node-reference');
	});

	it('emits machine-readable JSON with --json', () => {
		const code = run([write('broken.json', broken()), '--json']);
		const payload = parseOutput(stdout.join(''));

		expect(code).toBe(1);
		expect(payload.errorCount).toBe(1);
		expect(payload.reports[0].result.messages[0].ruleId).toBe('broken-node-reference');
	});

	it('hides warnings with --quiet but still counts them for the exit code', () => {
		const withWarning = workflow([trigger(), node('Island')], []);
		const code = run([write('warn.json', withWarning), '--quiet', '--no-color']);

		expect(code).toBe(0);
		expect(stdout.join('')).not.toContain('unreachable-node');
	});

	it('fails when warnings exceed --max-warnings', () => {
		const withWarning = workflow([trigger(), node('Island')], []);
		const file = write('warn.json', withWarning);

		expect(run([file, '--max-warnings', '1', '--no-color'])).toBe(0);
		expect(run([file, '--max-warnings', '0', '--no-color'])).toBe(1);
	});

	it('applies a --rule override', () => {
		const file = write('broken.json', broken());

		expect(run([file, '--rule', 'broken-node-reference=off', '--no-color'])).toBe(0);
	});

	it('lints every .json file in a directory', () => {
		write('a.json', clean());
		write('b.json', broken());

		expect(run([directory, '--no-color'])).toBe(1);
		expect(stdout.join('')).toContain('a.json');
		expect(stdout.join('')).toContain('b.json');
	});

	it('exits 2 on an unreadable file', () => {
		const file = join(directory, 'bad.json');
		writeFileSync(file, '{ not json');

		expect(run([file])).toBe(2);
		expect(stderr.join('')).toContain('could not read as JSON');
	});

	it('exits 2 on an unknown option and on no input', () => {
		expect(run(['--nope'])).toBe(2);
		expect(run([])).toBe(2);
	});

	it('exits 2 on an invalid rule setting', () => {
		expect(run([write('clean.json', clean()), '--rule', 'broken-node-reference=loud'])).toBe(2);
		expect(stderr.join('')).toContain('Invalid setting');
	});

	it('exits 2 on an unknown rule id rather than silently ignoring it', () => {
		expect(run([write('clean.json', clean()), '--rule', 'no-such-rule=off'])).toBe(2);
		expect(stderr.join('')).toContain('Unknown lint rule');
	});

	it('prints usage for --help', () => {
		expect(run(['--help'])).toBe(0);
		expect(stdout.join('')).toContain('Usage: n8n-workflow-lint');
	});
});
