export const TOUCH_TARGET_MIN_PX = 48;
export const GLASSMORPHISM_BLUR_PX = 20;
export const PROJECTOR_TITLE_MIN_PX = 48;
export const PROJECTOR_BODY_MIN_PX = 32;

export const SPRING_DEFAULT = {
  type: 'spring',
  stiffness: 120,
  damping: 20,
} as const;

export const COLOR_SYSTEM = {
  canvas60: ['--surface-canvas', '--surface-elevated'],
  structure30: ['--surface-panel', '--border-subtle', '--text-primary'],
  accent10: [
    '--accent-primary',
    '--accent-lock',
    '--accent-live',
    '--accent-warn',
    '--accent-danger',
    '--accent-success',
  ],
} as const;

export const THEMES = ['classroom', 'projector', 'field'] as const;

export type ThemeName = (typeof THEMES)[number];

export const TYPOGRAPHY = {
  projectorTitlePx: PROJECTOR_TITLE_MIN_PX,
  projectorBodyPx: PROJECTOR_BODY_MIN_PX,
} as const;

export const PWA_THEME_COLOR = '#0f766e';
export const PWA_BACKGROUND_COLOR = '#ffffff';
