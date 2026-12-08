import { SPRING_DEFAULT } from '@comclass/design-tokens';

export { SPRING_DEFAULT };

export function springTransition(reducedMotion: boolean) {
  return reducedMotion ? { duration: 0.01 } : { ...SPRING_DEFAULT };
}
