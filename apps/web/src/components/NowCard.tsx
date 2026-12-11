import type { ReactNode } from 'react';
import { Button, GlassPanel } from '@comclass/ui';

interface NowCardProps {
  eyebrow: string;
  title: string;
  description: ReactNode;
  primaryLabel: string;
  onPrimary: () => void;
  secondaryLabel?: string;
  onSecondary?: () => void;
  live?: boolean;
}

export function NowCard({
  eyebrow,
  title,
  description,
  primaryLabel,
  onPrimary,
  secondaryLabel,
  onSecondary,
  live = false,
}: NowCardProps) {
  return (
    <GlassPanel
      className={`rounded-3xl border p-5 ${
        live ? 'border-accent-primary/40 bg-accent-primary/5' : 'border-border-subtle'
      }`}
    >
      <div className="flex items-center gap-2">
        {live ? <span className="h-2.5 w-2.5 rounded-full bg-accent-primary" aria-hidden /> : null}
        <p className="text-sm font-bold text-accent-primary">{eyebrow}</p>
      </div>
      <h2 className="mt-2 text-2xl font-bold">{title}</h2>
      <div className="mt-1 text-sm text-text-secondary">{description}</div>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button className="min-h-12" onClick={onPrimary}>
          {primaryLabel}
        </Button>
        {secondaryLabel && onSecondary ? (
          <Button variant="secondary" className="min-h-12" onClick={onSecondary}>
            {secondaryLabel}
          </Button>
        ) : null}
      </div>
    </GlassPanel>
  );
}
