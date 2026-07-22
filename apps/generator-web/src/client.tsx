import { createRoot } from 'react-dom/client';

import { App } from './app.js';
import type { GenerationStudioBootstrap } from './index.js';
import './styles.css';

function bootstrapOptions(): GenerationStudioBootstrap {
  const element = document.querySelector('#generation-studio-bootstrap');
  if (!element?.textContent) throw new Error('Generation Studio bootstrap options are missing.');
  return JSON.parse(element.textContent) as GenerationStudioBootstrap;
}

const rootElement = document.querySelector('#root');
if (!rootElement) throw new Error('Generation Studio root element is missing.');

createRoot(rootElement).render(<App bootstrap={bootstrapOptions()} />);
