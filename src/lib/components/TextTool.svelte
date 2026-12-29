<script lang="ts">
	import { compareText } from '#lib/compare/text.js';
	import { icons } from '#lib/icons.js';
	import { choice } from '#lib/preferences.svelte.js';
	import DiffTool from './DiffTool.svelte';
	import Select from './Select.svelte';

	const ignoreOptions = [
		{ value: 'none', label: 'Nothing' },
		{ value: 'space', label: 'Whitespace' },
		{ value: 'case', label: 'Case' },
		{ value: 'both', label: 'Whitespace and case' }
	] as const;

	const ignore = choice<(typeof ignoreOptions)[number]['value']>(
		'text-ignore',
		ignoreOptions.map((option) => option.value),
		'none'
	);
	const compare = $derived.by(() => {
		const options = {
			ignoreWhitespace: ignore.value === 'space' || ignore.value === 'both',
			ignoreCase: ignore.value === 'case' || ignore.value === 'both'
		};
		return (a: string, b: string) => compareText(a, b, options);
	});
</script>

<DiffTool name="Text" icon={icons.text} description="Compare text or code line by line." {compare}>
	{#snippet options()}
		<Select label="Ignore" icon={icons.ignore} options={ignoreOptions} bind:value={ignore.value} />
	{/snippet}
</DiffTool>
