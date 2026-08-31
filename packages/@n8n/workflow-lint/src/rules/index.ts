import {
	brokenNodeReference,
	disabledNodeReference,
	nonAncestorReference,
	selfNodeReference,
} from './node-references';
import {
	danglingConnection,
	duplicateNodeName,
	malformedNode,
	missingTrigger,
	pinnedData,
	unboundedLoop,
	unreachableNode,
} from './structure';
import type { Rule } from '../rule';

/** Registration order, which is also the order findings are produced in. */
export const ALL_RULES: readonly Rule[] = [
	malformedNode,
	duplicateNodeName,
	danglingConnection,
	brokenNodeReference,
	selfNodeReference,
	disabledNodeReference,
	nonAncestorReference,
	missingTrigger,
	unreachableNode,
	unboundedLoop,
	pinnedData,
];

export const RULE_IDS: readonly string[] = ALL_RULES.map((rule) => rule.id);

export {
	brokenNodeReference,
	danglingConnection,
	disabledNodeReference,
	duplicateNodeName,
	malformedNode,
	missingTrigger,
	nonAncestorReference,
	pinnedData,
	selfNodeReference,
	unboundedLoop,
	unreachableNode,
};
