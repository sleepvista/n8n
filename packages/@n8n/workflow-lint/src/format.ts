import type { LintMessage, LintResult } from './types';

export interface FormatOptions {
	/** Wrap severities and locations in ANSI colour codes. */
	color?: boolean;
}

const ANSI = {
	reset: '\u001b[0m',
	dim: '\u001b[2m',
	red: '\u001b[31m',
	yellow: '\u001b[33m',
	bold: '\u001b[1m',
};

function paint(text: string, code: string, enabled: boolean): string {
	return enabled ? `${code}${text}${ANSI.reset}` : text;
}

function location(message: LintMessage): string {
	if (message.nodeName === undefined) return '';
	return message.path === undefined
		? `[${message.nodeName}]`
		: `[${message.nodeName} > ${message.path}]`;
}

function pluralize(count: number, word: string): string {
	return `${count} ${word}${count === 1 ? '' : 's'}`;
}

/** Human-readable report for one workflow. */
export function formatResult(
	result: LintResult,
	label = 'workflow',
	options: FormatOptions = {},
): string {
	const color = options.color ?? false;
	const lines: string[] = [paint(label, ANSI.bold, color)];

	if (result.messages.length === 0) {
		lines.push('  no problems found');
		return lines.join('\n');
	}

	// Widest severity word, so rule ids line up in a column.
	const width = Math.max(...result.messages.map((message) => message.severity.length));

	for (const message of result.messages) {
		const severity = paint(
			message.severity.padEnd(width),
			message.severity === 'error' ? ANSI.red : ANSI.yellow,
			color,
		);
		const suffix = location(message);
		const head = `  ${severity}  ${paint(message.ruleId, ANSI.dim, color)}`;

		lines.push(suffix === '' ? head : `${head}  ${paint(suffix, ANSI.dim, color)}`);
		lines.push(`    ${message.message}`);
	}

	const totals = [
		pluralize(result.errorCount, 'error'),
		pluralize(result.warningCount, 'warning'),
	].join(', ');
	lines.push('', `  ${totals}`);

	return lines.join('\n');
}
