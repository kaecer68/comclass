import * as Y from 'yjs';

export interface WhiteboardElement {
  id: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  angle: number;
  isDeleted: boolean;
  updated: number;
  [key: string]: unknown;
}

const ELEMENTS_KEY = 'elements';
const ORDER_KEY = 'order';
const PAGES_KEY = 'pages';
const META_KEY = 'meta';
const ACTIVE_PAGE_KEY = 'activePageId';

export const DEFAULT_WHITEBOARD_PAGE_ID = 'page-1';

export interface WhiteboardPageInfo {
  id: string;
  title: string;
}

function pageStorageKeys(pageId: string): { elementsKey: string; orderKey: string } {
  if (pageId === DEFAULT_WHITEBOARD_PAGE_ID) {
    return { elementsKey: ELEMENTS_KEY, orderKey: ORDER_KEY };
  }
  if (!/^page-[2-9][0-9]*$/.test(pageId)) {
    throw new Error(`Invalid whiteboard page id: ${pageId}`);
  }
  return { elementsKey: `${ELEMENTS_KEY}:${pageId}`, orderKey: `${ORDER_KEY}:${pageId}` };
}

export function listWhiteboardPages(doc: Y.Doc): WhiteboardPageInfo[] {
  const stored = doc.getArray<WhiteboardPageInfo>(PAGES_KEY).toArray();
  const rest = stored.filter((page) => page.id !== DEFAULT_WHITEBOARD_PAGE_ID);
  return [{ id: DEFAULT_WHITEBOARD_PAGE_ID, title: '第 1 頁' }, ...rest];
}

export function addWhiteboardPage(doc: Y.Doc): WhiteboardPageInfo {
  let created: WhiteboardPageInfo | null = null;
  doc.transact(() => {
    const pages = doc.getArray<WhiteboardPageInfo>(PAGES_KEY);
    const existing = pages.toArray();
    const maxIndex = existing.reduce((max, page) => {
      const match = /^page-([0-9]+)$/.exec(page.id);
      return match ? Math.max(max, Number(match[1])) : max;
    }, 1);
    const next: WhiteboardPageInfo = {
      id: `page-${maxIndex + 1}`,
      title: `第 ${maxIndex + 1} 頁`,
    };
    pages.push([next]);
    created = next;
  });
  if (!created) throw new Error('無法新增白板頁面');
  return created;
}

export function getActiveWhiteboardPageId(doc: Y.Doc): string {
  const active = doc.getMap<string>(META_KEY).get(ACTIVE_PAGE_KEY);
  if (!active) return DEFAULT_WHITEBOARD_PAGE_ID;
  return listWhiteboardPages(doc).some((page) => page.id === active)
    ? active
    : DEFAULT_WHITEBOARD_PAGE_ID;
}

export function setActiveWhiteboardPageId(doc: Y.Doc, pageId: string): void {
  pageStorageKeys(pageId);
  if (!listWhiteboardPages(doc).some((page) => page.id === pageId)) {
    throw new Error(`找不到白板頁面：${pageId}`);
  }
  if (getActiveWhiteboardPageId(doc) === pageId) return;
  doc.getMap<string>(META_KEY).set(ACTIVE_PAGE_KEY, pageId);
}

function cloneElement(element: WhiteboardElement): WhiteboardElement {
  return JSON.parse(JSON.stringify(element)) as WhiteboardElement;
}

function normalizeElement(id: string, value: unknown): WhiteboardElement {
  if (typeof value !== 'object' || value === null) {
    throw new Error(`Invalid whiteboard element: ${id}`);
  }
  return { ...(value as WhiteboardElement), id };
}

export function createWhiteboardDoc(elements: WhiteboardElement[] = []): Y.Doc {
  const doc = new Y.Doc();
  applyWhiteboardElements(doc, elements);
  return doc;
}

export function applyWhiteboardElements(
  doc: Y.Doc,
  elements: WhiteboardElement[],
  pageId: string = DEFAULT_WHITEBOARD_PAGE_ID,
): void {
  const { elementsKey, orderKey } = pageStorageKeys(pageId);
  doc.transact(() => {
    const map = doc.getMap<WhiteboardElement>(elementsKey);
    const order = doc.getArray<string>(orderKey);
    const ordered = new Set(order.toArray());

    for (const element of elements) {
      const next = cloneElement(element);
      const current = map.get(element.id);
      if (JSON.stringify(current) !== JSON.stringify(next)) {
        map.set(element.id, next);
      }
      if (!ordered.has(element.id)) {
        order.push([element.id]);
        ordered.add(element.id);
      }
    }
  });
}

export function reorderWhiteboardElements(
  doc: Y.Doc,
  orderedIds: string[],
  pageId: string = DEFAULT_WHITEBOARD_PAGE_ID,
): void {
  const { orderKey } = pageStorageKeys(pageId);
  doc.transact(() => {
    const order = doc.getArray<string>(orderKey);
    const existing = order.toArray();
    const requested = new Set(orderedIds);
    const nextOrder = [...orderedIds, ...existing.filter((id) => !requested.has(id))];

    order.delete(0, order.length);
    order.insert(0, nextOrder);
  });
}

export function readWhiteboardState(
  doc: Y.Doc,
  pageId: string = DEFAULT_WHITEBOARD_PAGE_ID,
): {
  elements: WhiteboardElement[];
  deletedElementIds: string[];
} {
  const { elementsKey, orderKey } = pageStorageKeys(pageId);
  const map = doc.getMap<WhiteboardElement>(elementsKey);
  const order = doc.getArray<string>(orderKey);
  const byId = new Map<string, WhiteboardElement>();

  for (const [id, value] of map.entries()) {
    byId.set(id, normalizeElement(id, value));
  }

  const seen = new Set<string>();
  const elements: WhiteboardElement[] = [];
  const deletedElementIds: string[] = [];

  for (const id of order.toArray()) {
    if (seen.has(id)) continue;
    const element = byId.get(id);
    seen.add(id);
    if (!element) continue;
    if (element.isDeleted) {
      deletedElementIds.push(id);
    } else {
      elements.push(element);
    }
  }

  const missingIds = [...byId.keys()].filter((id) => !seen.has(id)).sort();
  for (const id of missingIds) {
    const element = byId.get(id);
    if (!element) continue;
    if (element.isDeleted) {
      deletedElementIds.push(id);
    } else {
      elements.push(element);
    }
  }

  return { elements, deletedElementIds };
}
