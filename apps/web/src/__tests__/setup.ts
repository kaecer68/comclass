import '@testing-library/jest-dom/vitest';
import { afterEach, vi } from 'vitest';
import { cleanup } from '@testing-library/react';
import * as Y from 'yjs';

vi.mock('@excalidraw/excalidraw/index.css', () => ({}));
vi.mock('@excalidraw/excalidraw', () => ({
  Excalidraw: () => null,
}));
vi.mock('@hocuspocus/provider', () => ({
  HocuspocusProvider: class {
    document = new Y.Doc();
    destroy() {}
  },
}));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
