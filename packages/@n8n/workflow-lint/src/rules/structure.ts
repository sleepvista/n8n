import { isLoopNode, isPresentationalNode } from '../node-types';
import type { Rule } from '../rule';

export const duplicateNodeName: Rule = {
	id: 'duplicate-node-name',
	severity: 'error',
	description: 'Two or more nodes share a name, making every reference to it ambiguous.',
	check(context) {
		const counts = new Map<string, number>();
		for (const node of context.nodes) {
			counts.set(node.name, (counts.get(node.name) ?? 0) + 1);
		}

		for (const [name, count] of counts) {
			if (count < 2) continue;
			context.report({
				nodeName: name,
				message:
					`${count} nodes are named "${name}". Node names must be unique, otherwise ` +
					'references and connections resolve to an arbitrary one of them.',
				details: { count },
			});
		}
	},
};

export const danglingConnection: Rule = {
	id: 'dangling-connection',
	severity: 'error',
	description: 'A connection points at a node that is not in the workflow.',
	check(context) {
		const seen = new Set<string>();

		for (const edge of context.graph.danglingEdges) {
			const key = `${edge.from} ${edge.type} ${edge.to}`;
			if (seen.has(key)) continue;
			seen.add(key);

			const fromExists = context.nodesByName.has(edge.from);
			const missing = fromExists ? edge.to : edge.from;
			const anchor = fromExists ? edge.from : edge.to;

			context.report({
				nodeName: context.nodesByName.has(anchor) ? anchor : undefined,
				message:
					`The "${edge.type}" connection from "${edge.from}" to "${edge.to}" refers to ` +
					`"${missing}", which is not in this workflow.`,
				details: { from: edge.from, to: edge.to, type: edge.type, missing },
			});
		}
	},
};

export const missingTrigger: Rule = {
	id: 'missing-trigger',
	severity: 'warning',
	description: 'The workflow has no trigger, so nothing can start it.',
	check(context) {
		if (context.triggers.length > 0) return;

		const executable = context.nodes.filter((node) => !isPresentationalNode(node));
		if (executable.length === 0) return;

		context.report({
			message:
				'This workflow has no trigger node, so it cannot be started by a schedule, a ' +
				'webhook or another workflow.',
			details: { nodeCount: executable.length },
		});
	},
};

export const unreachableNode: Rule = {
	id: 'unreachable-node',
	severity: 'warning',
	description: 'A node cannot be reached from any trigger, so it never runs.',
	check(context) {
		// With no trigger at all every node is unreachable; `missing-trigger`
		// already says so once, which is far more useful than saying it per node.
		if (context.triggers.length === 0) return;

		const reachable = context.graph.reachableFrom(context.triggers.map((node) => node.name));

		for (const node of context.nodes) {
			if (isPresentationalNode(node) || reachable.has(node.name)) continue;

			context.report({
				nodeName: node.name,
				message:
					`"${node.name}" is not connected to any trigger, so it never runs. Connect it ` +
					'or remove it.',
			});
		}
	},
};

export const unboundedLoop: Rule = {
	id: 'unbounded-loop',
	severity: 'warning',
	description: 'Nodes form a loop with nothing to terminate it.',
	check(context) {
		for (const cycle of context.graph.findCycles()) {
			if (cycle.some((name) => isLoopNode(context.nodesByName.get(name)))) continue;

			const members = [...cycle].sort();
			context.report({
				nodeName: members[0],
				message:
					'These nodes form a loop with no Loop Over Items node to bound it: ' +
					`${members.join(', ')}. Unless a branch stops feeding it, this runs forever.`,
				details: { cycle: members },
			});
		}
	},
};

export const pinnedData: Rule = {
	id: 'pinned-data',
	severity: 'warning',
	description: 'Pinned data is editor-only and is ignored in production runs.',
	check(context) {
		const pinned = Object.keys(context.workflow.pinData ?? {});
		if (pinned.length === 0) return;

		// One finding per workflow rather than per node: pinning is a property of
		// the workflow as a whole, and a fixture with 20 pinned nodes should not
		// bury every other finding under 20 copies of the same advice.
		const shown = pinned.slice(0, 5).join(', ');
		const rest = pinned.length - 5;
		const list = rest > 0 ? `${shown} and ${rest} more` : shown;

		context.report({
			message:
				`Pinned data is set on ${pinned.length} node${pinned.length === 1 ? '' : 's'} ` +
				`(${list}). Pinned data is only used in manual editor runs, so a production run ` +
				'will behave differently.',
			details: { nodes: pinned },
		});
	},
};

export const malformedNode: Rule = {
	id: 'malformed-node',
	severity: 'error',
	description: 'An entry in "nodes" is not a usable node object.',
	check(context) {
		const raw: unknown = context.workflow?.nodes;
		if (!Array.isArray(raw)) {
			context.report({ message: 'The workflow has no "nodes" array.' });
			return;
		}

		raw.forEach((entry: unknown, index) => {
			if (
				entry !== null &&
				typeof entry === 'object' &&
				typeof (entry as { name?: unknown }).name === 'string'
			) {
				return;
			}
			context.report({
				message: `Entry ${index} of "nodes" has no string "name" and was skipped.`,
				details: { index },
			});
		});
	},
};
