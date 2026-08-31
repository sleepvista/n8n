import { describe, expect, it } from 'vitest';

import { collectNodeReferences } from '../expressions';
import { node } from './fixtures';

describe('collectNodeReferences', () => {
	it('finds modern, legacy and item references', () => {
		const references = collectNodeReferences([
			node('A', { parameters: { value: "={{ $('Fetch Order').item.json.id }}" } }),
			node('B', { parameters: { value: '={{ $node["Fetch Order"].json.id }}' } }),
			node('C', { parameters: { value: "={{ $items('Fetch Order', 0)[0] }}" } }),
		]);

		expect(references.map((reference) => reference.syntax)).toEqual(['$()', '$node[]', '$items()']);
		expect(new Set(references.map((reference) => reference.targetName))).toEqual(
			new Set(['Fetch Order']),
		);
	});

	it('handles node names containing the other quote character', () => {
		const references = collectNodeReferences([
			node('A', { parameters: { value: '={{ $("It\'s Fine").item.json.x }}' } }),
		]);

		expect(references).toHaveLength(1);
		expect(references[0].targetName).toBe("It's Fine");
	});

	it('unescapes an escaped quote inside a node name', () => {
		const references = collectNodeReferences([
			node('A', { parameters: { value: "={{ $('It\\'s Fine').item.json.x }}" } }),
		]);

		expect(references).toHaveLength(1);
		expect(references[0].targetName).toBe("It's Fine");
	});

	it('scans plain JavaScript in a Code node, not just = expressions', () => {
		const references = collectNodeReferences([
			node('Code', {
				type: 'n8n-nodes-base.code',
				parameters: { jsCode: "const rows = $('Fetch Order').all();\nreturn rows;" },
			}),
		]);

		expect(references).toHaveLength(1);
		expect(references[0]).toMatchObject({
			targetName: 'Fetch Order',
			sourceNodeName: 'Code',
			path: 'parameters.jsCode',
		});
	});

	it('records a readable path through nested parameters', () => {
		const references = collectNodeReferences([
			node('Set', {
				parameters: {
					options: { values: [{ value: "={{ $('Fetch Order').item.json.id }}" }] },
				},
			}),
		]);

		expect(references[0].path).toBe('parameters.options.values[0].value');
	});

	it('brackets parameter keys that are not identifiers', () => {
		const references = collectNodeReferences([
			node('Set', { parameters: { 'header-name': "={{ $('A').item.json.x }}" } }),
		]);

		expect(references[0].path).toBe('parameters["header-name"]');
	});

	it('reports selector-shaped names, leaving the decision to the rules', () => {
		// The scanner must not suppress by name shape alone; only the rule layer
		// knows whether a node actually bears the name.
		const references = collectNodeReferences([
			node('Html', {
				parameters: { html: "<script>$('#row').hide(); $('.cell').show();</script>" },
			}),
		]);

		expect(references.map((reference) => reference.targetName)).toEqual(['#row', '.cell']);
	});

	it('still reports a bracket reference that looks like a selector', () => {
		// $node[...] has no jQuery ambiguity, so the selector heuristic must not apply.
		const references = collectNodeReferences([
			node('A', { parameters: { value: '={{ $node["#weird"].json.x }}' } }),
		]);

		expect(references.map((reference) => reference.targetName)).toEqual(['#weird']);
	});

	it('deduplicates identical references at the same path', () => {
		const references = collectNodeReferences([
			node('A', { parameters: { value: "={{ $('X').item.json.a }}{{ $('X').item.json.a }}" } }),
		]);

		expect(references).toHaveLength(1);
	});

	it('keeps distinct references found in the same string', () => {
		const references = collectNodeReferences([
			node('A', { parameters: { value: "={{ $('X').item.json.a + $('Y').item.json.b }}" } }),
		]);

		expect(references.map((reference) => reference.targetName)).toEqual(['X', 'Y']);
	});

	it('ignores strings with no reference syntax', () => {
		expect(
			collectNodeReferences([node('A', { parameters: { value: 'plain text, costs $5' } })]),
		).toEqual([]);
	});
});

describe('accessor capture', () => {
	it('captures a dot accessor', () => {
		const [reference] = collectNodeReferences([
			node('A', { parameters: { value: "={{ $('X').params.url }}" } }),
		]);

		expect(reference.accessor).toBe('params');
	});

	it('captures a bracket accessor', () => {
		const [reference] = collectNodeReferences([
			node('A', { parameters: { value: '={{ $node["X"]["context"].done }}' } }),
		]);

		expect(reference.accessor).toBe('context');
	});

	it('leaves the accessor undefined when the reference stands alone', () => {
		const [reference] = collectNodeReferences([
			node('A', { parameters: { value: "={{ $('X') }}" } }),
		]);

		expect(reference.accessor).toBeUndefined();
	});

	it('treats the same node read two ways as two references', () => {
		const references = collectNodeReferences([
			node('A', { parameters: { value: "={{ $('X').params.a }}{{ $('X').item.json.a }}" } }),
		]);

		expect(references.map((reference) => reference.accessor)).toEqual(['params', 'item']);
	});
});
