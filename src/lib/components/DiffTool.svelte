<script lang="ts">
	import { tick, untrack, type Snippet } from 'svelte';
	import { linter, lintGutter } from '@codemirror/lint';
	import { Prec, type Extension } from '@codemirror/state';
	import { EditorView, keymap } from '@codemirror/view';
	import type { Comparison, Difference } from '#lib/compare/comparison.js';
	import type { Side } from '#lib/diff-view.js';
	import { FormatError } from '#lib/formatters/error.js';
	import { icons } from '#lib/icons.js';
	import { editorHeight } from '#lib/preferences.svelte.js';
	import { siteName } from '#lib/site.js';
	import DiffEditor from './DiffEditor.svelte';
	import Icon from './Icon.svelte';
	import ResizeHandle from './ResizeHandle.svelte';
	import Tooltip from './Tooltip.svelte';

	const privacy = 'Your input is never sent to a server.';
	const sides: readonly Side[] = ['a', 'b'];
	const labels = { a: 'Original', b: 'Changed' };
	/** Time without typing before the texts are compared again, in milliseconds */
	const updateDelay = 250;

	type Texts = Record<Side, string>;

	interface Props {
		name: string;
		/** Path data from icons.ts */
		icon: string;
		description: string;
		/** File types offered by the file picker */
		accept?: string;
		language?: Extension;
		/** Formats one text before comparing, so that its layout makes no difference */
		format?: (text: string) => string | Promise<string>;
		/** Rewrites the formatted changed text to be more like the original one */
		arrange?: (original: string, changed: string) => string;
		compare: (original: string, changed: string) => Comparison;
		/** Finds the first syntax error, to mark errors while typing */
		findError?: (text: string) => Pick<FormatError, 'message' | 'from' | 'to'> | undefined;
		/** Extra options for a specific tool */
		options?: Snippet;
	}

	let {
		name,
		icon,
		description,
		accept,
		language = [],
		format,
		arrange,
		compare,
		findError,
		options
	}: Props = $props();

	let editor = $state<{
		scrollTo: (side: Side, position: number) => void;
		goTo: (difference: Difference) => void;
	}>();
	let editorArea = $state<HTMLElement>();
	/** Heights of the parts that stay on screen while the page scrolls, in pixels */
	let toolbarHeight = $state(0);
	let titlesHeight = $state(0);
	let statusHeight = $state(0);
	let fileInputs = $state<Partial<Record<Side, HTMLInputElement>>>({});
	const texts = $state<Texts>({ a: '', b: '' });
	let error = $state('');
	let notice = $state('');
	const title = $derived(`${name} Diff · ${siteName}`);
	const summary = $derived(`${description} ${privacy}`);
	const isBlank = (text: string) => text.trim() === '';
	const incomplete = $derived(isBlank(texts.a) || isBlank(texts.b));

	/** Undefined until Compare is used. After that, it follows every edit. */
	let comparison = $state.raw<Comparison>();
	/** Whether the text was edited into something that cannot be compared */
	let outdated = $state(false);
	/** Index of the difference that was last scrolled to */
	let current = $state<number>();
	const differences = $derived(comparison?.differences ?? []);
	const currentDifference = $derived(current === undefined ? undefined : differences[current]);
	const counts = $derived(
		(['added', 'removed', 'changed'] as const)
			.map((kind) => ({ kind, count: differences.filter((d) => d.kind === kind).length }))
			.filter(({ count }) => count > 0)
	);
	const symbols = { added: '+', removed: '−', changed: '~' };

	/** The texts before and after they were formatted, to start over when an option changes. */
	let formatted: { from: Texts; to: Texts } | undefined;
	/** The texts that the comparison belongs to, or undefined after an edit */
	let compared: Texts | undefined;
	const isSame = (x: Texts | undefined, y: Texts) => x?.a === y.a && x.b === y.b;

	const extensions = $derived([
		language,
		findError
			? [
					Prec.high(lintGutter()), // Left of the line numbers
					linter((view) => {
						const content = view.state.doc.toString();
						// Do not report an empty document as an error.
						const found = isBlank(content) ? undefined : findError(content);
						return found ? [{ ...found, severity: 'error' }] : [];
					})
				]
			: [],
		// Keeps the cursor out from under them.
		EditorView.scrollMargins.of(() => ({
			top: (editorHeight.value ? 0 : toolbarHeight) + titlesHeight,
			bottom: editorHeight.value ? 0 : statusHeight
		})),
		Prec.highest(
			keymap.of([
				{
					key: 'Mod-Enter',
					run: () => {
						if (!incomplete) void run();
						return true;
					}
				}
			])
		)
	]);

	/** The action that just succeeded. Its button shows a check mark for a moment. */
	let done = $state<keyof typeof doneMessages>();
	let doneTimer: ReturnType<typeof setTimeout> | undefined;
	const doneMessages = { compare: 'Compared.', a: 'Copied.', b: 'Copied.' };

	function clearMessages() {
		error = '';
		notice = '';
	}

	function succeed(action: keyof typeof doneMessages) {
		clearMessages();
		done = action;
		clearTimeout(doneTimer);
		doneTimer = setTimeout(() => (done = undefined), 800);
	}

	function fail(message: string) {
		clearMessages();
		done = undefined;
		error = message;
	}

	function describeError(cause: unknown): string {
		// The parsers are recursive, so only extremely nested texts get here.
		if (cause instanceof RangeError) return 'The text is nested too deeply to compare.';
		return cause instanceof Error ? cause.message : String(cause);
	}

	/** Formats and compares the texts. */
	async function run() {
		const input = { ...texts };
		const from = formatted && isSame(formatted.to, input) ? formatted.from : input;
		const to = { ...from };
		for (const side of sides) {
			try {
				if (format) to[side] = await format(from[side]);
			} catch (cause) {
				if (!isSame(input, texts)) return;
				fail(`${labels[side]}: ${describeError(cause)}`);
				// The position is only right if the text on screen is the one that was formatted.
				if (cause instanceof FormatError && from[side] === input[side]) {
					editor?.scrollTo(side, cause.from);
				}
				return;
			}
		}
		if (!isSame(input, texts)) return; // Edited in the meantime. Do not overwrite the changes.

		try {
			if (arrange) to.b = arrange(to.a, to.b);
			// Line breaks in the editor are always \n.
			for (const side of sides) to[side] = to[side].replace(/\r\n?/g, '\n');
			const result = compare(to.a, to.b);
			formatted = { from, to };
			compared = { ...to };
			Object.assign(texts, to);
			comparison = result;
			outdated = false;
			current = undefined;
			succeed('compare');
			if (result.differences.length > 0) {
				await tick();
				goTo(0);
			}
		} catch (cause) {
			fail(describeError(cause));
		}
	}

	// Follow edits, without formatting text that is being typed.
	$effect(() => {
		const input = { ...texts };
		if (!untrack(() => comparison) || isSame(compared, input)) return;
		// Undoing the edit has to compare again too, because highlights in deleted text are lost.
		compared = undefined;
		if (incomplete) {
			comparison = undefined;
			return;
		}
		const timer = setTimeout(() => {
			try {
				outdated = sides.some((side) => findError?.(input[side]));
				if (outdated) return;
				comparison = compare(input.a, input.b);
				compared = input;
				current = undefined;
			} catch (cause) {
				comparison = undefined;
				fail(describeError(cause));
			}
		}, updateDelay);
		return () => clearTimeout(timer);
	});

	// Compare again when an option changes.
	$effect(() => {
		void [format, arrange, compare];
		untrack(() => {
			if (comparison) void run();
		});
	});

	function goTo(index: number) {
		current = index;
		editor?.goTo(differences[index]);
	}

	function step(direction: 1 | -1) {
		const start = current ?? (direction === 1 ? -1 : 0);
		goTo((start + direction + differences.length) % differences.length);
	}

	async function copy(side: Side) {
		try {
			await navigator.clipboard.writeText(texts[side]);
			succeed(side);
		} catch {
			fail('Could not copy to the clipboard.');
		}
	}

	async function openFile(side: Side, event: Event & { currentTarget: HTMLInputElement }) {
		const input = event.currentTarget;
		const file = input.files?.[0];
		if (!file) return;
		try {
			texts[side] = await file.text();
			clearMessages();
			notice = `Opened ${file.name}.`;
			if (comparison && !incomplete) await run();
		} catch {
			fail('Could not read the file.');
		}
		input.value = ''; // Allow the same file to be selected again.
	}

	function swap() {
		[texts.a, texts.b] = [texts.b, texts.a];
		clearMessages();
		if (comparison) void run();
	}

	function clear() {
		texts.a = texts.b = '';
		comparison = undefined;
		clearMessages();
	}
