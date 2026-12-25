import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import {
  SupportWidgetGuard,
  shouldHideSupportWidget,
} from '../components/shell/SupportWidgetGuard.js';

describe('SupportWidgetGuard', () => {
  afterEach(() => {
    delete document.body.dataset.hideSupportWidget;
    delete window.SupportHub;
  });

  it('應於教室大屏、課堂中、學生進班與外景推流頁隱藏客服浮鈕', () => {
    expect(shouldHideSupportWidget('/projector')).toBe(true);
    expect(shouldHideSupportWidget('/projector/preview')).toBe(true);
    expect(shouldHideSupportWidget('/sessions/abc/lead')).toBe(true);
    expect(shouldHideSupportWidget('/sessions/abc/student')).toBe(true);
    expect(shouldHideSupportWidget('/join')).toBe(true);
    expect(shouldHideSupportWidget('/join/123456')).toBe(true);
    expect(shouldHideSupportWidget('/field-guest')).toBe(true);
    expect(shouldHideSupportWidget('/field-guest/demo')).toBe(true);
  });

  it('首頁、Learn Hub、工作台與隱私頁維持顯示客服浮鈕', () => {
    expect(shouldHideSupportWidget('/')).toBe(false);
    expect(shouldHideSupportWidget('/hub')).toBe(false);
    expect(shouldHideSupportWidget('/hub/alliance')).toBe(false);
    expect(shouldHideSupportWidget('/teacher')).toBe(false);
    expect(shouldHideSupportWidget('/student')).toBe(false);
    expect(shouldHideSupportWidget('/privacy')).toBe(false);
  });

  it('掛載於 /projector 時設定 dataset=true 並呼叫 hideLauncher', () => {
    const hideLauncher = vi.fn();
    const showLauncher = vi.fn();
    window.SupportHub = { hideLauncher, showLauncher };

    render(
      <MemoryRouter initialEntries={['/projector']}>
        <SupportWidgetGuard />
      </MemoryRouter>,
    );

    expect(document.body.dataset.hideSupportWidget).toBe('true');
    expect(hideLauncher).toHaveBeenCalledTimes(1);
    expect(showLauncher).not.toHaveBeenCalled();
  });

  it('掛載於 /teacher 時設定 dataset=false 並呼叫 showLauncher', () => {
    const hideLauncher = vi.fn();
    const showLauncher = vi.fn();
    window.SupportHub = { hideLauncher, showLauncher };

    render(
      <MemoryRouter initialEntries={['/teacher']}>
        <SupportWidgetGuard />
      </MemoryRouter>,
    );

    expect(document.body.dataset.hideSupportWidget).toBe('false');
    expect(showLauncher).toHaveBeenCalledTimes(1);
    expect(hideLauncher).not.toHaveBeenCalled();
  });
});
