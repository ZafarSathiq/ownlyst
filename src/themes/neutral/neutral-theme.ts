import { defineTheme } from '@astryx-svelte/core/theme/define';
import { neutralTheme as baseNeutralTheme } from '@astryx-svelte/theme-neutral/tokens';

export const neutralTheme = defineTheme({
	name: 'neutral',
	extends: baseNeutralTheme,
	typography: {
		scale: { base: 14, ratio: 1.2 },
		body: {
			family: 'Sora',
			fallbacks:
				'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
		},
		heading: {
			family: 'Sora',
			fallbacks:
				'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
			weights: { 3: 'bold', 4: 'bold' },
		},
		code: {
			family: 'ui-monospace',
			fallbacks: '"SF Mono", Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
		},
	},
	tokens: {
		'--color-background-body': ['#f1f1f1', '#141416'],
		'--color-background-card': ['#ffffff', '#1d1d20'],
		'--color-background-surface': ['#ffffff', '#26262a'],
	},
});
