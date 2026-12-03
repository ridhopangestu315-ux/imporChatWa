import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * Emits dist/404.html as a copy of the built index.html so GitHub Pages
 * gracefully serves the React SPA for any subpath.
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
    },
  };
}

export default defineConfig({
  base: '/eksporChatWa/',
  plugins: [react(), githubPagesSpaFallback()],
});
