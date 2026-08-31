/** Levenshtein distance, two-row variant. */
function editDistance(a: string, b: string): number {
	if (a === b) return 0;
	if (a.length === 0) return b.length;
	if (b.length === 0) return a.length;

	let previous = Array.from({ length: b.length + 1 }, (_, i) => i);

	for (let i = 1; i <= a.length; i++) {
		const current = [i];
		for (let j = 1; j <= b.length; j++) {
			const substitution = previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1);
			current[j] = Math.min(current[j - 1] + 1, previous[j] + 1, substitution);
		}
		previous = current;
	}

	return previous[b.length];
}

/**
 * Best near-match for a name among `candidates`, or undefined if nothing is
 * close. Tuned for the common cause of a broken reference: a node that was
 * renamed slightly, or renamed in one place but not another.
 */
export function closestName(name: string, candidates: Iterable<string>): string | undefined {
	const budget = Math.max(2, Math.floor(name.length / 3));
	let best: string | undefined;
	let bestDistance = Number.POSITIVE_INFINITY;

	for (const candidate of candidates) {
		const distance = editDistance(name.toLowerCase(), candidate.toLowerCase());
		if (distance < bestDistance && distance <= budget) {
			best = candidate;
			bestDistance = distance;
		}
	}

	return best;
}
