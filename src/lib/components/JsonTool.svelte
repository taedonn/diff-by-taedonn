<script lang="ts">
	import { json } from '@codemirror/lang-json';
	import { compareJson, matchKeyOrder } from '#lib/compare/json.js';
	import { findJsonError, formatJson } from '#lib/formatters/json.js';
	import { icons } from '#lib/icons.js';
	import { choice } from '#lib/preferences.svelte.js';
	import DiffTool from './DiffTool.svelte';
	import Select from './Select.svelte';

	const keyOrders = [
		{ value: 'ignore', label: 'Ignore' },
		{ value: 'compare', label: 'Compare' }
	] as const;

	const language = json();
	const keyOrder = choice<(typeof keyOrders)[number]['value']>(
		'json-order',
		keyOrders.map((option) => option.value),
		'ignore'
	);
	const ignoreKeyOrder = $derived(keyOrder.value === 'ignore');
	const arrange = $derived(
		ignoreKeyOrder ? (a: string, b: string) => formatJson(matchKeyOrder(a, b)) : undefined
	);
	const compare = $derived.by(() => {
		const ignore = ignoreKeyOrder;
		return (a: string, b: string) => compareJson(a, b, ignore);
	});
	const format = (text: string) => formatJson(text);
</script>

<DiffTool
	name="JSON"
	icon={icons.json}
	description="Compare two JSON texts by their values."
	accept=".json,application/json"
	{language}
	{format}
	{arrange}
	{compare}
	findError={findJsonError}
>
	{#snippet options()}
		<Select label="Key order" icon={icons.order} options={keyOrders} bind:value={keyOrder.value} />
	{/snippet}
</DiffTool>
