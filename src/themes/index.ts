import type { SelectorOptionData } from '@astryx-svelte/core';
import type { DefinedTheme } from '@astryx-svelte/core/theme';
import { neutralIconRegistry, neutralTheme } from '@astryx-svelte/theme-neutral';
import { butterTheme } from './butter/butter';
import { chocolateTheme } from './chocolate/chocolate';
import { gothicTheme } from './gothic/gothic';
import { liquidGlassTheme } from './liquid-glass/liquid-glass';
import { matchaTheme } from './matcha/matcha';
import { ownlystTheme } from './ownlyst';
import { stoneTheme } from './stone/stone';
import { y2kTheme } from './y2k/y2k';

export type AstryxThemeId =
	| 'ownlyst'
	| 'neutral'
	| 'stone'
	| 'matcha'
	| 'butter'
	| 'chocolate'
	| 'liquid-glass'
	| 'gothic'
	| 'y2k';

export interface AstryxThemeEntry {
	id: AstryxThemeId;
	label: string;
	description: string;
	theme: DefinedTheme;
	supportsLightMode: boolean;
}

const withIcons = (theme: DefinedTheme): DefinedTheme => ({
	...theme,
	icons: neutralIconRegistry,
});

export const DEFAULT_THEME_ID: AstryxThemeId = 'ownlyst';

export const ASTRYX_THEMES: readonly AstryxThemeEntry[] = [
	{
		id: 'ownlyst',
		label: 'Ownlyst',
		description: 'Elevated Neutral · Inter & Sora',
		theme: ownlystTheme,
		supportsLightMode: true,
	},
	{
		id: 'neutral',
		label: 'Neutral',
		description: 'Default Astryx system look',
		theme: neutralTheme,
		supportsLightMode: true,
	},
	{
		id: 'stone',
		label: 'Stone',
		description: 'Warm sandstone and slate',
		theme: withIcons(stoneTheme),
		supportsLightMode: true,
	},
	{
		id: 'matcha',
		label: 'Matcha',
		description: 'Earthy greens and calm contrast',
		theme: withIcons(matchaTheme),
		supportsLightMode: true,
	},
	{
		id: 'butter',
		label: 'Butter',
		description: 'Warm cream with blue accents',
		theme: withIcons(butterTheme),
		supportsLightMode: true,
	},
	{
		id: 'chocolate',
		label: 'Chocolate',
		description: 'Rich cocoa surfaces',
		theme: withIcons(chocolateTheme),
		supportsLightMode: true,
	},
	{
		id: 'liquid-glass',
		label: 'Liquid Glass',
		description: 'Translucent capsule surfaces',
		theme: withIcons(liquidGlassTheme),
		supportsLightMode: true,
	},
	{
		id: 'gothic',
		label: 'Gothic',
		description: 'Dark-only deep slate palette',
		theme: withIcons(gothicTheme),
		supportsLightMode: false,
	},
	{
		id: 'y2k',
		label: 'Y2K',
		description: 'High-contrast pink and lime',
		theme: withIcons(y2kTheme),
		supportsLightMode: true,
	},
];

export const ASTRYX_THEME_OPTIONS: SelectorOptionData[] = ASTRYX_THEMES.map((entry) => ({
	value: entry.id,
	label: entry.label,
	description: entry.description,
}));

export function getAstryxTheme(id: string | null | undefined): AstryxThemeEntry {
	return ASTRYX_THEMES.find((entry) => entry.id === id) ?? ASTRYX_THEMES[0];
}
