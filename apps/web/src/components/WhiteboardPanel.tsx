import { useEffect, useRef } from 'react';
import { Excalidraw } from '@excalidraw/excalidraw';
import '@excalidraw/excalidraw/index.css';
import type {
  ExcalidrawImperativeAPI,
  ExcalidrawProps,
} from '@excalidraw/excalidraw/types';
import type { OrderedExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import { HocuspocusProvider } from '@hocuspocus/provider';
import * as Y from 'yjs';
import {
  applyWhiteboardElements,
  readWhiteboardState,
  type WhiteboardElement,
} from '@comclass/whiteboard-sync';

interface WhiteboardPanelProps {
  sessionId: string;
  token: string;
  readOnly?: boolean;
  compact?: boolean;
}

function toWhiteboardElement(element: OrderedExcalidrawElement): WhiteboardElement {
  return JSON.parse(JSON.stringify(element)) as WhiteboardElement;
}

export function WhiteboardPanel({ sessionId, token, readOnly = false, compact = false }: WhiteboardPanelProps) {
  const apiRef = useRef<ExcalidrawImperativeAPI | null>(null);
  const providerRef = useRef<HocuspocusProvider | null>(null);
  const lastSignatureRef = useRef('');

  useEffect(() => {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const document = new Y.Doc();
    const provider = new HocuspocusProvider({
      url: `${protocol}//${window.location.host}/ws/whiteboard`,
      name: sessionId,
      token,
      document,
      flushDelay: 200,
    });
    providerRef.current = provider;

    const syncFromDocument = () => {
      const elements = readWhiteboardState(document).elements as OrderedExcalidrawElement[];
      const signature = JSON.stringify(elements);
      if (signature === lastSignatureRef.current) return;
      lastSignatureRef.current = signature;
      apiRef.current?.updateScene({ elements });
    };

    document.getMap('elements').observe(syncFromDocument);
    document.getArray('order').observe(syncFromDocument);
    syncFromDocument();

    return () => {
      document.getMap('elements').unobserve(syncFromDocument);
      document.getArray('order').unobserve(syncFromDocument);
      provider.destroy();
      document.destroy();
      providerRef.current = null;
      apiRef.current = null;
      lastSignatureRef.current = '';
    };
  }, [sessionId, token]);

  const handleChange: ExcalidrawProps['onChange'] = (elements) => {
    const provider = providerRef.current;
    if (!provider || readOnly) return;
    const whiteboardElements = elements.map(toWhiteboardElement);
    const signature = JSON.stringify(whiteboardElements);
    if (signature === lastSignatureRef.current) return;
    lastSignatureRef.current = signature;
    applyWhiteboardElements(provider.document, whiteboardElements);
  };

  return (
    <div
      data-testid="whiteboard-panel"
      className={compact ? 'h-[56vh] min-h-[420px]' : 'h-[72vh] min-h-[560px]'}
    >
      <Excalidraw
        excalidrawAPI={(api) => {
          apiRef.current = api;
        }}
        initialData={{ elements: [] }}
        isCollaborating
        onChange={handleChange}
        viewModeEnabled={readOnly}
      />
    </div>
  );
}
