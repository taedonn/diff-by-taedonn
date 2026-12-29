import { presentableDiff } from '@codemirror/merge';
import type { Comparison, Difference, Span } from './comparison';
import { findGaps, matchSequences } from './match';

export interface TextOptions {
	ignoreWhitespace?: boolean;
	ignoreCase?: boolean;
}

/**
 * Finds the parts that differ in two pieces of text. Returns one span over everything if they have
 * little in common, because scattered matching letters are hard to read.
 */
export function markChanges(
	a: string,
	b: string,
	isSame: (a: string, b: string) => boolean = () => false
): { a: Span[]; b: Span[] } {
	const changes = presentableDiff(a, b, { scanLimit: 500 });
	const changed = changes.reduce((sum, change) => sum + change.toA - change.fromA, 0);
	if (a.length - changed < Math.max(a.length, b.length) * 0.3) {
		return { a: [{ from: 0, to: a.length }], b: [{ from: 0, to: b.length }] };
	}
	const visible = changes.filter(
		({ fromA, toA, fromB, toB }) => !isSame(a.slice(fromA, toA), b.slice(fromB, toB))
	);
	return {
		a: visible.map(({ fromA, toA }) => ({ from: fromA, to: toA })).filter(isNotEmpty),
		b: visible.map(({ fromB, toB }) => ({ from: fromB, to: toB })).filter(isNotEmpty)
	};
}

const isNotEmpty = ({ from, to }: Span) => from < to;

export function shift(spans: readonly Span[], offset: number): Span[] {
	return spans.map(({ from, to }) => ({ from: from + offset, to: to + offset }));
}

/** Position of the start of each line, and of the end of the text plus one. */
function findLineStarts(lines: readonly string[]): number[] {
	const starts = [0];
	for (const line of lines) starts.push(starts[starts.length - 1] + line.length + 1);
	return starts;
}

/** Compares text line by line, then marks what differs inside the changed lines. */
export function compareText(
	a: string,
	b: string,
	{ ignoreWhitespace = false, ignoreCase = false }: TextOptions = {}
): Comparison {
	const normalize = (text: string) => {
		if (ignoreWhitespace) text = text.replace(/\s+/g, '');
		return ignoreCase ? text.toLowerCase() : text;
	};
	const linesA = a.split('\n');
	const linesB = b.split('\n');
	const startsA = findLineStarts(linesA);
	const startsB = findLineStarts(linesB);
	const pairs = matchSequences(linesA.map(normalize), linesB.map(normalize));

	const span = (starts: number[], text: string, [first, end]: [number, number]) => {
		const from = Math.min(starts[first], text.length);
		const to = first === end ? from : starts[end] - 1;
		return { from, to, blankLine: first < end && from === to };
	};

	const differences = findGaps(pairs, linesA.length, linesB.length).map((gap): Difference => {
		const spanA = span(startsA, a, gap.a);
		const spanB = span(startsB, b, gap.b);
		const kind = gap.a[0] === gap.a[1] ? 'added' : gap.b[0] === gap.b[1] ? 'removed' : 'changed';
		const marks =
			kind === 'changed'
				? markChanges(
						a.slice(spanA.from, spanA.to),
						b.slice(spanB.from, spanB.to),
						(partA, partB) => normalize(partA) === normalize(partB)
					)
				: { a: [], b: [] };
		return {
			kind,
			a: { ...spanA, marks: shift(marks.a, spanA.from) },
			b: { ...spanB, marks: shift(marks.b, spanB.from) }
		};
	});

	const aligned = pairs.map(([lineA, lineB]): [number, number] => [startsA[lineA], startsB[lineB]]);

	return { differences, aligned };
}
