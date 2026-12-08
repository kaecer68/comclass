import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { SPRING_DEFAULT, TOUCH_TARGET_MIN_PX } from '@comclass/design-tokens';
import { Button, GlassPanel, springTransition, ToastProvider } from '../index.js';

describe('design tokens and ui primitives', () => {
  it('enforces stiffness 120, damping 20 and min 48px touch target', () => {
    expect(SPRING_DEFAULT).toEqual({ type: 'spring', stiffness: 120, damping: 20 });
    expect(TOUCH_TARGET_MIN_PX).toBeGreaterThanOrEqual(48);
  });

  it('disables spring motion when reduced motion is requested', () => {
    expect(springTransition(false)).toEqual(SPRING_DEFAULT);
    expect(springTransition(true)).toEqual({ duration: 0.01 });
  });

  it('renders Button with min-h-12 min-w-12 and GlassPanel with blur(20px)', () => {
    render(
      <ToastProvider>
        <GlassPanel data-testid="glass">
          <Button>鎖屏</Button>
        </GlassPanel>
      </ToastProvider>,
    );
    const btn = screen.getByRole('button', { name: '鎖屏' });
    expect(btn.className).toContain('min-h-12');
    expect(btn.className).toContain('min-w-12');
    const panel = screen.getByTestId('glass');
    expect(panel.className).toContain('backdrop-blur-[20px]');
  });
});
