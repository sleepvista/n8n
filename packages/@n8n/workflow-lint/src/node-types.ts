import type { LintNode } from './types';

/**
 * Triggers that do not follow the `*Trigger` naming convention, so the suffix
 * heuristic alone would miss them.
 */
const KNOWN_TRIGGER_TYPES = new Set([
	'n8n-nodes-base.start',
	'n8n-nodes-base.manualTrigger',
	'n8n-nodes-base.webhook',
	'n8n-nodes-base.cron',
	'n8n-nodes-base.interval',
	'n8n-nodes-base.emailReadImap',
	'@n8n/n8n-nodes-langchain.chatTrigger',
	'@n8n/n8n-nodes-langchain.manualChatTrigger',
]);

/** Node types that make a loop in the graph deliberate and bounded. */
const LOOP_NODE_TYPES = new Set(['n8n-nodes-base.splitInBatches']);

/**
 * Decided by node type alone. Without the node-type registry this is a
 * heuristic, which is why `additionalTriggerTypes` exists as an escape hatch
 * for custom or community triggers that break the convention.
 */
export function isTriggerNode(
	node: LintNode,
	additionalTriggerTypes?: ReadonlySet<string>,
): boolean {
	const type = node.type ?? '';
	if (additionalTriggerTypes?.has(type)) return true;
	if (KNOWN_TRIGGER_TYPES.has(type)) return true;
	return /trigger$/i.test(type);
}

export function isLoopNode(node: LintNode | undefined): boolean {
	return node !== undefined && LOOP_NODE_TYPES.has(node.type ?? '');
}

/** Nodes that live on the canvas but never execute, so graph rules must skip them. */
const PRESENTATIONAL_NODE_TYPES = new Set(['n8n-nodes-base.stickyNote']);

export function isPresentationalNode(node: LintNode): boolean {
	return PRESENTATIONAL_NODE_TYPES.has(node.type ?? '');
}
