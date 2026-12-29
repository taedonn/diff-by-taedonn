import { diff } from '@codemirror/merge';

export type Pair = [a: number, b: number];

/** The items between two matches: from `a[0]` up to but not including `a[1]`, and the same for b. */
interface Gap {
	a: Pair;
	b: Pair;
}

// Surrogates are left out, because diff never splits them.
const maxCodes = 0xd800 - 2;

/** Pairs up items that occur once on each side, leaving out those that are in a different order. */
function matchUnique(a: readonly unknown[], b: readonly unknown[]): Pair[] {
	const findUnique = (items: readonly unknown[]) => {
		const indexes = new Map<unknown, number>();
		items.forEach((item, index) => indexes.set(item, indexes.has(item) ? -1 : index));
		return indexes;
	};
	const uniqueB = findUnique(b);

	// Longest increasing subsequence of the indexes in B. ends[n] is the last link of the best chain
	// with n + 1 pairs.
	interface Link {
		pair: Pair;
		previous?: Link;
	}
	const ends: Link[] = [];
	for (const [item, indexA] of findUnique(a)) {
		const indexB = uniqueB.get(item) ?? -1;
		if (indexA === -1 || indexB === -1) continue;
		let low = 0;
		let high = ends.length;
		while (low < high) {
			const middle = (low + high) >> 1;
			if (ends[middle].pair[1] < indexB) low = middle + 1;
			else high = middle;
		}
		ends[low] = { pair: [indexA, indexB], previous: ends[low - 1] };
	}
	const pairs: Pair[] = [];
	for (let link = ends.at(-1); link; link = link.previous) pairs.push(link.pair);
	return pairs.reverse();
}

/**
 * Finds the longest list of equal items that are in the same order on both sides. Returns pairs of
 * indexes.
 */
export function matchSequences(a: readonly unknown[], b: readonly unknown[]): Pair[] {
	// Write each distinct item as one character, so that the text diff can compare them. Items that
	// are only on one side never match, so they share a character.
	const inB = new Set(b);
	const codes = new Map<unknown, number>();
	for (const item of a) {
		if (inB.has(item) && !codes.has(item)) codes.set(item, codes.size + 2);
	}
	if (codes.size > maxCodes) {
		// Too many for one character each. Split the lists at items that are easy to match.
		const unique = matchUnique(a, b);
		if (unique.length === 0) return [];
		const others = findGaps(unique, a.length, b.length).flatMap((gap) =>
			matchSequences(a.slice(...gap.a), b.slice(...gap.b)).map(([i, j]): Pair => [
				gap.a[0] + i,
				gap.b[0] + j
			])
		);
		return [...unique, ...others].sort((x, y) => x[0] - y[0]);
	}
	const encode = (items: readonly unknown[], other: number) =>
		items.map((item) => String.fromCharCode(codes.get(item) ?? other)).join('');

	const pairs: Pair[] = [];
	let nextA = 0;
	let nextB = 0;
	const matchUntil = (end: number) => {
		while (nextA < end) pairs.push([nextA++, nextB++]);
	};
	for (const change of diff(encode(a, 0), encode(b, 1), { timeout: 1000 })) {
		matchUntil(change.fromA);
		nextA = change.toA;
		nextB = change.toB;
	}
	matchUntil(a.length);
	return pairs;
}

/** Lists the gaps before, between and after the pairs. */
export function findGaps(pairs: readonly Pair[], lengthA: number, lengthB: number): Gap[] {
	const gaps: Gap[] = [];
	let nextA = 0;
	let nextB = 0;
	for (const [a, b] of [...pairs, [lengthA, lengthB]]) {
		if (a > nextA || b > nextB) gaps.push({ a: [nextA, a], b: [nextB, b] });
		nextA = a + 1;
		nextB = b + 1;
	}
	return gaps;
}
