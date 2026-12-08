import { forwardRef } from 'react';
import type { ButtonHTMLAttributes } from 'react';

const baseClasses =
  'min-h-12 min-w-12 inline-flex items-center justify-center gap-2 rounded-xl px-5 py-3 text-base font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-primary disabled:cursor-not-allowed disabled:opacity-50';

const variantClasses = {
  primary: 'bg-accent-primary text-on-accent hover:opacity-90',
  secondary: 'bg-surface-panel text-text-primary hover:bg-surface-elevated',
  ghost: 'bg-transparent text-text-primary hover:bg-surface-panel',
  danger: 'bg-accent-warn text-on-accent hover:opacity-90',
  lock: 'bg-accent-lock text-on-accent hover:opacity-90',
} as const;

export type ButtonVariant = keyof typeof variantClasses;

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { className, variant = 'primary', type = 'button', ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={[baseClasses, variantClasses[variant], className].filter(Boolean).join(' ')}
      {...props}
    />
  );
});
