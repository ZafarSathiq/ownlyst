import { neutralIconRegistry } from '@astryx-svelte/theme-neutral';
import { neutralTheme as neutralTokens } from './neutral';

export const neutralTheme = { ...neutralTokens, icons: neutralIconRegistry };
