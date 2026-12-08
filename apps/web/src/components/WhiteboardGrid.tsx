import { lazy, Suspense } from 'react';
import type { WhiteboardDocument } from '@comclass/contracts';

const WhiteboardPanel = lazy(() =>
  import('./WhiteboardPanel.js').then((module) => ({
    default: module.WhiteboardPanel,
  })),
);

export function WhiteboardGrid({
  documents,
  token,
  userName,
}: {
  documents: WhiteboardDocument[];
  token: string;
  userName: string;
}) {
  if (documents.length === 0) {
    return <p className="p-4 text-text-secondary">目前沒有可監看的分組白板。</p>;
  }

  return (
    <div
      data-testid="whiteboard-grid"
      className="grid gap-3 md:grid-cols-2 xl:grid-cols-3"
    >
      {documents.map((document) => (
        <section
          key={document.documentName}
          className="rounded-2xl bg-surface-panel p-2"
          aria-label={document.title}
        >
          <h4 className="mb-2 px-1 text-sm font-bold">{document.title}</h4>
          <Suspense fallback={<p className="p-3 text-sm text-text-secondary">載入中…</p>}>
            <WhiteboardPanel
              documentName={document.documentName}
              token={token}
              readOnly
              compact
              userName={userName}
            />
          </Suspense>
        </section>
      ))}
    </div>
  );
}
