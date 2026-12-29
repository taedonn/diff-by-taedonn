export interface Span {
	from: number;
	to: number;
}

/** One side of a difference. An empty span marks where the text of the other side is missing. */
export interface DifferenceSide extends Span {
	/** The exact text that differs. Empty if the lines differ as a whole. */
	marks: readonly Span[];
	/** Tells a blank line, which is empty too, from missing text */
	blankLine?: boolean;
}

export interface Difference {
	kind: 'added' | 'removed' | 'changed';
	a: DifferenceSide;
	b: DifferenceSide;
	/** Where it is, such as `users[1].name` */
	path?: string;
}

export interface Comparison {
	/** In the order of the text */
	differences: Difference[];
	/** Positions in A and B whose lines belong next to each other, in the order of the text */
	aligned: [a: number, b: number][];
}
