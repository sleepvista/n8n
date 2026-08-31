import { describe, expect, it } from 'vitest';

import { lintWorkflow } from '../lint';
import type { LintResult } from '../types';
import { expressionNode, node, ruleIds, trigger, workflow } from './fixtures';

function findingsFor(result: LintResult, ruleId: string) {
	return result.messages.filter((message) => message.ruleId === ruleId);
}

describe('lintWorkflow', () => {
	describe('broken-node-reference', () => {
		it('flags a reference to a node that does not exist', () => {
			const result = lintWorkflow(
				workflow(
					[trigger(), expressionNode('Set', "={{ $('Ghost').item.json.id }}")],
					[['Trigger', 'Set']],
				),
			);

			const findings = findingsFor(result, 'broken-node-reference');
			expect(findings).toHaveLength(1);
			expect(findings[0]).toMatchObject({
				severity: 'error',
				nodeName: 'Set',
				path: 'parameters.value',
			});
		});

		it('suggests the closest existing name, which is usually the renamed node', () => {
			const result = lintWorkflow(
				workflow(
					[
						trigger(),
						node('Fetch Order'),
						expressionNode('Set', "={{ $('Fetch Ordr').item.json.id }}"),
					],
					[
						['Trigger', 'Fetch Order'],
						['Fetch Order', 'Set'],
					],
				),
			);

			const [finding] = findingsFor(result, 'broken-node-reference');
			expect(finding.details).toMatchObject({ suggestion: 'Fetch Order' });
			expect(finding.message).toContain('Did you mean "Fetch Order"?');
		});

		it('offers no suggestion when nothing is close', () => {
			const result = lintWorkflow(
				workflow(
					[trigger(), expressionNode('Set', "={{ $('Completely Different').item.json.id }}")],
					[['Trigger', 'Set']],
				),
			);

			expect(findingsFor(result, 'broken-node-reference')[0].details?.suggestion).toBeUndefined();
		});
	});

	describe('non-ancestor-reference', () => {
		it('accepts a reference to a node upstream on the same path', () => {
			const result = lintWorkflow(
				workflow(
					[trigger(), node('Fetch'), expressionNode('Set', "={{ $('Fetch').item.json.id }}")],
					[
						['Trigger', 'Fetch'],
						['Fetch', 'Set'],
					],
				),
			);

			expect(findingsFor(result, 'non-ancestor-reference')).toEqual([]);
		});

		it('flags a reference across a sibling branch', () => {
			const result = lintWorkflow(
				workflow(
					[trigger(), node('Left'), expressionNode('Right', "={{ $('Left').item.json.id }}")],
					[
						['Trigger', 'Left'],
						['Trigger', 'Right'],
					],
				),
			);

			const findings = findingsFor(result, 'non-ancestor-reference');
			expect(findings).toHaveLength(1);
			expect(findings[0].message).toContain('not upstream of "Right"');
		});

		it('flags a reference to a node further downstream', () => {
			const result = lintWorkflow(
				workflow(
					[trigger(), expressionNode('Set', "={{ $('Later').item.json.id }}"), node('Later')],
					[
						['Trigger', 'Set'],
						['Set', 'Later'],
					],
				),
			);

			expect(findingsFor(result, 'non-ancestor-reference')).toHaveLength(1);
		});

		it('accepts an expression inside a sub-node referencing the agent upstream', () => {
			const result = lintWorkflow(
				workflow(
					[
						trigger(),
						node('Fetch'),
						node('Agent'),
						expressionNode('Tool', "={{ $('Fetch').item.json.id }}"),
					],
					[
						['Trigger', 'Fetch'],
						['Fetch', 'Agent'],
						['Tool', 'Agent', 'ai_tool'],
					],
				),
			);

			expect(findingsFor(result, 'non-ancestor-reference')).toEqual([]);
		});

		it('accepts a back-reference from inside a loop', () => {
			const result = lintWorkflow(
				workflow(
					[
						trigger(),
						node('Loop', { type: 'n8n-nodes-base.splitInBatches' }),
						expressionNode('Process', "={{ $('Loop').item.json.id }}"),
					],
					[
						['Trigger', 'Loop'],
						['Loop', 'Process'],
						['Process', 'Loop'],
					],
				),
			);

			expect(findingsFor(result, 'non-ancestor-reference')).toEqual([]);
		});
	});

	describe('accessors that do not need the referenced node to have run', () => {
		it('accepts .params on a node that is not upstream', () => {
			const result = lintWorkflow(
				workflow(
					[trigger(), node('Left'), expressionNode('Right', "={{ $('Left').params.url }}")],
					[
						['Trigger', 'Left'],
						['Trigger', 'Right'],
					],
				),
			);

			expect(findingsFor(result, 'non-ancestor-reference')).toEqual([]);
		});

		it('accepts .isExecuted, which exists precisely to test for execution', () => {
			const result = lintWorkflow(
				workflow(
					[trigger(), node('Left'), expressionNode('Right', "={{ $('Left').isExecuted }}")],
					[
						['Trigger', 'Left'],
						['Trigger', 'Right'],
					],
				),
			);

			expect(findingsFor(result, 'non-ancestor-reference')).toEqual([]);
		});

		it('accepts a Loop Over Items node reading its own .context', () => {
			// This is how the `noItemsLeft` / `done` flag is read, so it must not
			// be reported as a self-reference.
			const result = lintWorkflow(
				workflow(
					[
						trigger(),
						node('Loop', {
							type: 'n8n-nodes-base.splitInBatches',
							parameters: { value: '={{ $node["Loop"].context["noItemsLeft"] }}' },
						}),
					],
					[['Trigger', 'Loop']],
				),
			);

			expect(findingsFor(result, 'self-node-reference')).toEqual([]);
		});

		it('still flags a self-reference that reads data rather than context', () => {
			const result = lintWorkflow(
				workflow(
					[trigger(), expressionNode('Set', "={{ $('Set').item.json.id }}")],
					[['Trigger', 'Set']],
				),
			);

			expect(findingsFor(result, 'self-node-reference')).toHaveLength(1);
		});
	});

	describe('selector-shaped names', () => {
		it('ignores jQuery selectors when no node bears the name', () => {
			const result = lintWorkflow(
				workflow(
					[trigger(), expressionNode('Html', "<script>$('#row').hide();</script>")],
					[['Trigger', 'Html']],
				),
			);

			expect(findingsFor(result, 'broken-node-reference')).toEqual([]);
		});

		it('still checks a reference to a node actually named like a selector', () => {
			// Suppressing on name shape alone would hide a real broken reference,
			// and a finding that never appears is worse than a visible false one.
			const result = lintWorkflow(
				workflow(
					[
						trigger(),
						node('.env loader'),
						expressionNode('Right', "={{ $('.env loader').item.json.x }}"),
					],
					[
						['Trigger', '.env loader'],
						['Trigger', 'Right'],
					],
				),
			);

			expect(findingsFor(result, 'non-ancestor-reference')).toHaveLength(1);
		});
	});

	describe('sticky notes', () => {
		it('ignores example expressions written in sticky note content', () => {
			const result = lintWorkflow(
				workflow(
					[
						trigger(),
						node('Note', {
							type: 'n8n-nodes-base.stickyNote',
							parameters: { content: "Try `{{ $('Some Node That Does Not Exist').item }}`" },
						}),
					],
					[],
				),
			);

			expect(result.messages).toEqual([]);
		});
	});

	describe('self-node-reference and disabled-node-reference', () => {
		it('flags a node referencing itself, and not as a non-ancestor', () => {
			const result = lintWorkflow(
				workflow(
					[trigger(), expressionNode('Set', "={{ $('Set').item.json.id }}")],
					[['Trigger', 'Set']],
				),
			);

			expect(findingsFor(result, 'self-node-reference')).toHaveLength(1);
			expect(findingsFor(result, 'non-ancestor-reference')).toEqual([]);
		});

		it('flags a reference to a disabled upstream node', () => {
			const result = lintWorkflow(
				workflow(
					[
						trigger(),
						node('Fetch', { disabled: true }),
						expressionNode('Set', "={{ $('Fetch').item.json.id }}"),
					],
					[
						['Trigger', 'Fetch'],
						['Fetch', 'Set'],
					],
				),
			);

			expect(findingsFor(result, 'disabled-node-reference')).toHaveLength(1);
			expect(findingsFor(result, 'non-ancestor-reference')).toEqual([]);
		});
	});

	describe('structural rules', () => {
		it('flags duplicate node names once per name', () => {
			const result = lintWorkflow(workflow([node('Set'), node('Set'), node('Set')]));

			const findings = findingsFor(result, 'duplicate-node-name');
			expect(findings).toHaveLength(1);
			expect(findings[0].details).toMatchObject({ count: 3 });
		});

		it('flags a connection to a node that is not in the workflow', () => {
			const result = lintWorkflow(workflow([trigger()], [['Trigger', 'Ghost']]));

			const findings = findingsFor(result, 'dangling-connection');
			expect(findings).toHaveLength(1);
			expect(findings[0].details).toMatchObject({ missing: 'Ghost' });
		});

		it('flags a workflow with no trigger, without also flagging every node', () => {
			const result = lintWorkflow(workflow([node('A'), node('B')], [['A', 'B']]));

			expect(findingsFor(result, 'missing-trigger')).toHaveLength(1);
			expect(findingsFor(result, 'unreachable-node')).toEqual([]);
		});

		it('flags a node with no path from the trigger', () => {
			const result = lintWorkflow(
				workflow([trigger(), node('A'), node('Island')], [['Trigger', 'A']]),
			);

			const findings = findingsFor(result, 'unreachable-node');
			expect(findings).toHaveLength(1);
			expect(findings[0].nodeName).toBe('Island');
		});

		it('does not call a sticky note unreachable', () => {
			const result = lintWorkflow(
				workflow([trigger(), node('Note', { type: 'n8n-nodes-base.stickyNote' })], []),
			);

			expect(findingsFor(result, 'unreachable-node')).toEqual([]);
		});

		it('flags a loop with no Loop Over Items node', () => {
			const result = lintWorkflow(
				workflow(
					[trigger(), node('A'), node('B')],
					[
						['Trigger', 'A'],
						['A', 'B'],
						['B', 'A'],
					],
				),
			);

			const findings = findingsFor(result, 'unbounded-loop');
			expect(findings).toHaveLength(1);
			expect(findings[0].details).toMatchObject({ cycle: ['A', 'B'] });
		});

		it('accepts a loop built around a Loop Over Items node', () => {
			const result = lintWorkflow(
				workflow(
					[trigger(), node('Loop', { type: 'n8n-nodes-base.splitInBatches' }), node('B')],
					[
						['Trigger', 'Loop'],
						['Loop', 'B'],
						['B', 'Loop'],
					],
				),
			);

			expect(findingsFor(result, 'unbounded-loop')).toEqual([]);
		});

		it('reports pinned data once per workflow, not once per node', () => {
			const result = lintWorkflow(
				workflow([trigger(), node('Fetch'), node('Other')], [['Trigger', 'Fetch']], {
					pinData: { Fetch: [{ json: {} }], Other: [{ json: {} }] },
				}),
			);

			const findings = findingsFor(result, 'pinned-data');
			expect(findings).toHaveLength(1);
			expect(findings[0].details).toMatchObject({ nodes: ['Fetch', 'Other'] });
		});
	});

	describe('malformed input', () => {
		it('reports rather than throws on a node without a name', () => {
			const result = lintWorkflow({ nodes: [null, { type: 'x' }], connections: {} } as never);

			expect(findingsFor(result, 'malformed-node')).toHaveLength(2);
		});

		it('reports a missing nodes array', () => {
			const result = lintWorkflow({} as never);

			expect(ruleIds(findingsFor(result, 'malformed-node'))).toEqual(['malformed-node']);
		});

		it('does not throw on a non-object input', () => {
			expect(() => lintWorkflow(null as never)).not.toThrow();
		});
	});

	describe('options', () => {
		it('honours a severity override', () => {
			const base = workflow([trigger(), node('Island')], []);

			expect(lintWorkflow(base).errorCount).toBe(0);
			expect(
				lintWorkflow(base, { rules: { 'unreachable-node': 'error' } }).errorCount,
			).toBeGreaterThan(0);
		});

		it('switches a rule off', () => {
			const base = workflow([trigger(), node('Island')], []);

			expect(
				findingsFor(
					lintWorkflow(base, { rules: { 'unreachable-node': 'off' } }),
					'unreachable-node',
				),
			).toEqual([]);
		});

		it('throws on an unknown rule id, so a typo cannot silently disable nothing', () => {
			expect(() => lintWorkflow(workflow([]), { rules: { 'no-such-rule': 'off' } })).toThrow(
				/Unknown lint rule/,
			);
		});

		it('treats a custom trigger type as a trigger', () => {
			const base = workflow(
				[node('Custom', { type: 'com.example.myStarter' }), node('A')],
				[['Custom', 'A']],
			);

			expect(findingsFor(lintWorkflow(base), 'missing-trigger')).toHaveLength(1);
			expect(
				findingsFor(
					lintWorkflow(base, { additionalTriggerTypes: ['com.example.myStarter'] }),
					'missing-trigger',
				),
			).toEqual([]);
		});
	});

	it('counts and orders findings by canvas position', () => {
		const result = lintWorkflow(
			workflow(
				[trigger(), expressionNode('Second', "={{ $('Ghost').item.json.x }}"), node('Island')],
				[['Trigger', 'Second']],
			),
		);

		expect(result.errorCount).toBe(1);
		expect(result.warningCount).toBe(1);
		expect(result.messages.map((message) => message.nodeName)).toEqual(['Second', 'Island']);
	});

	it('is clean on a well-formed workflow', () => {
		const result = lintWorkflow(
			workflow(
				[trigger(), node('Fetch'), expressionNode('Set', "={{ $('Fetch').item.json.id }}")],
				[
					['Trigger', 'Fetch'],
					['Fetch', 'Set'],
				],
			),
		);

		expect(result.messages).toEqual([]);
	});
});
