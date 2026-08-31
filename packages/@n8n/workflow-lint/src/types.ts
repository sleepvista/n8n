/**
 * Structural types for the subset of an n8n workflow this linter reads.
 *
 * These deliberately do not import from `n8n-workflow`. A linter is handed
 * files that may be hand-edited, partially exported or outright malformed —
 * exactly the inputs `INode` is too strict to describe — and keeping the
 * package dependency-free lets it run anywhere a workflow JSON can be read.
 * Any real n8n workflow object is structurally assignable to `LintWorkflow`.
 */

export type Severity = 'error' | 'warning';

export type RuleSetting = Severity | 'off';

/** One endpoint of a connection, as stored in a workflow's `connections` map. */
export interface LintConnection {
	node: string;
	type: string;
	index?: number;
}

/**
 * Keyed by SOURCE node name, then connection type, then output index. Note that
 * for non-main types (`ai_tool`, `ai_languageModel`, …) the sub-node is the
 * source and the node consuming it is the destination.
 */
export interface LintConnections {
	[sourceNodeName: string]: {
		[connectionType: string]: Array<LintConnection[] | null | undefined> | null | undefined;
	};
}

export interface LintNode {
	name: string;
	type: string;
	id?: string;
	typeVersion?: number;
	position?: [number, number];
	disabled?: boolean;
	parameters?: unknown;
	credentials?: unknown;
}

export interface LintWorkflow {
	id?: string;
	name?: string;
	nodes: LintNode[];
	connections: LintConnections;
	pinData?: Record<string, unknown>;
	settings?: unknown;
}

export interface LintMessage {
	ruleId: string;
	severity: Severity;
	message: string;
	/** The node the finding belongs to, when it is node-specific. */
	nodeName?: string;
	nodeId?: string;
	/** Path to the offending value, e.g. `parameters.options.url`. */
	path?: string;
	/** Machine-readable extras, e.g. the node names forming a cycle. */
	details?: Record<string, unknown>;
}

export interface LintResult {
	messages: LintMessage[];
	errorCount: number;
	warningCount: number;
}

export interface LintOptions {
	/** Override severity per rule id, or switch a rule `off`. */
	rules?: Record<string, RuleSetting>;
	/** Extra node types to treat as triggers, beyond the built-in heuristic. */
	additionalTriggerTypes?: string[];
}
