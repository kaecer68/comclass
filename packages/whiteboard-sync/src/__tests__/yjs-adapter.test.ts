import * as Y from 'yjs';
import { describe, expect, it } from 'vitest';
import {
  addWhiteboardPage,
  applyWhiteboardElements,
  createWhiteboardDoc,
  getActiveWhiteboardPageId,
  listWhiteboardPages,
  readWhiteboardState,
  reorderWhiteboardElements,
  setActiveWhiteboardPageId,
  type WhiteboardElement,
} from '../index.js';

function element(id: string, x = 0, y = 0, updated = 1): WhiteboardElement {
  return {
    id,
    type: 'rectangle',
    x,
    y,
    width: 10,
    height: 10,
    angle: 0,
    isDeleted: false,
    updated,
  };
}

describe('whiteboard yjs adapter', () => {
  it('creates an empty document', () => {
    const doc = createWhiteboardDoc();

    expect(readWhiteboardState(doc)).toEqual({ elements: [], deletedElementIds: [] });
  });

  it('applies elements in stable document order', () => {
    const doc = createWhiteboardDoc([element('a', 1), element('b', 2)]);

    expect(readWhiteboardState(doc).elements.map((item) => item.id)).toEqual(['a', 'b']);
  });

  it('merges concurrent inserts without losing elements', () => {
    const docA = createWhiteboardDoc([element('base')]);
    const docB = createWhiteboardDoc([element('base')]);

    applyWhiteboardElements(docA, [element('a', 10)]);
    applyWhiteboardElements(docB, [element('b', 20)]);

    const updateA = Buffer.from(Y.encodeStateAsUpdate(docA));
    const updateB = Buffer.from(Y.encodeStateAsUpdate(docB));
    Y.applyUpdate(docA, updateB);
    Y.applyUpdate(docB, updateA);

    const stateA = readWhiteboardState(docA);
    const stateB = readWhiteboardState(docB);
    expect(stateA.elements.map((item) => item.id).sort()).toEqual(['a', 'b', 'base']);
    expect(stateB.elements.map((item) => item.id).sort()).toEqual(['a', 'b', 'base']);
  });

  it('keeps deletion tombstones out of active elements', () => {
    const doc = createWhiteboardDoc([element('keep'), element('remove')]);

    applyWhiteboardElements(doc, [{ ...element('remove', 0, 0, 2), isDeleted: true }]);

    expect(readWhiteboardState(doc)).toEqual({
      elements: [expect.objectContaining({ id: 'keep' })],
      deletedElementIds: ['remove'],
    });
  });

  it('does not emit an update when every element is unchanged', () => {
    const doc = createWhiteboardDoc([element('a', 1)]);
    let updates = 0;
    doc.on('update', () => {
      updates += 1;
    });

    applyWhiteboardElements(doc, [element('a', 1)]);
    expect(updates).toBe(0);

    applyWhiteboardElements(doc, [element('a', 2)]);
    expect(updates).toBe(1);
  });

  it('reorders elements with an explicit id list', () => {
    const doc = createWhiteboardDoc([element('a'), element('b')]);

    reorderWhiteboardElements(doc, ['b', 'a']);

    expect(readWhiteboardState(doc).elements.map((item) => item.id)).toEqual(['b', 'a']);
  });

  it('merges concurrent updates to the same element without corruption', () => {
    const docA = createWhiteboardDoc([element('shape', 0, 0, 1)]);
    const docB = createWhiteboardDoc([element('shape', 0, 0, 1)]);

    applyWhiteboardElements(docA, [element('shape', 10, 0, 2)]);
    applyWhiteboardElements(docB, [element('shape', 20, 0, 3)]);

    const updateA = Buffer.from(Y.encodeStateAsUpdate(docA));
    const updateB = Buffer.from(Y.encodeStateAsUpdate(docB));
    Y.applyUpdate(docA, updateB);
    Y.applyUpdate(docB, updateA);

    const xA = readWhiteboardState(docA).elements[0]?.x;
    const xB = readWhiteboardState(docB).elements[0]?.x;
    expect([xA, xB]).toContain(xA);
    expect([0, 10, 20]).toContain(xA);
    expect(xA).toBe(xB);
  });

  it('supports multi-page boards with synced active page and isolated elements', () => {
    const docA = createWhiteboardDoc([element('p1-shape', 1)]);
    const docB = createWhiteboardDoc();

    expect(listWhiteboardPages(docA)).toEqual([{ id: 'page-1', title: '第 1 頁' }]);
    expect(getActiveWhiteboardPageId(docA)).toBe('page-1');

    const page2 = addWhiteboardPage(docA);
    expect(page2).toEqual({ id: 'page-2', title: '第 2 頁' });
    applyWhiteboardElements(docA, [element('p2-shape', 2)], page2.id);
    reorderWhiteboardElements(docA, ['p2-shape'], page2.id);
    setActiveWhiteboardPageId(docA, page2.id);

    Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA));
    expect(listWhiteboardPages(docB).map((page) => page.id)).toEqual(['page-1', 'page-2']);
    expect(getActiveWhiteboardPageId(docB)).toBe('page-2');
    expect(readWhiteboardState(docB, 'page-1').elements.map((item) => item.id)).toEqual([
      'p1-shape',
    ]);
    expect(readWhiteboardState(docB, 'page-2').elements.map((item) => item.id)).toEqual([
      'p2-shape',
    ]);
  });
});
