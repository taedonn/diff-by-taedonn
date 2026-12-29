import {
	Compartment,
	type EditorState,
	type Extension,
	RangeSet,
	RangeSetBuilder,
	StateEffect,
	StateField,
	type Text
} from '@codemirror/state';
import {
	Decoration,
	type DecorationSet,
	EditorView,
	GutterMarker,
	gutterLineClass,
	type ViewUpdate,
	WidgetType
} from '@codemirror/view';
import type { Comparison, Difference, DifferenceSide, Span } from './compare/comparison';

const sides = ['a', 'b'] as const;
export type Side = (typeof sides)[number];

interface Highlights {
	decorations: DecorationSet;
	gutter: RangeSet<GutterMarker>;
	/** Starts of the lines to align with those of the other editor */
	aligned: readonly number[];
}

const noHighlights: Highlights = {
	decorations: Decoration.none,
	gutter: RangeSet.of<GutterMarker>([]),
	aligned: []
};

const differentLine = Decoration.line({ class: 'cm-differentLine' });
const differentText = Decoration.mark({ class: 'cm-differentText' });
const differentGutter = new (class extends GutterMarker {
	override elementClass = 'cm-differentGutter';
})();

const setHighlights = StateEffect.define<Highlights>();
const highlights = StateField.define<Highlights>({
	create: () => noHighlights,
	update(value, transaction) {
		for (const effect of transaction.effects) if (effect.is(setHighlights)) return effect.value;
		if (!transaction.docChanged) return value;
		// Keep the highlights in place while typing, until the texts are compared again.
		return {
			decorations: value.decorations.map(transaction.changes),
			gutter: value.gutter.map(transaction.changes),
			aligned: value.aligned.map((position) => transaction.changes.mapPos(position, 1))
		};
	},
	provide: (field) => [
		EditorView.decorations.from(field, (value) => value.decorations),
		gutterLineClass.from(field, (value) => value.gutter)
	]
});

function buildHighlights(doc: Text, differences: DifferenceSide[], aligned: number[]): Highlights {
	const lines: number[] = [];
	const marks: Span[] = [];
	for (const difference of differences) {
		// A side without text has nothing to highlight, but an added blank line is empty too.
		if (difference.from === difference.to && !difference.blankLine) continue;
		const last = doc.lineAt(difference.to).number;
		for (let n = doc.lineAt(difference.from).number; n <= last; n++) {
			const { from } = doc.line(n);
			if (from > (lines.at(-1) ?? -1)) lines.push(from);
		}
		marks.push(...difference.marks.filter(({ from, to }) => from < to));
	}

	const gutter = new RangeSetBuilder<GutterMarker>();
	for (const from of lines) gutter.add(from, from, differentGutter);
	return {
		decorations: Decoration.set(
			[
				...lines.map((from) => differentLine.range(from)),
				...marks.map(({ from, to }) => differentText.range(from, to))
			],
			true
		),
		gutter: gutter.finish(),
		aligned: aligned.map((position) => doc.lineAt(position).from)
	};
}

/** Fills the space next to lines that are only in the other editor. */
class Spacer extends WidgetType {
	readonly height: number;

	constructor(height: number) {
		super();
		this.height = height;
	}

	override eq(other: Spacer) {
		return this.height === other.height;
	}

	toDOM() {
		const element = document.createElement('div');
		element.className = 'cm-spacer';
		element.style.height = `${this.height}px`;
		return element;
	}

	override updateDOM(element: HTMLElement) {
		element.style.height = `${this.height}px`;
		return true;
	}

	override get estimatedHeight() {
		return this.height;
	}
}

interface SpacerPosition {
	from: number;
	height: number;
}

const setSpacers = StateEffect.define<DecorationSet>();
const spacers = StateField.define<DecorationSet>({
	create: () => Decoration.none,
	update(value, transaction) {
		for (const effect of transaction.effects) if (effect.is(setSpacers)) return effect.value;
		return value.map(transaction.changes);
	},
	provide: (field) => EditorView.decorations.from(field)
});

