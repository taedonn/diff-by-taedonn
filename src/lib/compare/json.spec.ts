import { describe, expect, it } from 'vitest';
import { formatJson } from '../formatters/json';
import { compareJson, matchKeyOrder } from './json';

/** Compares in the same way as the page. Lists each difference as [kind, path]. */
function list(a: unknown, b: unknown, ignoreKeyOrder = true) {
	const write = (value: unknown) =>
		formatJson(typeof value === 'string' ? value : JSON.stringify(value));
	const textA = write(a);
	const textB = ignoreKeyOrder ? formatJson(matchKeyOrder(textA, write(b))) : write(b);
	const { differences } = compareJson(textA, textB, ignoreKeyOrder);
	return differences.map(({ kind, path }) => [kind, path]);
}

describe('compareJson', () => {
	it('finds added, removed and changed members at any depth', () => {
		expect(
			list({ a: 1, b: { c: [1, 2], old: true } }, { a: '1', b: { c: [1, 3], new: true } })
		).toEqual([
			['changed', 'a'],
			['changed', 'b.c[1]'],
			['removed', 'b.old'],
			['added', 'b.new']
		]);
	});

	it('ignores key order at any depth unless told otherwise', () => {
		const a = { x: 1, y: [{ p: 1, q: 2 }] };
		const b = { y: [{ q: 2, p: 1 }], x: 1 };
		expect(list(a, b)).toEqual([]);
		expect(list(a, b, false)).not.toEqual([]);
	});

	it('does not count moved keys that were edited after ordering', () => {
		const { differences } = compareJson('{"a":1,"b":2,"c":3}', '{"b":2,"a":1,"c":4}');
		expect(differences.map(({ path }) => path)).toEqual(['c']);
	});

	it('compares values, not their spelling', () => {
		expect(list('[1.0, 1e2, "\\u00e9\\/", -0, 0.50]', '[1, 100, "é/", 0, 5e-1]')).toEqual([]);
	});

	it('tells large integers apart', () => {
		expect(list('[12345678901234567890]', '[12345678901234567891]')).toEqual([['changed', '[0]']]);
	});

	it('tells types apart', () => {
		expect(list('[1, null, "true", {}]', '["1", "null", true, []]')).toHaveLength(4);
	});

	it('finds a removed array element instead of changing all that follow', () => {
		expect(list([1, 2, 3, 4], [2, 3, 4])).toEqual([['removed', '[0]']]);
	});

	it('pairs the most similar elements when others were removed', () => {
		const users = [
			{ id: 1, name: 'Kim', age: 20 },
			{ id: 2, name: 'Lee', age: 30 }
		];
		expect(list(users, [{ id: 2, name: 'Lee', age: 31 }])).toEqual([
			['removed', '[0]'],
			['changed', '[0].age']
		]);
	});

	it('compares repeated keys one by one', () => {
		expect(list('{"a":1,"a":2}', '{"a":1,"a":3}')).toEqual([['changed', 'a']]);
		expect(list('{"a":1,"a":2}', '{"a":2,"a":1}')).toHaveLength(2);
	});

	it('writes unusual keys in brackets', () => {
		expect(list({ 'a b': 1, 이름: 1 }, { 'a b': 2, 이름: 2 })).toEqual([
			['changed', '["a b"]'],
			['changed', '이름']
		]);
	});

	it('compares values without a container', () => {
		expect(list('1', '2')).toEqual([['changed', '']]);
	});

	it('returns the exact text of each difference', () => {
		const a = '{\n  "a": 1\n}';
		const b = '{\n  "a": 2,\n  "b": [\n    1\n  ]\n}';
		const [changed, added] = compareJson(a, b).differences;
		expect(a.slice(changed.a.from, changed.a.to)).toBe('1');
		expect(b.slice(changed.b.from, changed.b.to)).toBe('2');
		expect(b.slice(added.b.from, added.b.to)).toBe('"b": [\n    1\n  ]');
		expect(added.b.marks).toEqual([]);
		expect(added.a).toMatchObject({ from: a.length - 2, to: a.length - 2 });
	});

	it('handles large files quickly', () => {
		const items = Array.from({ length: 20_000 }, (_, id) => ({ id, name: `Item ${id}` }));
		const changed = items.filter(({ id }) => id !== 10).map((item) => ({ ...item }));
		changed[15_000].name = 'Changed';
		expect(list(items, changed)).toEqual([
			['removed', '[10]'],
			['changed', '[15000].name']
		]);
	});
});

describe('matchKeyOrder', () => {
	it('follows the order of A and keeps new keys behind the key before them', () => {
		expect(matchKeyOrder('{"a":1,"b":2,"c":3}', '{ "c": 3, "new": 0, "a": 1.0 }')).toBe(
			'{"a":1.0,"c":3,"new":0}'
		);
	});
});
