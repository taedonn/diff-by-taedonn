import { parseTree, type Node } from 'jsonc-parser';
import type { Comparison, Difference, DifferenceSide, Span } from './comparison';
import { findGaps, matchSequences, type Pair } from './match';
import { markChanges, shift } from './text';

/** Arrays with more possible pairs than this are paired by position, which is faster. */
const maxComparedPairs = 250_000;
/** Longer strings show which part of them differs. */
const longString = 24;

/** Writes numbers in one way, so that 1.0 equals 1, without losing digits of large ones. */
function normalizeNumber(text: string): string {
	const match = /^(-?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(text);
	if (!match) return text;
	const [, sign, integer, fraction = '', exponent = '0'] = match;
	const digits = (integer + fraction).replace(/^0+/, '');
	const significant = digits.replace(/0+$/, '');
	if (significant === '') return '0';
	const power = Number(exponent) - fraction.length + digits.length - significant.length;
	return `${sign}${significant}e${power}`;
}

interface Member {
	/** The key, and which one it is if the object repeats the key */
	id: string;
	key: string;
	value: Node;
	/** The whole member, or the element of an array */
	node: Node;
}

/** Parses two JSON texts and compares the values in them. */
class JsonPair {
	readonly rootA: Node;
	readonly rootB: Node;
	readonly #ignoreKeyOrder: boolean;
	readonly #ids = new Map<string, number>();
	readonly #nodeIds = new Map<Node, number>();
	readonly #members = new Map<Node, Member[]>();

	constructor(a: string, b: string, ignoreKeyOrder: boolean) {
		const rootA = parseTree(a, [], { disallowComments: true });
		const rootB = parseTree(b, [], { disallowComments: true });
		if (!rootA || !rootB) throw new Error('Not valid JSON.');
		this.rootA = rootA;
		this.rootB = rootB;
		this.#ignoreKeyOrder = ignoreKeyOrder;
		this.#identify(rootA, a);
		this.#identify(rootB, b);
	}

	/** Gives equal values the same number, so that comparing them later is instant. */
	#identify(node: Node, text: string): number {
		let description: string;
		if (node.type === 'object') {
			const members = this.members(node).map(
				({ id, value }) => `${this.#number(id)}:${this.#identify(value, text)}`
			);
			if (this.#ignoreKeyOrder) members.sort();
			description = `{${members.join()}}`;
		} else if (node.type === 'array') {
			description = `[${(node.children ?? []).map((child) => this.#identify(child, text)).join()}]`;
		} else if (node.type === 'number') {
			// The parsed value would lose digits of large numbers.
			description = normalizeNumber(text.slice(node.offset, end(node)));
		} else if (node.type === 'string') {
			description = `"${String(node.value)}`; // The quote tells it from other types.
		} else {
			description = String(node.value);
		}
		const id = this.#number(description);
		this.#nodeIds.set(node, id);
		return id;
	}

	/** Returns the same number for the same text. */
	#number(text: string): number {
		let number = this.#ids.get(text);
		if (number === undefined) this.#ids.set(text, (number = this.#ids.size));
		return number;
	}

	id(node: Node): number | undefined {
		return this.#nodeIds.get(node);
	}

	isEqual(a: Node, b: Node): boolean {
		return this.id(a) === this.id(b);
	}

	/** Lists the members of an object or the elements of an array. */
	members(node: Node): Member[] {
		let members = this.#members.get(node);
		if (members) return members;
		const counts = new Map<string, number>();
		members = (node.children ?? []).map((child, index) => {
			if (node.type === 'array') return { id: String(index), key: '', value: child, node: child };
			const [keyNode, value] = child.children ?? [];
			const key = String(keyNode.value);
			const count = counts.get(key) ?? 0;
			counts.set(key, count + 1);
			return { id: `${count} ${key}`, key, value, node: child };
		});
		this.#members.set(node, members);
		return members;
	}

	/** Pairs up array elements: equal ones first, then the most similar ones between them. */
	matchElements(a: Node, b: Node): Pair[] {
		const elementsA = a.children ?? [];
		const elementsB = b.children ?? [];
		const equal = matchSequences(
			elementsA.map((node) => this.id(node)),
			elementsB.map((node) => this.id(node))
		);
		const similar = findGaps(equal, elementsA.length, elementsB.length).flatMap((gap) =>
			this.#matchSimilar(elementsA.slice(...gap.a), elementsB.slice(...gap.b)).map(
				([i, j]): Pair => [gap.a[0] + i, gap.b[0] + j]
			)
		);
		return [...equal, ...similar].sort((x, y) => x[0] - y[0]);
	}

	#matchSimilar(a: Node[], b: Node[]): Pair[] {
		const count = Math.min(a.length, b.length);
		if (a.length === b.length || a.length * b.length > maxComparedPairs) {
			return Array.from({ length: count }, (_, i) => [i, i]);
		}
		// best[i][j] is the highest total similarity of a from i on and b from j on.
		const best = Array.from({ length: a.length + 1 }, () => new Float64Array(b.length + 1));
		const scores = a.map((nodeA) => b.map((nodeB) => this.#similarity(nodeA, nodeB)));
		for (let i = a.length - 1; i >= 0; i--) {
			for (let j = b.length - 1; j >= 0; j--) {
				best[i][j] = Math.max(best[i + 1][j], best[i][j + 1], best[i + 1][j + 1] + scores[i][j]);
			}
		}
		const pairs: Pair[] = [];
		for (let i = 0, j = 0; i < a.length && j < b.length;) {
			if (best[i][j] === best[i + 1][j + 1] + scores[i][j]) pairs.push([i++, j++]);
			else if (best[i][j] === best[i + 1][j]) i++;
			else j++;
		}
		return pairs;
	}

	/** From just above 0 to 1. Never 0, so that as many elements as possible are paired. */
	#similarity(a: Node, b: Node): number {
		if (a.type !== b.type) return 0.01;
		if (a.type !== 'object') return 0.02;
		const membersA = this.members(a);
		const membersB = new Map(this.members(b).map(({ id, value }) => [id, value]));
		let shared = 0;
		for (const { id, value } of membersA) {
			const other = membersB.get(id);
			if (other) shared += this.isEqual(value, other) ? 1 : 0.1;
		}
		return 0.02 + (0.98 * shared) / Math.max(membersA.length, membersB.size, 1);
	}
}

