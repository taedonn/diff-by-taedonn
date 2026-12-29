<script lang="ts">
	import { onMount } from 'svelte';
	import { yaml } from '@codemirror/lang-yaml';
	import { compareText } from '#lib/compare/text.js';
	import { findYamlError, formatYaml, loadYamlFormatter } from '#lib/formatters/yaml.js';
	import { icons } from '#lib/icons.js';
	import DiffTool from './DiffTool.svelte';

	const language = yaml();
	const format = (text: string) => formatYaml(text);

	// Start the download early, so the first Compare does not have to wait. If it fails, Compare tries
	// again and shows the error.
	onMount(() => {
		loadYamlFormatter().catch(() => {});
	});
</script>

<DiffTool
	name="YAML"
	icon={icons.yaml}
	description="Compare YAML, whatever its layout."
	accept=".yaml,.yml"
	{language}
	{format}
	compare={compareText}
	findError={findYamlError}
/>
