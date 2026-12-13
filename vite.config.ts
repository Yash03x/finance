import { fileURLToPath } from 'node:url';
import { defineConfig, normalizePath } from 'vite';
import react from '@vitejs/plugin-react';

const root = normalizePath(fileURLToPath(new URL('.', import.meta.url)));

// Dev: Vite serves the SPA on 127.0.0.1:5173 and proxies /api -> the Express API
// on 127.0.0.1:5174. Everything binds to loopback only; nothing is exposed to the LAN.
export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    // Preserve Vite's default exclusions as well as local ledger artifacts.
    fs: {
      deny: [
        '.env', '.env.*', '*.{crt,pem,key}', '**/.git/**',
        root + '{data,output,tmp,design_handoff_private_ledger,.codex-attachments}/**',
        '**/*.{db,db-*,db.*,sqlite*,csv,pdf,local.json,bundle}',
      ],
    },
    open: true,
    // Dev CSP mirrors the production one (server/index.ts) so the browser blocks
    // any external fetch/script/style even during development. It is looser in
    // exactly two spots that Vite's dev tooling requires:
    //   - script-src allows 'unsafe-inline'/'unsafe-eval' for React Fast Refresh
    //   - connect-src allows loopback ws:// for Hot Module Reload (localhost only,
    //     so it still blocks exfiltration to any remote host)
    // The built app has neither dependency, so production stays strict.
    headers: {
      'Content-Security-Policy':
        "default-src 'self'; " +
        "connect-src 'self' ws://127.0.0.1:* ws://localhost:*; " +
        "img-src 'self' data:; style-src 'self' 'unsafe-inline'; " +
        "script-src 'self' 'unsafe-inline' 'unsafe-eval'; font-src 'self'; " +
        "object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    },
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:5174',
        changeOrigin: false,
      },
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    // Served from disk on localhost, so bundle size is not a concern; split the
    // heavy chart lib into its own chunk and quiet the size warning.
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      output: {
        manualChunks: {
          recharts: ['recharts'],
          vendor: ['react', 'react-dom', 'react-router-dom'],
        },
      },
    },
  },
});
