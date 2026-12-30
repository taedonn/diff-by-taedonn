import { icons } from './icons';

export const siteName = 'Diff by Taedonn';
export const siteUrl = 'https://diff.taedonn.com';
/** Menu below the header. Keep the list and its order the same on every site. */
export const sites = [
	{ label: 'Format', url: 'https://format.taedonn.com', icon: icons.format },
	{ label: 'Diff', url: siteUrl, icon: icons.diff },
	{ label: 'Decode', url: 'https://decode.taedonn.com', icon: icons.decode }
] as const;
export const repoUrl = 'https://github.com/taedonn/diff-by-taedonn';
/** AdSense publisher ID */
export const adClient = 'ca-pub-7819549426971576';
/** Google tag ID, which is linked to the Google Analytics property */
export const analyticsId = 'GTM-KLCJ3WW8';
