import { defineConfig } from 'vite';

/** 將大型第三方執行期依賴拆成獨立長效快取 chunk；Excalidraw 內部動態載入（mermaid、語系）交給 Rollup 自然拆分。 */
function manualChunks(id: string): string | undefined {
  if (!id.includes('node_modules')) return undefined;
  if (/[\\/]node_modules[\\/](?:react|react-dom|react-router-dom|react-router|scheduler)[\\/]/.test(id)) {
    return 'react-vendor';
  }
  if (/[\\/]node_modules[\\/](?:livekit-client|@livekit)[\\/]/.test(id)) {
    return 'livekit';
  }
  if (/[\\/]node_modules[\\/]hls\.js[\\/]/.test(id)) {
    return 'hls';
  }
  if (/[\\/]node_modules[\\/](?:yjs|lib0|@hocuspocus)[\\/]/.test(id)) {
    return 'yjs';
  }
  if (/[\\/]node_modules[\\/](?:framer-motion|motion-dom|motion-utils)[\\/]/.test(id)) {
    return 'motion';
  }
  if (/[\\/]node_modules[\\/]zod[\\/]/.test(id)) {
    return 'zod';
  }
  if (id.includes('@excalidraw/excalidraw/dist/prod/index.js')) {
    return 'excalidraw-ui';
  }
  if (id.includes('@excalidraw/excalidraw/dist/prod/chunk-')) {
    return 'excalidraw-core';
  }
  return undefined;
}

/**
 * 白板 PNG／PDF 匯出由前端自有 canvas 多頁渲染器處理（見 whiteboard-export.ts），
 * 且已透過 UIOptions 關閉 Excalidraw 內建圖片匯出選單；
 * 因此排除僅供內建匯出嵌入字型用的 1.8MB HarfBuzz WASM base64 chunk。
 */
function excalidrawNoFontSubset() {
  const STUB_ID = '\0comclass-excalidraw-font-subset-stub';
  return {
    name: 'comclass-excalidraw-no-font-subset',
    enforce: 'pre' as const,
    resolveId(source: string, importer?: string) {
      if (
        importer?.includes('@excalidraw/excalidraw') &&
        (source.endsWith('subset-shared.chunk.js') || source.endsWith('subset-worker.chunk.js'))
      ) {
        return STUB_ID;
      }
      return undefined;
    },
    load(id: string) {
      if (id === STUB_ID) {
        return [
          'export const Commands = { Subset: 0 };',
          'export const WorkerUrl = "";',
          'export async function subsetToBase64() { throw new Error("Font subsetting is disabled; use ComClass whiteboard export."); }',
          'export async function subsetToBinary() { throw new Error("Font subsetting is disabled; use ComClass whiteboard export."); }',
          'export function toBase64() { return ""; }',
        ].join('\n');
      }
      return undefined;
    },
  };
}
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { PWA_BACKGROUND_COLOR, PWA_THEME_COLOR } from './pwa-theme.js';

// CI（macOS self-hosted）以 E2E_* 覆寫本機 API/Realtime/Hub port；預設值維持本機開發慣例。
const apiTarget = process.env.E2E_API_BASE ?? 'http://localhost:3001';
const hubTarget = process.env.E2E_HUB_API_BASE ?? 'http://localhost:3005';
const wsTarget = (process.env.E2E_REALTIME_BASE ?? 'http://localhost:3002').replace(/^http/, 'ws');

export default defineConfig({
  plugins: [
    excalidrawNoFontSubset(),
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      manifest: {
        name: 'ComClass',
        short_name: 'ComClass',
        lang: 'zh-Hant',
        start_url: '/',
        display: 'standalone',
        icons: [
          {
            src: '/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any maskable',
          },
          {
            src: '/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable',
          },
        ],
        background_color: PWA_BACKGROUND_COLOR,
        theme_color: PWA_THEME_COLOR,
      },
    }),
  ],
  server: {
    port: 5173,
    proxy: {
      '/api': { target: apiTarget, changeOrigin: true },
      '/hub-api': { target: hubTarget, changeOrigin: true },
      '/ws': { target: wsTarget, ws: true },
    },
  },
  preview: {
    port: 5173,
    proxy: {
      '/api': { target: apiTarget, changeOrigin: true },
      '/hub-api': { target: hubTarget, changeOrigin: true },
      '/ws': { target: wsTarget, ws: true },
    },
  },
  build: {
    outDir: 'dist',
    rollupOptions: {
      output: {
        manualChunks,
      },
    },
  },
});
