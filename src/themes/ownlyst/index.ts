import { neutralIconRegistry } from '@astryx-svelte/theme-neutral';
import { ownlystTheme as ownlystTokens } from './ownlyst';

export const ownlystTheme = { ...ownlystTokens, icons: neutralIconRegistry };
