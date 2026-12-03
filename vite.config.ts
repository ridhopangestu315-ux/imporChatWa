import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * Emits dist/404.html (copy of built index.html for SPA routing) and
 * dist/.nojekyll so GitHub Pages serves all static Vite assets directly.
 */
function githubPagesSpaFallback(): Plugin {
  return {
    name: 'github-pages-spa-fallback',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const indexAsset = bundle['index.html'];
      if (indexAsset && indexAsset.type === 'asset') {
        this.emitFile({
          type: 'asset',
          fileName: '404.html',
          source: indexAsset.source,
        });
      }
      this.emitFile({
        type: 'asset',
        fileName: '.nojekyll',
        source: '',
      });
    },
  };
}

export default defineConfig({
  base: '/imporChatWa/',
  plugins: [react(), githubPagesSpaFallback()],
});
