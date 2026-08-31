import { collectNodeReferences } from './expressions';
import { buildGraph } from './graph';
import { isPresentationalNode, isTriggerNode } from './node-types';
import type { RuleContext } from './rule';
import { ALL_RULES, RULE_IDS } from './rules';
import type {
	LintConnections,
	LintMessage,
	LintNode,
	LintOptions,
	LintResult,
	LintWorkflow,
	RuleSetting,
} from './types';

function isRecord(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isUsableNode(value: unknown): value is LintNode {
	return isRecord(value) && typeof value.name === 'string';
}

function resolveSetting(ruleId: string, defaultSeverity: RuleSetting, options: LintOptions) {
	const configured = options.rules?.[ruleId];
	return configured ?? defaultSeverity;
}

function assertKnownRuleIds(options: LintOptions): void {
	for (const ruleId of Object.keys(options.rules ?? {})) {
		if (RULE_IDS.includes(ruleId)) continue;
		throw new Error(
			`Unknown lint rule "${ruleId}". Known rules: ${[...RULE_IDS].sort().join(', ')}.`,
		);
	}
}

/**
 * Runs every enabled rule over a workflow.
 *
 * Input is treated as untrusted: anything structurally wrong is reported as a
 * finding rather than thrown, so linting a broken export still produces a
 * useful report instead of a stack trace. The only thrown error is an unknown
 * rule id in `options`, which is a mistake in the caller's config.
 */
export function lintWorkflow(workflow: LintWorkflow, options: LintOptions = {}): LintResult {
	assertKnownRuleIds(options);

	const source: LintWorkflow = isRecord(workflow)
		? workflow
		: ({ nodes: [], connections: {} } as LintWorkflow);

	const nodes = (Array.isArray(source.nodes) ? source.nodes : []).filter(isUsableNode);
	const connections: LintConnections = isRecord(source.connections) ? source.connections : {};

	const nodesByName = new Map<string, LintNode>();
	for (const node of nodes) {
		// On a duplicate name the first wins, matching how a lookup by name
		// behaves. `duplicate-node-name` reports the collision separately.
		if (!nodesByName.has(node.name)) nodesByName.set(node.name, node);
	}

	const additionalTriggerTypes = new Set(options.additionalTriggerTypes ?? []);
	const graph = buildGraph(nodes, connections);
	// Sticky notes are documentation. Their content is full of example
	// expressions that name nodes loosely, and none of it ever executes.
	const references = collectNodeReferences(nodes.filter((node) => !isPresentationalNode(node)));
	const triggers = nodes.filter((node) => isTriggerNode(node, additionalTriggerTypes));

	const messages: LintMessage[] = [];

	for (const rule of ALL_RULES) {
		const severity = resolveSetting(rule.id, rule.severity, options);
		if (severity === 'off') continue;

		const context: RuleContext = {
			workflow: source,
			nodes,
			nodesByName,
			graph,
			references,
			triggers,
			report(finding) {
				messages.push({
					ruleId: rule.id,
					severity,
					message: finding.message,
					nodeName: finding.nodeName,
					nodeId:
						finding.nodeName === undefined ? undefined : nodesByName.get(finding.nodeName)?.id,
					path: finding.path,
					details: finding.details,
				});
			},
		};

		rule.check(context);
	}

	// Canvas order, so a report reads in the same order as the workflow itself.
	const nodeOrder = new Map(nodes.map((node, index) => [node.name, index]));
	const rank = (message: LintMessage) =>
		message.nodeName === undefined
			? -1
			: (nodeOrder.get(message.nodeName) ?? Number.MAX_SAFE_INTEGER);

	messages.sort(
		(a, b) =>
			rank(a) - rank(b) ||
			a.ruleId.localeCompare(b.ruleId) ||
			(a.path ?? '').localeCompare(b.path ?? '') ||
			a.message.localeCompare(b.message),
	);

	return {
		messages,
		errorCount: messages.filter((message) => message.severity === 'error').length,
		warningCount: messages.filter((message) => message.severity === 'warning').length,
	};
}
