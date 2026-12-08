import { forwardRef } from 'react';
import type { HTMLAttributes } from 'react';

export const GlassPanel = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(
  function GlassPanel({ className, ...props }, ref) {
    return (
      <div
        ref={ref}
        className={[
          'backdrop-blur-[20px] bg-surface-glass border border-border-subtle shadow-lg',
          className,
        ]
          .filter(Boolean)
          .join(' ')}
        {...props}
      />
    );
  },
);
