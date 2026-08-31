import type { NodeReference } from './expressions';
import type { WorkflowGraph } from './graph';
import type { LintNode, LintWorkflow, Severity } from './types';

/** What a rule hands back; the runner adds the rule id and severity. */
export interface RuleFinding {
	message: string;
	nodeName?: string;
	path?: string;
	details?: Record<string, unknown>;
}

/**
 * Analysis shared by every rule. The graph and the reference scan are each run
 * once per workflow and handed to all rules, so enabling more rules costs
 * almost nothing.
 */
export interface RuleContext {
	workflow: LintWorkflow;
	nodes: LintNode[];
	nodesByName: ReadonlyMap<string, LintNode>;
	graph: WorkflowGraph;
	references: NodeReference[];
	triggers: LintNode[];
	report(finding: RuleFinding): void;
}

export interface Rule {
	id: string;
	/** Default severity, overridable per run through `LintOptions.rules`. */
	severity: Severity;
	description: string;
	check(context: RuleContext): void;
}
