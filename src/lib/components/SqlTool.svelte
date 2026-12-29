<script lang="ts">
	import {
		MariaSQL,
		MSSQL,
		MySQL,
		PLSQL,
		PostgreSQL,
		sql,
		SQLite,
		StandardSQL,
		type SQLDialect
	} from '@codemirror/lang-sql';
	import { compareText } from '#lib/compare/text.js';
	import { formatSql, sqlLanguages, type SqlLanguageOption } from '#lib/formatters/sql.js';
	import { icons } from '#lib/icons.js';
	import { choice } from '#lib/preferences.svelte.js';
	import DiffTool from './DiffTool.svelte';
	import Select from './Select.svelte';

	const editorDialects: Record<SqlLanguageOption, SQLDialect> = {
		sql: StandardSQL,
		mysql: MySQL,
		mariadb: MariaSQL,
		postgresql: PostgreSQL,
		sqlite: SQLite,
		transactsql: MSSQL,
		plsql: PLSQL,
		bigquery: StandardSQL
	};

	const dialect = choice<SqlLanguageOption>(
		'sql-db',
		sqlLanguages.map((option) => option.value),
		'sql'
	);
	const language = $derived(sql({ dialect: editorDialects[dialect.value] }));
	const format = $derived.by(() => {
		const options = { language: dialect.value, indent: '2', keywordCase: 'upper' } as const;
		return (text: string) => formatSql(text, options);
	});
</script>

<DiffTool
	name="SQL"
	icon={icons.sql}
	description="Compare SQL queries, whatever their layout and keyword case."
	accept=".sql"
	{language}
	{format}
	compare={compareText}
>
	{#snippet options()}
		<Select label="DB" icon={icons.sql} options={sqlLanguages} bind:value={dialect.value} />
	{/snippet}
</DiffTool>