const end = (node: Node) => node.offset + node.length;

/**
 * Puts the keys of B in the order they have in A, so that equal members are next to each other.
 * Returns B without its whitespace. Both inputs must be valid JSON.
 */
export function matchKeyOrder(a: string, b: string): string {
	const pair = new JsonPair(a, b, true);

	function write(nodeA: Node | undefined, nodeB: Node): string {
		if (nodeB.type === 'object') {
			const members = pair
				.members(nodeB)
				.map((member) => ({ member, other: undefined as Node | undefined }));
			const ordered = nodeA?.type === 'object' ? order(nodeA, members) : members;
			const parts = ordered.map(({ member, other }) => {
				const key = member.node.children?.[0];
				return `${key ? b.slice(key.offset, end(key)) : ''}:${write(other, member.value)}`;
			});
			return `{${parts.join()}}`;
		}
		if (nodeB.type === 'array') {
			const others = new Map<number, Node | undefined>();
			if (nodeA?.type === 'array') {
				for (const [i, j] of pair.matchElements(nodeA, nodeB)) others.set(j, nodeA.children?.[i]);
			}
			return `[${(nodeB.children ?? []).map((node, j) => write(others.get(j), node)).join()}]`;
		}
		return b.slice(nodeB.offset, end(nodeB));
	}

	/** Members that are only in B stay behind the member they follow now. */
	function order<T extends { member: Member; other: Node | undefined }>(nodeA: Node, members: T[]) {
		const membersA = new Map(pair.members(nodeA).map(({ id, value }) => [id, value]));
		const start: T[] = [];
		const groups = new Map<string, T[]>();
		let group = start;
		for (const item of members) {
			item.other = membersA.get(item.member.id);
			if (item.other) groups.set(item.member.id, (group = [item]));
			else group.push(item);
		}
		return [...start, ...[...membersA.keys()].flatMap((id) => groups.get(id) ?? [])];
	}

	return write(pair.rootA, pair.rootB);
}

/** Extends a path in the way it would be written in JavaScript. */
function extendPath(path: string, container: Node, member: Member): string {
	if (container.type === 'array') return `${path}[${member.id}]`;
	if (!/^[\p{L}_$][\p{L}\p{N}_$]*$/u.test(member.key)) {
		return `${path}[${JSON.stringify(member.key)}]`;
	}
	return path === '' ? member.key : `${path}.${member.key}`;
}

/** Whether the lines of the span contain nothing else, except for a comma. */
function fillsLines(text: string, { from, to }: Span): boolean {
	const lineStart = text.lastIndexOf('\n', from - 1) + 1;
	const lineEnd = text.indexOf('\n', to);
	return (
		text.slice(lineStart, from).trim() === '' &&
		/^\s*,?\s*$/.test(text.slice(to, lineEnd === -1 ? text.length : lineEnd))
	);
}

/**
 * Compares two JSON texts by value: whitespace, escape sequences and spellings such as 1 and 1.0
 * make no difference. Both must be valid.
 */
