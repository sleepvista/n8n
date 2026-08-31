import { describe, expect, it } from 'vitest';

import { buildGraph } from '../graph';
import { node, trigger, workflow } from './fixtures';

describe('buildGraph', () => {
	describe('ancestorsOf', () => {
		it('walks the whole main chain, not just the direct parent', () => {
			const { nodes, connections } = workflow(
				[trigger(), node('A'), node('B'), node('C')],
				[
					['Trigger', 'A'],
					['A', 'B'],
					['B', 'C'],
				],
			);

			expect([...buildGraph(nodes, connections).ancestorsOf('C')].sort()).toEqual([
				'A',
				'B',
				'Trigger',
			]);
		});

		it('does not treat a sibling branch as an ancestor', () => {
			const { nodes, connections } = workflow(
				[trigger(), node('Left'), node('Right')],
				[
					['Trigger', 'Left'],
					['Trigger', 'Right'],
				],
			);

			expect(buildGraph(nodes, connections).ancestorsOf('Left').has('Right')).toBe(false);
		});

		it('gives a sub-node the ancestors of the node it is attached to', () => {
			// The model is the SOURCE of the ai_languageModel edge into the agent, yet
			// it runs inside the agent's execution and can see everything upstream.
			const { nodes, connections } = workflow(
				[trigger(), node('Agent'), node('Model')],
				[
					['Trigger', 'Agent'],
					['Model', 'Agent', 'ai_languageModel'],
				],
			);

			const ancestors = buildGraph(nodes, connections).ancestorsOf('Model');
			expect(ancestors.has('Trigger')).toBe(true);
			expect(ancestors.has('Agent')).toBe(true);
		});

		it('terminates on a cyclic graph', () => {
			const { nodes, connections } = workflow(
				[node('A'), node('B')],
				[
					['A', 'B'],
					['B', 'A'],
				],
			);

			expect([...buildGraph(nodes, connections).ancestorsOf('A')].sort()).toEqual(['A', 'B']);
		});
	});

	describe('reachableFrom', () => {
		it('follows main edges forwards', () => {
			const { nodes, connections } = workflow(
				[trigger(), node('A'), node('Island')],
				[['Trigger', 'A']],
			);

			expect([...buildGraph(nodes, connections).reachableFrom(['Trigger'])].sort()).toEqual([
				'A',
				'Trigger',
			]);
		});

		it('reaches sub-nodes even though their edges point the other way', () => {
			const { nodes, connections } = workflow(
				[trigger(), node('Agent'), node('Model')],
				[
					['Trigger', 'Agent'],
					['Model', 'Agent', 'ai_languageModel'],
				],
			);

			expect(buildGraph(nodes, connections).reachableFrom(['Trigger']).has('Model')).toBe(true);
		});
	});

	describe('findCycles', () => {
		it('reports a loop and leaves an acyclic graph alone', () => {
			const acyclic = workflow([node('A'), node('B')], [['A', 'B']]);
			expect(buildGraph(acyclic.nodes, acyclic.connections).findCycles()).toEqual([]);

			const cyclic = workflow(
				[node('A'), node('B'), node('C')],
				[
					['A', 'B'],
					['B', 'C'],
					['C', 'A'],
				],
			);
			const cycles = buildGraph(cyclic.nodes, cyclic.connections).findCycles();
			expect(cycles).toHaveLength(1);
			expect([...cycles[0]].sort()).toEqual(['A', 'B', 'C']);
		});

		it('reports a self-loop', () => {
			const { nodes, connections } = workflow([node('A')], [['A', 'A']]);
			expect(buildGraph(nodes, connections).findCycles()).toEqual([['A']]);
		});

		it('ignores a diamond, which is not a cycle', () => {
			const { nodes, connections } = workflow(
				[node('A'), node('B'), node('C'), node('D')],
				[
					['A', 'B'],
					['A', 'C'],
					['B', 'D'],
					['C', 'D'],
				],
			);

			expect(buildGraph(nodes, connections).findCycles()).toEqual([]);
		});
	});

	describe('malformed input', () => {
		it('separates edges pointing at nodes that do not exist', () => {
			const { nodes, connections } = workflow([node('A')], [['A', 'Ghost']]);
			const graph = buildGraph(nodes, connections);

			expect(graph.edges).toEqual([]);
			expect(graph.danglingEdges).toEqual([
				{ from: 'A', to: 'Ghost', type: 'main', outputIndex: 0 },
			]);
		});

		it('survives null entries in the connection arrays', () => {
			const graph = buildGraph([node('A'), node('B')], {
				A: { main: [null, [{ node: 'B', type: 'main', index: 0 }]] },
			});

			expect(graph.edges).toEqual([{ from: 'A', to: 'B', type: 'main', outputIndex: 1 }]);
		});
	});
});
