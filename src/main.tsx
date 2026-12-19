import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';
import './lib/defaultSchoolData';
import { ensureSeeded } from './lib/localStore';

registerSW({ immediate: true });
ensureSeeded();

createRoot(document.getElementById('root')!).render(<App />);