function listSpacers(state: EditorState): SpacerPosition[] {
	const list: SpacerPosition[] = [];
	for (const iterator = state.field(spacers).iter(); iterator.value; iterator.next()) {
		const { widget } = iterator.value.spec as { widget: Spacer };
		list.push({ from: iterator.from, height: widget.height });
	}
	return list;
}

/** Returns a function that measures where a line would be without spacers. Call it in order. */
function measureWithoutSpacers(view: EditorView, current: SpacerPosition[]) {
	let index = 0;
	let offset = 0;
	return (position: number): number | undefined => {
		// The spacer of the line itself is part of its block, so it does not move the top.
		for (; index < current.length && current[index].from < position; index++) {
			offset += current[index].height;
		}
		const block = view.lineBlockAt(position);
		// Undefined inside folded code.
		return block.from === position ? block.top - offset : undefined;
	};
}

function updateSpacers(view: EditorView, current: SpacerPosition[], next: SpacerPosition[]) {
	const isSame =
		current.length === next.length &&
		current.every(
			({ from, height }, i) => from === next[i].from && Math.abs(height - next[i].height) < 0.5
		);
	if (isSame) return;
	view.dispatch({
		effects: setSpacers.of(
			Decoration.set(
				next.map(({ from, height }) =>
					Decoration.widget({ widget: new Spacer(height), block: true, side: -1 }).range(from)
				)
			)
		)
	});
}

/** Lines between two that are aligned before they are visible */
const alignInterval = 20;

/**
 * Picks the pairs to align before they are visible, because measuring all of them is slow in large
 * texts: those after a difference, and some between them.
 */
function findKeyPairs(aligned: Comparison['aligned'], docA: Text, docB: Text): boolean[] {
	let lastA = 0;
	let lastB = 0;
	return aligned.map(([a, b], i) => {
		const lineA = docA.lineAt(a).number;
		const lineB = docB.lineAt(b).number;
		const isNext = lineA === lastA + 1 && lineB === lastB + 1;
		lastA = lineA;
		lastB = lineB;
		return !isNext || i % alignInterval === 0;
	});
}

const isVisible = ({ viewport }: EditorView, position: number) =>
	position >= viewport.from && position <= viewport.to;

interface Options {
	parents: Record<Side, HTMLElement>;
	docs: Record<Side, string>;
	labels: Record<Side, string>;
	extensions: Extension;
	/** Extensions that can change, see configure() */
	language: Extension;
	/** Replaced means that the whole text was replaced by pasting. */
	onchange: (side: Side, text: string, replaced: boolean) => void;
}

/** Two editors next to each other that highlight differences and keep equal lines aligned. */
export class DiffView {
	readonly #views: Record<Side, EditorView>;
	readonly #language = new Compartment();
	#frame: number | undefined;
	/** For each aligned pair, whether to align it before it is visible */
	#keyPairs: boolean[] = [];

	constructor({ parents, docs, labels, extensions, language, onchange }: Options) {
		const create = (side: Side) =>
			new EditorView({
				parent: parents[side],
				doc: docs[side],
				extensions: [
					extensions,
					highlights,
					spacers,
					EditorView.editorAttributes.of({ class: `cm-side-${side}` }),
					EditorView.contentAttributes.of({ 'aria-label': labels[side] }),
					this.#language.of(language),
					EditorView.updateListener.of((update) => {
						this.#scheduleAlign(update);
						if (update.docChanged) {
							onchange(side, update.state.doc.toString(), isReplacedByPaste(update));
						}
					})
				]
			});
		this.#views = { a: create('a'), b: create('b') };
	}

	setText(side: Side, text: string) {
		const view = this.#views[side];
		if (text === view.state.doc.toString()) return;
		view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
	}

	configure(language: Extension) {
		for (const side of sides) {
			this.#views[side].dispatch({ effects: this.#language.reconfigure(language) });
		}
	}

	/** Highlights the differences. They must belong to the current texts. */
	show(comparison: Comparison | undefined) {
		const { a, b } = this.#views;
		this.#keyPairs = findKeyPairs(comparison?.aligned ?? [], a.state.doc, b.state.doc);
		sides.forEach((side, index) => {
			const view = this.#views[side];
			const value = comparison
				? buildHighlights(
						view.state.doc,
						comparison.differences.map((difference) => difference[side]),
						comparison.aligned.map((pair) => pair[index])
					)
				: noHighlights;
			view.dispatch({ effects: setHighlights.of(value) });
		});
		this.#align(true);
	}

