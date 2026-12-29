import { describe, expect, it } from 'vitest';
import { compareText, type TextOptions } from './text';

/** Lists each difference as [kind, text in A, text in B]. */
function list(a: string, b: string, options?: TextOptions) {
	return compareText(a, b, options).differences.map((difference) => [
		difference.kind,
		a.slice(difference.a.from, difference.a.to),
		b.slice(difference.b.from, difference.b.to)
	]);
}

describe('compareText', () => {
	it.each([
		['equal text', 'x\ny', 'x\ny', []],
		['an added line', 'x\nz', 'x\ny\nz', [['added', '', 'y']]],
		['a line added at the start', 'x', 'w\nx', [['added', '', 'w']]],
		['a line added at the end', 'x', 'x\ny', [['added', '', 'y']]],
		['a removed line', 'x\ny\nz', 'x\nz', [['removed', 'y', '']]],
		['a changed line', 'x\ny\nz', 'x\nyy\nz', [['changed', 'y', 'yy']]],
		[
			'several differences',
			'a\nb\nc\nd',
			'b\nc\ne\nd',
			[
				['removed', 'a', ''],
				['added', '', 'e']
			]
		],
		['a blank line', 'x\ny', 'x\n\ny', [['added', '', '']]]
	])('finds %s', (_, a, b, expected) => {
		expect(list(a, b)).toEqual(expected);
	});

	it('marks the words that differ', () => {
		const a = 'The quick brown fox jumps';
		const b = 'The quick red fox jumps';
		const [difference] = compareText(a, b).differences;
		expect(difference.a.marks.map(({ from, to }) => a.slice(from, to))).toEqual(['brown']);
		expect(difference.b.marks.map(({ from, to }) => b.slice(from, to))).toEqual(['red']);
	});

	it('can ignore whitespace and case', () => {
		const a = 'if (x)\n\tReturn y';
		const b = 'if ( x )\n    return y';
		expect(list(a, b)).toHaveLength(1);
		expect(list(a, b, { ignoreWhitespace: true })).toEqual([
			['changed', '\tReturn y', '    return y']
		]);
		expect(list(a, b, { ignoreWhitespace: true, ignoreCase: true })).toEqual([]);
	});

	it('does not mark ignored parts of a changed line', () => {
		const a = 'one  two three four';
		const [difference] = compareText(a, 'one two three five', {
			ignoreWhitespace: true
		}).differences;
		expect(difference.a.marks.map(({ from, to }) => a.slice(from, to))).toEqual(['four']);
	});

	it('aligns the lines after a difference', () => {
		expect(compareText('x\nz', 'x\ny\nz').aligned).toContainEqual([2, 4]);
	});

	it('handles large files quickly', () => {
		const lines = Array.from({ length: 100_000 }, (_, i) => `line ${i}`);
		const changed = lines.with(50_000, 'changed').toSpliced(10, 1);
		expect(list(lines.join('\n'), changed.join('\n'))).toEqual([
			['removed', 'line 10', ''],
			['changed', 'line 50000', 'changed']
		]);
	});
});