</script>

<svelte:head>
	<title>{title}</title>
	<meta name="description" content={summary} />
	<meta property="og:title" content={title} />
	<meta property="og:description" content={summary} />
</svelte:head>

<div class="intro">
	<span class="tile"><Icon path={icon} size={24} /></span>
	<div>
		<h1>{name} Diff</h1>
		<p>
			{description}
			<span class="privacy"><Icon path={icons.lock} size={14} />{privacy}</span>
		</p>
	</div>
</div>

<div class="toolbar" bind:offsetHeight={toolbarHeight}>
	<button class="primary" disabled={incomplete} onclick={run}>
		<Icon path={done === 'compare' ? icons.success : icons.compare} size={15} />Compare
	</button>
	<button disabled={texts.a === '' && texts.b === ''} onclick={swap}>
		<Icon path={icons.swap} size={15} />Swap
	</button>
	<button class="minor" disabled={texts.a === '' && texts.b === ''} onclick={clear}>
		<Icon path={icons.clear} size={15} />Clear
	</button>
	{@render options?.()}

	{#if comparison}
		<div class={['result', outdated && 'outdated']}>
			<span class="summary" role="status">
				{#if outdated}
					Fix the syntax error to update
				{:else if differences.length === 0}
					<span class="same"><Icon path={icons.success} />No differences</span>
				{:else}
					{differences.length.toLocaleString('en')}
					{differences.length === 1 ? 'difference' : 'differences'}
					{#each counts as { kind, count } (kind)}
						<span class={['count', kind]}>
							<span aria-hidden="true">{symbols[kind]}{count.toLocaleString('en')}</span>
							<span class="visually-hidden">{count} {kind}</span>
						</span>
					{/each}
				{/if}
			</span>
			{#if differences.length > 0}
				<button
					class="square"
					aria-label="Previous difference"
					disabled={outdated}
					onclick={() => step(-1)}
				>
					<Icon path={icons.previous} size={15} />
					<Tooltip text="Previous difference" />
				</button>
				<button
					class="square"
					aria-label="Next difference"
					disabled={outdated}
					onclick={() => step(1)}
				>
					<Icon path={icons.next} size={15} />
					<Tooltip text="Next difference" />
				</button>
			{/if}
		</div>
	{/if}
</div>

{#if error}
	<div class="error" role="alert">
		<Icon path={icons.error} />
		<span>{error}</span>
		<button aria-label="Dismiss error" onclick={() => (error = '')}>
			<Icon path={icons.close} />
			<Tooltip text="Dismiss" />
		</button>
	</div>
{/if}

<div
	class={['editor-area', editorHeight.value && 'resized']}
	style:height={editorHeight.value && `${editorHeight.value}px`}
	style:--toolbar-height="{toolbarHeight}px"
	style:--status-height="{editorHeight.value ? 0 : statusHeight}px"
	bind:this={editorArea}
>
	<div class="editors">
		<div class="titles" bind:offsetHeight={titlesHeight}>
			{#each sides as side (side)}
				<div class="title">
					<h2>{labels[side]}</h2>
					<button
						class="square"
						aria-label="Open file as {labels[side].toLowerCase()} text"
						onclick={() => fileInputs[side]?.click()}
					>
						<Icon path={icons.open} />
						<Tooltip text="Open file" />
					</button>
					<input
						bind:this={fileInputs[side]}
						type="file"
						{accept}
						onchange={(event) => openFile(side, event)}
						hidden
					/>
					<button
						class={['square', done === side && 'done']}
						aria-label="Copy {labels[side].toLowerCase()} text"
						disabled={isBlank(texts[side])}
						onclick={() => copy(side)}
					>
						<Icon path={done === side ? icons.success : icons.copy} />
						<Tooltip text="Copy" />
					</button>
				</div>
			{/each}
		</div>
		<DiffEditor
			bind:this={editor}
			bind:a={texts.a}
			bind:b={texts.b}
			language={extensions}
			labels={{ a: `${labels.a} ${name}`, b: `${labels.b} ${name}` }}
			{comparison}
			onreplace={() => {
				if (comparison && !incomplete) void run();
			}}
		/>
	</div>
</div>

<ResizeHandle bind:height={editorHeight.value} target={editorArea} />

<p
	class={['status', (notice || currentDifference) && 'shown']}
	role="status"
	bind:offsetHeight={statusHeight}
>
	{#if notice}
		<Icon path={icons.success} />
		<span>{notice}</span>
	{:else if current !== undefined && currentDifference}
		<span>
			{current + 1} of {differences.length}: {currentDifference.kind}
			{#if currentDifference.path}<code title={currentDifference.path}>
					{currentDifference.path}
				</code>{/if}
		</span>
	{/if}
</p>

<!-- Success is only shown visually, so announce it to screen readers. -->
<span class="visually-hidden" role="status">{done && doneMessages[done]}</span>

<style>
	.intro {
		display: flex;
		align-items: center;
		gap: 0.875rem;
		margin: 0.25rem 0 0.5rem;
	}

	.tile {
		display: grid;
		flex: none;
		place-items: center;
		width: 3rem;
		height: 3rem;
		border-radius: 11px;
		background: var(--accent);
		color: var(--on-accent);
	}

	h1 {
		margin: 0;
		font-size: 1.5rem;
		line-height: 1.25;
		letter-spacing: -0.025em;
	}

	.intro p {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.125rem 0.75rem;
		margin: 0.125rem 0 0;
		color: var(--muted);
		font-size: 0.9375rem;
	}

	.privacy {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		color: var(--on-accent-soft);
		font-size: 0.8125rem;
		font-weight: 500;
	}

	/* Stays on screen while the page scrolls, to step through the differences of long texts. */
	.toolbar {
		position: sticky;
		z-index: 3;
		top: 0;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem 0.375rem;
		padding: 0.75rem 0;
		background: var(--bg);
		font-size: 0.875rem;
	}

	button {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		padding-inline: 0.625rem;
		font-weight: 500;
	}

	button:not(:disabled):hover {
		border-color: var(--accent);
	}

	.primary {
		font-weight: 600;
		background: var(--accent);
		border-color: var(--accent);
		color: var(--on-accent);
	}

	.minor {
		color: var(--muted);
		font-weight: 400;
	}

	.square {
		position: relative;
		flex: none;
		justify-content: center;
		width: 2rem;
		height: 2rem;
		padding: 0;
		color: var(--muted);
	}

	.square:not(:disabled):hover {
		color: var(--text);
	}

	.square.done,
	.square.done:hover {
		color: var(--accent);
	}

	.result {
		display: flex;
		align-items: center;
		gap: 0.375rem;
		margin-left: auto;
	}

	.summary {
		display: inline-flex;
		align-items: center;
		gap: 0.375rem;
		margin-right: 0.25rem;
		font-weight: 600;
		white-space: nowrap;
	}

	.outdated .summary {
		color: var(--muted);
		font-weight: 500;
	}

	.same {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		color: var(--on-accent-soft);
	}

	.count {
		padding: 5px 7px;
		border-radius: 5px;
		background: color-mix(in srgb, var(--muted) 15%, transparent);
		color: var(--muted);
		font-size: 0.75rem;
		font-weight: 700;
		line-height: 1;
	}

	.count.added {
		background: var(--accent-soft);
		color: var(--on-accent-soft);
	}

	.count.removed {
		background: var(--error-soft);
		color: var(--error);
	}

	.error {
		display: flex;
		align-items: flex-start;
		gap: 0.5rem;
		margin-bottom: 0.75rem;
		padding: 0.5rem 0.5rem 0.5rem 0.75rem;
		border: 1px solid color-mix(in srgb, var(--error) 35%, transparent);
		border-radius: 8px;
		background: var(--error-soft);
		color: var(--error);
		font-size: 0.875rem;
		font-weight: 500;
		line-height: 1.5rem;
	}

	.error > :global(svg) {
		flex: none;
		margin-top: 0.25rem;
	}

	.error span {
		flex: 1;
		min-width: 0;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}

	.error button {
		position: relative;
		flex: none;
		justify-content: center;
		width: 1.5rem;
		height: 1.5rem;
		padding: 0;
		border-color: transparent;
		background: none;
		color: inherit;
	}

	.error button:hover {
		border-color: transparent;
		background: color-mix(in srgb, var(--error) 15%, transparent);
	}

	/* As tall as the text, so the page scrolls. Clip, unlike hidden, lets the titles stick to it. */
	.editor-area {
		display: flex;
		flex: 1 0 auto;
		min-height: 20rem;
		border: 1px solid var(--border);
		border-radius: 11px;
		overflow: clip;
	}

	.editor-area:has(:global(.cm-focused)) {
		border-color: var(--accent);
		box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 15%, transparent);
	}

	/* With a height chosen by the user, the text scrolls inside. */
	.editor-area.resized {
		flex: none;
		min-height: 0;
		overflow: hidden auto;
	}

	.editors {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-width: 40rem;
	}

	.resized .editors {
		height: max-content;
		min-height: 100%;
	}

	.resized .titles {
		--toolbar-height: 0px;
	}

	.titles {
		position: sticky;
		z-index: 1;
		top: var(--toolbar-height);
		background: var(--bg);
		display: flex;
		flex: none;
		border-bottom: 1px solid var(--border);
	}

	/* Below the minimum width of the editors plus the side padding, they scroll sideways. */
	@media (max-width: 43rem) {
		.editor-area {
			overflow: auto hidden;
		}

		.editor-area.resized {
			overflow: auto;
		}

		.titles {
			--toolbar-height: 0px;
		}
	}

	.title {
		display: flex;
		flex: 1 1 0;
		align-items: center;
		gap: 0.25rem;
		min-width: 0;
		/* Room for the tooltip of the last button, which is wider than the button. */
		padding: 0.25rem 0.75rem 0.25rem 0.875rem;
	}

	.title + .title {
		border-left: 1px solid var(--border);
	}

	.title .square {
		border-color: transparent;
	}

	h2 {
		flex: 1;
		margin: 0;
		color: var(--muted);
		font-size: 0.8125rem;
		font-weight: 600;
	}

	.visually-hidden {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}

	.status {
		display: flex;
		align-items: flex-start;
		gap: 0.4rem;
		/* One line plus the padding, so the editor does not shift when a message appears. */
		min-height: calc(1.5em + 1rem);
		margin: 0;
		padding-bottom: 1rem;
		color: var(--on-accent-soft);
		font-size: 0.875rem;
		font-weight: 500;
	}

	/* Stays on screen while the page scrolls, like the toolbar. */
	.status.shown {
		position: sticky;
		z-index: 2;
		bottom: 0;
		padding-top: 0.5rem;
		background: var(--bg);
	}

	.status :global(svg) {
		margin-top: 0.15em;
	}

	/* On one line, because it covers the text while it stays on screen. */
	.status span {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	code {
		font-family: Consolas, Menlo, Monaco, 'Courier New', monospace;
		letter-spacing: normal;
	}
</style>
