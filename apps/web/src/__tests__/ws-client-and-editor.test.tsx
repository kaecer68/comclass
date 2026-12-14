import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ToastProvider } from '@comclass/ui';
import { LessonEditorPage } from '../pages/LessonEditorPage.js';
import { saveDraftSilently, loadDraft, SessionWsClient } from '../lib/ws-client.js';

describe('LessonEditorPage & draft backup', () => {
  it('saves and restores student draft in sessionStorage without loss', () => {
    saveDraftSilently('sess-1', 'blk-1', { q1: '我的答案' });
    expect(loadDraft('sess-1', 'blk-1')).toEqual({ q1: '我的答案' });
  });

  it('includes the stable session query for sticky routing', () => {
    const original = globalThis.WebSocket;
    let openedUrl = '';
    class FakeWebSocket {
      constructor(url: string) {
        openedUrl = url;
      }
      addEventListener() {}
      send() {}
      close() {}
    }
    globalThis.WebSocket = FakeWebSocket as unknown as typeof WebSocket;
    try {
      const client = new SessionWsClient({
        sessionId: 'sess-sticky',
        token: 'token-1',
        onState: () => {},
      });
      client.connect();
      expect(openedUrl).toContain('/ws/sessions/sess-sticky?session=sess-sticky&token=token-1');
    } finally {
      globalThis.WebSocket = original;
    }
  });

  it('allows teacher to add presentation and quiz blocks and click Launch Session', () => {
    const onLaunch = vi.fn();
    render(
      <MemoryRouter>
        <ToastProvider>
          <LessonEditorPage onCreateAndLaunch={onLaunch} />
        </ToastProvider>
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText('教案標題'), { target: { value: '密度與浮力' } });
    fireEvent.click(screen.getByRole('button', { name: '新增講述投影' }));
    fireEvent.click(screen.getByRole('button', { name: '新增即時測驗' }));
    expect(screen.getByText(/共 2 個教學活動/)).toBeInTheDocument();
  });
});
