// Browser entry. Public pages arrive pre-rendered and are hydrated; app pages start empty.
import { createRoot, hydrateRoot } from 'react-dom/client';
import { App } from './App';
import { AppProvider } from './lib/app';

const root = document.getElementById('root')!;
const tree = (
  <AppProvider>
    <App />
  </AppProvider>
);
if (root.dataset.ssr) hydrateRoot(root, tree, { onRecoverableError: (e) => ((window as any).__hydrationErrors ??= []).push(String(e)) });
else createRoot(root).render(tree);
