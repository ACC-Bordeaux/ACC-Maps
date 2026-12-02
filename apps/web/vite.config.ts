import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [
    sveltekit({
      // SPA : toutes les routes retombent sur index.html (servi par l'API en prod)
      adapter: adapter({ pages: 'build', assets: 'build', fallback: 'index.html', strict: false }),
    }),
  ],
  server: {
    port: 5173,
    proxy: { '/api': 'http://localhost:3000' },
  },
});