	/** Moves both cursors to a difference and scrolls to it. */
	goTo(difference: Difference) {
		for (const side of sides) {
			this.#views[side].dispatch({ selection: { anchor: difference[side].from } });
		}
		this.scrollTo(difference.kind === 'removed' ? 'a' : 'b', difference);
	}

	scrollTo(side: Side, difference: Difference | number) {
		const position = typeof difference === 'number' ? difference : difference[side].from;
		this.#views[side].dispatch({
			effects: EditorView.scrollIntoView(position, { y: 'center' })
		});
	}

	destroy() {
		if (this.#frame !== undefined) cancelAnimationFrame(this.#frame);
		for (const side of sides) this.#views[side].destroy();
	}

	/**
	 * Line heights are only known once lines were drawn, so align again whenever they change. New
	 * spacers can also bring other lines into view. This stops when the spacers stay the same.
	 */
	#scheduleAlign(update: ViewUpdate) {
		if (!update.heightChanged && !update.viewportChanged && !update.docChanged) return;
		this.#frame ??= requestAnimationFrame(() => {
			this.#frame = undefined;
			this.#align();
		});
	}

	/**
	 * Lines outside the visible part only have an estimated height, which changes with the spacers
	 * around them. Their spacers are kept unless all are requested, or this would never settle.
	 */
	#align(all = false) {
		const { a, b } = this.#views;
		const alignedA = a.state.field(highlights).aligned;
		const alignedB = b.state.field(highlights).aligned;
		const current = { a: listSpacers(a.state), b: listSpacers(b.state) };
		const next: Record<Side, SpacerPosition[]> = { a: [], b: [] };
		const measureA = measureWithoutSpacers(a, current.a);
		const measureB = measureWithoutSpacers(b, current.b);
		const heightsA = new Map(current.a.map(({ from, height }) => [from, height]));
		const heightsB = new Map(current.b.map(({ from, height }) => [from, height]));

		const isMeasured = (i: number) => isVisible(a, alignedA[i]) && isVisible(b, alignedB[i]);
		// Without such a pair, the sides are far apart. Bring them closer first.
		const isClose = alignedA.some((_, i) => isMeasured(i));
		const shouldMeasure = (i: number) => {
			if (all) return this.#keyPairs[i];
			return isClose ? isMeasured(i) : isVisible(a, alignedA[i]) || isVisible(b, alignedB[i]);
		};

		/** Total height of the new spacers in A so far, minus those in B */
		let offset = 0;
		let lastA = -1;
		let lastB = -1;
		const add = (from: Record<Side, number>, heightA: number, heightB: number) => {
			if (heightA > 0) next.a.push({ from: from.a, height: heightA });
			if (heightB > 0) next.b.push({ from: from.b, height: heightB });
			offset += heightA - heightB;
		};
		alignedA.forEach((positionA, i) => {
			const positionB = alignedB[i];
			if (positionA <= lastA || positionB <= lastB) return;
			const from = { a: positionA, b: positionB };
			if (shouldMeasure(i)) {
				const topA = measureA(positionA);
				const topB = measureB(positionB);
				if (topA === undefined || topB === undefined) return;
				const distance = topA - topB + offset;
				if (Math.abs(distance) >= 0.5) add(from, Math.max(-distance, 0), Math.max(distance, 0));
			} else if (!all) {
				add(from, heightsA.get(positionA) ?? 0, heightsB.get(positionB) ?? 0);
			}
			lastA = positionA;
			lastB = positionB;
		});
		updateSpacers(a, current.a, next.a);
		updateSpacers(b, current.b, next.b);
	}
}

function isReplacedByPaste(update: ViewUpdate): boolean {
	if (!update.transactions.some((transaction) => transaction.isUserEvent('input.paste'))) {
		return false;
	}
	let replaced = false;
	update.changes.iterChangedRanges((from, to) => {
		if (from === 0 && to === update.startState.doc.length) replaced = true;
	});
	return replaced;
}
