<script lang="ts">
	import { untrack } from 'svelte';
	import type { Attachment } from 'svelte/attachments';
	import type { Extension } from '@codemirror/state';
	import { EditorView } from '@codemirror/view';
	import type { Comparison, Difference } from '#lib/compare/comparison.js';
	import { DiffView, type Side } from '#lib/diff-view.js';
	import { editorSetup } from '#lib/editor-setup.js';
	import { darkMode } from '#lib/preferences.svelte.js';

	interface Props {
		a: string;
		b: string;
		/** Extensions that can change, such as highlighting and linting */
		language: Extension;
		labels: Record<Side, string>;
		/** The differences between the current texts, or undefined to show none */
		comparison: Comparison | undefined;
		/** Called when the whole text of a side was replaced by pasting */
		onreplace?: () => void;
	}

	let {
		a = $bindable(),
		b = $bindable(),
		language,
		labels,
		comparison,
		onreplace
	}: Props = $props();

	let view = $state.raw<DiffView>();
	const extensions = $derived([language, EditorView.darkTheme.of(darkMode.on)]);

	const mount: Attachment<HTMLElement> = (element) => {
		const [parentA, parentB] = Array.from(element.children) as HTMLElement[];
		// Read initial values only. The effects below apply later changes without recreating the editors.
		const created = untrack(
			() =>
				new DiffView({
					parents: { a: parentA, b: parentB },
					docs: { a, b },
					labels,
					extensions: [editorSetup, EditorView.lineWrapping],
					language: extensions,
					onchange: (side, text, replaced) => {
						if (side === 'a') a = text;
						else b = text;
						if (replaced) onreplace?.();
					}
				})
		);
		view = created;

		return () => {
			created.destroy();
			view = undefined;
		};
	};

	/** Scrolls to a position in one of the texts. */
	export function scrollTo(side: Side, position: number) {
		view?.scrollTo(side, position);
	}

	/** Moves the cursors to a difference and scrolls to it. */
	export function goTo(difference: Difference) {
		view?.goTo(difference);
	}

	$effect(() => {
		view?.configure(extensions);
	});

	// Before the next effect, because the differences belong to the new texts.
	$effect(() => {
		view?.setText('a', a);
		view?.setText('b', b);
	});

	$effect(() => {
		view?.show(comparison);
	});
</script>

<div class="editors" {@attach mount}>
	<div class="side"></div>
	<div class="side"></div>
</div>

<style>
	/* The editors are as tall as the longer text. DiffTool.svelte scrolls them together. */
	.editors {
		display: flex;
		flex: 1 0 auto;
		/* Keeps the layers of the editors below the titles. */
		isolation: isolate;
	}

	.side {
		display: grid;
		flex: 1 1 0;
		min-width: 0;
	}

	/* Space taken by a floating search panel, which has one row, or two with replace. */
	.side:has(:global(.search-panel)) {
		--panel-space: calc(3.125rem + 2px);
	}

	.side:has(:global(.search-panel.replacing)) {
		--panel-space: calc(5.375rem + 2px);
	}

	/* Both editors make room for the taller panel, so that equal lines stay next to each other. */
	.editors:has(:global(.search-panel)) {
		--search-space: calc(3.125rem + 2px);
	}

	.editors:has(:global(.search-panel.replacing)) {
		--search-space: calc(5.375rem + 2px);
	}

	.side + .side {
		border-left: 1px solid var(--border);
	}
</style>
