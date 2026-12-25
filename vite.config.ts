import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';
import { contentSecurityPolicy } from './scripts/frontend/content-security-policy.mjs';
// @ts-ignore -- plain ESM script without type declarations
import { refusePublicSecrets } from './scripts/frontend/public-settings-guard.mjs';

export default defineConfig(({ mode }) => { const settings = loadEnv(mode, process.cwd(), 'VITE_'); refusePublicSecrets(settings); return ({
  plugins: [react(), tailwindcss(), contentSecurityPolicy(settings)],
  resolve: {
    dedupe: ['react', 'react-dom'],
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  optimizeDeps: {
    include: [
      'react',
      'react-dom',
      'react-dom/client',
      'react/jsx-runtime',
      'react/jsx-dev-runtime',
      'lucide-react',
      'libphonenumber-js',
      '@supabase/supabase-js',
    ],
  },
  server: {
    port: 3000,
    host: '0.0.0.0',
    hmr: false,
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
}); });
