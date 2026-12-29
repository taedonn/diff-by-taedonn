import { icons } from './icons';

/** Each path is a page in src/routes. List it in static/sitemap.xml too. */
export const tools = [
	{ type: 'json', path: '/', label: 'JSON', icon: icons.json },
	{ type: 'text', path: '/text', label: 'Text', icon: icons.text },
	{ type: 'sql', path: '/sql', label: 'SQL', icon: icons.sql },
	{ type: 'xml', path: '/xml', label: 'XML', icon: icons.xml },
	{ type: 'yaml', path: '/yaml', label: 'YAML', icon: icons.yaml }
] as const;
