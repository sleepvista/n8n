import { looksLikeSelector } from '../expressions';
import type { NodeReference } from '../expressions';
import type { Rule, RuleContext } from '../rule';
import { closestName } from '../similarity';

type ReferenceProblem = 'ok' | 'missing' | 'self' | 'disabled' | 'non-ancestor';

/**
 * Reads served from the node's definition rather than its run data, so they
 * work no matter where the referenced node sits. `isExecuted` in particular is
 * the documented way to ask whether a node ran, so flagging it would be absurd.
 */
const EXECUTION_FREE_ACCESSORS = new Set(['params', 'isExecuted']);

/**
 * Classifies a reference once, so the four rules below stay mutually exclusive:
 * a single expression never produces two findings, and each rule can still be
 * configured or switched off on its own.
 */
function classify(context: RuleContext, reference: NodeReference): ReferenceProblem {
	const target = context.nodesByName.get(reference.targetName);
	if (target === undefined) {
		// Scoped deliberately: a selector-shaped name is only dismissed as jQuery
		// once no node is found bearing it, so a node genuinely called
		// ".env loader" still gets its references checked. A suppression that can
		// match something its author never looked at is too broad, and a hidden
		// finding is far worse than a visible false one.
		if (reference.syntax === '$()' && looksLikeSelector(reference.targetName)) return 'ok';
		return 'missing';
	}

	if (reference.accessor !== undefined && EXECUTION_FREE_ACCESSORS.has(reference.accessor)) {
		return 'ok';
	}

	if (reference.targetName === reference.sourceNodeName) {
		// Reading your own `.context` is how a Loop Over Items node exposes its
		// `noItemsLeft`/`done` flag, so it is a supported pattern rather than a bug.
		return reference.accessor === 'context' ? 'ok' : 'self';
	}

	if (target.disabled === true) return 'disabled';

	const ancestors = context.graph.ancestorsOf(reference.sourceNodeName);
	return ancestors.has(reference.targetName) ? 'ok' : 'non-ancestor';
}

function forEachProblem(
	context: RuleContext,
	problem: ReferenceProblem,
	handle: (reference: NodeReference) => void,
): void {
	for (const reference of context.references) {
		if (classify(context, reference) === problem) handle(reference);
	}
}

export const brokenNodeReference: Rule = {
	id: 'broken-node-reference',
	severity: 'error',
	description: 'An expression references a node that does not exist in the workflow.',
	check(context) {
		forEachProblem(context, 'missing', (reference) => {
			const suggestion = closestName(reference.targetName, context.nodesByName.keys());
			const hint = suggestion === undefined ? '' : ` Did you mean "${suggestion}"?`;

			context.report({
				nodeName: reference.sourceNodeName,
				path: reference.path,
				message:
					`${reference.syntax} references node "${reference.targetName}", which does not ` +
					`exist in this workflow.${hint}`,
				details: { targetName: reference.targetName, suggestion },
			});
		});
	},
};

export const selfNodeReference: Rule = {
	id: 'self-node-reference',
	severity: 'error',
	description: 'A node references its own output, which is never available to itself.',
	check(context) {
		forEachProblem(context, 'self', (reference) => {
			context.report({
				nodeName: reference.sourceNodeName,
				path: reference.path,
				message:
					`${reference.syntax} references its own node "${reference.targetName}". A node ` +
					'cannot read its own output; use $json to read its input instead.',
				details: { targetName: reference.targetName },
			});
		});
	},
};

export const disabledNodeReference: Rule = {
	id: 'disabled-node-reference',
	severity: 'error',
	description: 'An expression references a disabled node, which produces no data at runtime.',
	check(context) {
		forEachProblem(context, 'disabled', (reference) => {
			context.report({
				nodeName: reference.sourceNodeName,
				path: reference.path,
				message:
					`${reference.syntax} references node "${reference.targetName}", which is ` +
					'disabled. Disabled nodes are skipped at runtime, so this reference resolves to ' +
					'no data.',
				details: { targetName: reference.targetName },
			});
		});
	},
};

export const nonAncestorReference: Rule = {
	id: 'non-ancestor-reference',
	severity: 'error',
	description:
		'An expression references a node that does not run before it, so no data is available.',
	check(context) {
		forEachProblem(context, 'non-ancestor', (reference) => {
			context.report({
				nodeName: reference.sourceNodeName,
				path: reference.path,
				message:
					`${reference.syntax} references node "${reference.targetName}", which is not ` +
					`upstream of "${reference.sourceNodeName}". n8n can only read data from nodes ` +
					'that already ran on the same path, so at runtime this fails with "Referenced ' +
					'node is unexecuted".',
				details: { targetName: reference.targetName },
			});
		});
	},
};
