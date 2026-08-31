import type { LintNode } from './types';

export type ReferenceSyntax = '$()' | '$node[]' | '$items()';

export interface NodeReference {
	/** The node name the expression asks for. */
	targetName: string;
	/** The node whose parameters contain the expression. */
	sourceNodeName: string;
	/** Where in that node the expression sits, e.g. `parameters.options.url`. */
	path: string;
	syntax: ReferenceSyntax;
	/**
	 * The property read straight off the reference, e.g. `item` in
	 * `$('A').item.json.x` or `params` in `$('A').params.url`. Undefined when the
	 * reference is used on its own or followed by something not a plain accessor.
	 *
	 * This distinguishes reads that need the node to have executed from ones that
	 * do not, which is the difference between a real finding and a false alarm.
	 */
	accessor?: string;
}

/** Reads the first `.foo` or `["foo"]` immediately following a reference. */
const ACCESSOR = /^\s*(?:\.\s*([A-Za-z_$][A-Za-z0-9_$]*)|\[\s*(['"])([^'"]*)\2\s*\])/;

function accessorAfter(text: string, index: number): string | undefined {
	const match = ACCESSOR.exec(text.slice(index));
	if (match === null) return undefined;
	return match[1] ?? match[3];
}

/**
 * Each pattern captures the quote character first so the body can match
 * anything up to the *matching* quote, escapes included — node names are free
 * text and regularly contain apostrophes.
 */
const PATTERNS: Array<{ syntax: ReferenceSyntax; pattern: RegExp }> = [
	{ syntax: '$()', pattern: /\$\(\s*(['"])((?:\\.|(?!\1)[^\\])*)\1\s*\)/g },
	{ syntax: '$node[]', pattern: /\$node\s*\[\s*(['"])((?:\\.|(?!\1)[^\\])*)\1\s*\]/g },
	{ syntax: '$items()', pattern: /\$items\s*\(\s*(['"])((?:\\.|(?!\1)[^\\])*)\1/g },
];

const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

/** Guards against runaway recursion if a caller passes a self-referencing object. */
const MAX_DEPTH = 50;

function joinPath(base: string, key: string): string {
	return IDENTIFIER.test(key) ? `${base}.${key}` : `${base}[${JSON.stringify(key)}]`;
}

/**
 * `$('#row')` is more likely jQuery inside an HTML or Code parameter than a node
 * named `#row`. `$node[...]` and `$items(...)` carry no such ambiguity.
 *
 * The scan itself does not act on this: a suppression that keys on the *shape*
 * of a name alone can hide a real reference to a real node, and a dropped
 * reference is a finding that never appears. Callers apply it only once they
 * know no node bears the name — see `classify` in `rules/node-references.ts`.
 */
export function looksLikeSelector(name: string): boolean {
	return name.length === 0 || /^[#.]/.test(name) || /[<>]/.test(name);
}

function forEachString(
	value: unknown,
	path: string,
	depth: number,
	visit: (text: string, path: string) => void,
): void {
	if (depth > MAX_DEPTH) return;

	if (typeof value === 'string') {
		visit(value, path);
	} else if (Array.isArray(value)) {
		value.forEach((entry, index) => forEachString(entry, `${path}[${index}]`, depth + 1, visit));
	} else if (value !== null && typeof value === 'object') {
		for (const [key, entry] of Object.entries(value)) {
			forEachString(entry, joinPath(path, key), depth + 1, visit);
		}
	}
}

/**
 * Extracts every node reference from every node's parameters.
 *
 * All string parameters are scanned, not just `=`-prefixed expressions, because
 * Code nodes hold plain JavaScript in `jsCode` and those `$('...')` calls break
 * on a rename exactly like expressions do.
 */
export function collectNodeReferences(nodes: LintNode[]): NodeReference[] {
	const references: NodeReference[] = [];
	const seen = new Set<string>();

	for (const node of nodes) {
		if (node?.parameters === undefined) continue;

		forEachString(node.parameters, 'parameters', 0, (text, path) => {
			if (!text.includes('$')) return;

			for (const { syntax, pattern } of PATTERNS) {
				// Shared global regexes carry `lastIndex` between strings.
				pattern.lastIndex = 0;
				let match = pattern.exec(text);

				while (match !== null) {
					const targetName = (match[2] ?? '').replace(/\\(.)/g, '$1');
					const accessor = accessorAfter(text, match.index + match[0].length);

					const key = `${node.name} ${path} ${syntax} ${targetName} ${accessor ?? ''}`;
					if (!seen.has(key)) {
						seen.add(key);
						references.push({ targetName, sourceNodeName: node.name, path, syntax, accessor });
					}

					match = pattern.exec(text);
				}
			}
		});
	}

	return references;
}
