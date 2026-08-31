import type { LintConnections, LintNode } from './types';

export const MAIN_CONNECTION = 'main';

export interface Edge {
	from: string;
	to: string;
	type: string;
	/** Output index on the source node, when the workflow declared one. */
	outputIndex: number;
}

export interface WorkflowGraph {
	/** Edges whose endpoints both exist in `nodes`. */
	edges: Edge[];
	/** Edges pointing at a node name that is not declared in `nodes`. */
	danglingEdges: Edge[];
	/** Main-connection successors only — execution order lives here. */
	mainSuccessors: ReadonlyMap<string, ReadonlySet<string>>;
	/** Nodes whose output data is available to `nodeName` at runtime. */
	ancestorsOf(nodeName: string): ReadonlySet<string>;
	/** Nodes the run reaches when starting from `roots`. */
	reachableFrom(roots: Iterable<string>): Set<string>;
	/** Groups of main-connected nodes that can execute each other in a loop. */
	findCycles(): string[][];
}

function addTo(map: Map<string, Set<string>>, key: string, value: string): void {
	let set = map.get(key);
	if (!set) {
		set = new Set();
		map.set(key, set);
	}
	set.add(value);
}

function collectEdges(
	connections: LintConnections,
	declared: ReadonlySet<string>,
): { edges: Edge[]; danglingEdges: Edge[] } {
	const edges: Edge[] = [];
	const danglingEdges: Edge[] = [];

	for (const [from, byType] of Object.entries(connections ?? {})) {
		if (!byType || typeof byType !== 'object') continue;

		for (const [type, outputs] of Object.entries(byType)) {
			if (!Array.isArray(outputs)) continue;

			outputs.forEach((targets, outputIndex) => {
				if (!Array.isArray(targets)) return;

				for (const target of targets) {
					if (!target || typeof target.node !== 'string') continue;

					const edge: Edge = { from, to: target.node, type, outputIndex };
					// An edge is only usable for analysis when both ends really exist.
					if (declared.has(from) && declared.has(target.node)) edges.push(edge);
					else danglingEdges.push(edge);
				}
			});
		}
	}

	return { edges, danglingEdges };
}

/**
 * Builds the traversal structures the rules need.
 *
 * The one subtlety worth knowing: sub-node edges run *backwards* compared to
 * main edges. A model or tool is the SOURCE of an `ai_*` connection into the
 * node that uses it, even though it runs as part of that node's execution. So
 * for both ancestry and reachability, `ai_*` edges are followed in the opposite
 * direction to `main` edges — otherwise every attached tool looks unreachable
 * and every expression inside one looks like it references a stranger.
 */
export function buildGraph(nodes: LintNode[], connections: LintConnections): WorkflowGraph {
	const declared = new Set(nodes.map((node) => node.name));
	const { edges, danglingEdges } = collectEdges(connections, declared);

	const mainSuccessors = new Map<string, Set<string>>();
	const mainPredecessors = new Map<string, Set<string>>();
	/** Where to walk from a node to discover what ran before it. */
	const ancestorAdjacency = new Map<string, Set<string>>();
	/** Where a run spreads to once it has reached a node. */
	const reachAdjacency = new Map<string, Set<string>>();

	for (const edge of edges) {
		if (edge.type === MAIN_CONNECTION) {
			addTo(mainSuccessors, edge.from, edge.to);
			addTo(mainPredecessors, edge.to, edge.from);
			addTo(ancestorAdjacency, edge.to, edge.from);
			addTo(reachAdjacency, edge.from, edge.to);
		} else {
			// Sub-node: it executes inside `edge.to`, so it sees what `edge.to` sees.
			addTo(ancestorAdjacency, edge.from, edge.to);
			addTo(reachAdjacency, edge.to, edge.from);
		}
	}

	const ancestorCache = new Map<string, ReadonlySet<string>>();

	function ancestorsOf(nodeName: string): ReadonlySet<string> {
		const cached = ancestorCache.get(nodeName);
		if (cached) return cached;

		const found = new Set<string>();
		const queue = [...(ancestorAdjacency.get(nodeName) ?? [])];

		while (queue.length > 0) {
			const current = queue.pop() as string;
			if (found.has(current)) continue;
			found.add(current);
			for (const next of ancestorAdjacency.get(current) ?? []) {
				if (!found.has(next)) queue.push(next);
			}
		}

		ancestorCache.set(nodeName, found);
		return found;
	}

	function reachableFrom(roots: Iterable<string>): Set<string> {
		const seen = new Set<string>();
		const queue = [...roots].filter((root) => declared.has(root));

		while (queue.length > 0) {
			const current = queue.pop() as string;
			if (seen.has(current)) continue;
			seen.add(current);
			for (const next of reachAdjacency.get(current) ?? []) {
				if (!seen.has(next)) queue.push(next);
			}
		}

		return seen;
	}

	/** Kosaraju over the main graph; iterative so deep workflows cannot blow the stack. */
	function findCycles(): string[][] {
		const order: string[] = [];
		const visited = new Set<string>();

		for (const start of declared) {
			if (visited.has(start)) continue;
			const stack: Array<[string, boolean]> = [[start, false]];

			while (stack.length > 0) {
				const [node, expanded] = stack.pop() as [string, boolean];
				if (expanded) {
					order.push(node);
					continue;
				}
				if (visited.has(node)) continue;
				visited.add(node);
				stack.push([node, true]);
				for (const next of mainSuccessors.get(node) ?? []) {
					if (!visited.has(next)) stack.push([next, false]);
				}
			}
		}

		const assigned = new Set<string>();
		const cycles: string[][] = [];

		for (let i = order.length - 1; i >= 0; i--) {
			const root = order[i];
			if (assigned.has(root)) continue;

			const component: string[] = [];
			const stack = [root];
			assigned.add(root);

			while (stack.length > 0) {
				const node = stack.pop() as string;
				component.push(node);
				for (const previous of mainPredecessors.get(node) ?? []) {
					if (!assigned.has(previous)) {
						assigned.add(previous);
						stack.push(previous);
					}
				}
			}

			const isSelfLoop = component.length === 1 && (mainSuccessors.get(root)?.has(root) ?? false);
			if (component.length > 1 || isSelfLoop) cycles.push(component);
		}

		return cycles;
	}

	return { edges, danglingEdges, mainSuccessors, ancestorsOf, reachableFrom, findCycles };
}
