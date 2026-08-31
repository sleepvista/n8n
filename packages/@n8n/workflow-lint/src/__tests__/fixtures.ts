import type { LintConnection, LintConnections, LintNode, LintWorkflow } from '../types';

export function node(name: string, extra: Partial<LintNode> = {}): LintNode {
	return { name, id: `id-${name}`, type: 'n8n-nodes-base.noOp', parameters: {}, ...extra };
}

export function trigger(name = 'Trigger'): LintNode {
	return node(name, { type: 'n8n-nodes-base.manualTrigger' });
}

/** A node whose only parameter is an expression, which is what most rules key off. */
export function expressionNode(name: string, expression: string): LintNode {
	return node(name, { parameters: { value: expression } });
}

export function link(
	connections: LintConnections,
	from: string,
	to: string,
	type = 'main',
	outputIndex = 0,
): void {
	const byType = connections[from] ?? (connections[from] = {});
	const outputs = (byType[type] ?? (byType[type] = [])) as LintConnection[][];
	while (outputs.length <= outputIndex) outputs.push([]);
	outputs[outputIndex].push({ node: to, type, index: 0 });
}

/** `edges` entries are `[from, to]` or `[from, to, connectionType]`. */
export function workflow(
	nodes: LintNode[],
	edges: Array<[string, string] | [string, string, string]> = [],
	extra: Partial<LintWorkflow> = {},
): LintWorkflow {
	const connections: LintConnections = {};
	for (const [from, to, type] of edges) link(connections, from, to, type ?? 'main');
	return { name: 'test workflow', nodes, connections, ...extra };
}

export function ruleIds(messages: Array<{ ruleId: string }>): string[] {
	return messages.map((message) => message.ruleId);
}
