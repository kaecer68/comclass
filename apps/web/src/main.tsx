import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { ToastProvider } from '@comclass/ui';
import { PWA_THEME_COLOR } from '@comclass/design-tokens';
import { App } from './App.js';
import { AuthProvider } from './lib/auth-context.js';
import './styles/app.css';

document.querySelector('meta[name="theme-color"]')?.setAttribute('content', PWA_THEME_COLOR);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <ToastProvider>
        <AuthProvider>
          <App />
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  </StrictMode>,
);
