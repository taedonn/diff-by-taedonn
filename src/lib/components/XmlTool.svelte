<script lang="ts">
	import { xml } from '@codemirror/lang-xml';
	import { compareText } from '#lib/compare/text.js';
	import { findXmlError, formatXml } from '#lib/formatters/xml.js';
	import { icons } from '#lib/icons.js';
	import DiffTool from './DiffTool.svelte';

	const language = xml();
	const format = (text: string) => formatXml(text);
</script>

<DiffTool
	name="XML"
	icon={icons.xml}
	description="Compare XML, whatever its layout."
	accept=".xml,.svg,.xsd,.xsl,.xslt,.wsdl,.rss,.plist,.config,.csproj,application/xml,text/xml"
	{language}
	{format}
	compare={compareText}
	findError={findXmlError}
/>