export function compareJson(a: string, b: string, ignoreKeyOrder = true): Comparison {
	const pair = new JsonPair(a, b, ignoreKeyOrder);
	const differences: Difference[] = [];
	const aligned: [number, number][] = [];

	function whole(text: string, node: Node): DifferenceSide {
		const span = { from: node.offset, to: end(node) };
		return { ...span, marks: fillsLines(text, span) ? [] : [span] };
	}

	/** Where a member would be, if it were in this container: behind the member at index - 1. */
	function missing(
		text: string,
		container: Node,
		members: Member[],
		index: number
	): DifferenceSide {
		let position = index > 0 ? end(members[index - 1].node) : container.offset + 1;
		if (index > 0 && text[position] === ',') position++;
		return { from: position, to: position, marks: [] };
	}

	function compareChanged(nodeA: Node, nodeB: Node, path: string) {
		const spanA = { from: nodeA.offset, to: end(nodeA) };
		const spanB = { from: nodeB.offset, to: end(nodeB) };
		let marks = { a: [spanA], b: [spanB] };
		if (
			nodeA.type === 'string' &&
			nodeB.type === 'string' &&
			Math.min(nodeA.length, nodeB.length) > longString
		) {
			const parts = markChanges(a.slice(spanA.from, spanA.to), b.slice(spanB.from, spanB.to));
			marks = { a: shift(parts.a, spanA.from), b: shift(parts.b, spanB.from) };
		}
		differences.push({
			kind: 'changed',
			a: { ...spanA, marks: marks.a },
			b: { ...spanB, marks: marks.b },
			path
		});
	}

	function alignEqual(nodeA: Node, nodeB: Node) {
		if (!nodeA.children?.length) return;
		const breaksA = lineBreaks(a, nodeA);
		const breaksB = lineBreaks(b, nodeB);
		// Different if a key order is ignored, or before formatting.
		if (breaksA.length !== breaksB.length) return;
		breaksA.forEach((position, i) => aligned.push([position, breaksB[i]]));
	}

	function compare(nodeA: Node, nodeB: Node, path: string) {
		if (pair.isEqual(nodeA, nodeB)) return alignEqual(nodeA, nodeB);
		const isContainer = nodeA.type === 'object' || nodeA.type === 'array';
		if (nodeA.type !== nodeB.type || !isContainer) return compareChanged(nodeA, nodeB, path);

		const membersA = pair.members(nodeA);
		const membersB = pair.members(nodeB);
		const pairs =
			nodeA.type === 'array'
				? pair.matchElements(nodeA, nodeB)
				: matchSequences(
						membersA.map(({ id }) => id),
						membersB.map(({ id }) => id)
					);

		// Members can only be out of order here if the text was edited after its keys were ordered.
		const isMoved = (member: Member, others: Member[]) =>
			ignoreKeyOrder &&
			nodeA.type === 'object' &&
			others.some(({ id, value }) => id === member.id && pair.isEqual(value, member.value));

		let next = 0;
		for (const gap of [...findGaps(pairs, membersA.length, membersB.length), undefined]) {
			for (
				;
				next < pairs.length && (!gap || pairs[next][0] < gap.a[0] || pairs[next][1] < gap.b[0]);
				next++
			) {
				const memberA = membersA[pairs[next][0]];
				const memberB = membersB[pairs[next][1]];
				aligned.push([memberA.node.offset, memberB.node.offset]);
				compare(memberA.value, memberB.value, extendPath(path, nodeB, memberB));
			}
			if (!gap) break;
			for (const member of membersA.slice(...gap.a)) {
				if (isMoved(member, membersB)) continue;
				differences.push({
					kind: 'removed',
					a: whole(a, member.node),
					b: missing(b, nodeB, membersB, gap.b[0]),
					path: extendPath(path, nodeA, member)
				});
			}
			for (const member of membersB.slice(...gap.b)) {
				if (isMoved(member, membersA)) continue;
				differences.push({
					kind: 'added',
					a: missing(a, nodeA, membersA, gap.a[1]),
					b: whole(b, member.node),
					path: extendPath(path, nodeB, member)
				});
			}
		}
		aligned.push([end(nodeA) - 1, end(nodeB) - 1]);
	}

	compare(pair.rootA, pair.rootB, '');
	return { differences, aligned };
}

/** Positions of the starts of the lines in a value, except for the first one. */
function lineBreaks(text: string, node: Node): number[] {
	const positions: number[] = [];
	const to = end(node);
	for (let i = text.indexOf('\n', node.offset); i !== -1 && i < to; i = text.indexOf('\n', i + 1)) {
		positions.push(i + 1);
	}
	return positions;
}
