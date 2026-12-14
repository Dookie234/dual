import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import '@fontsource-variable/geist-mono';
import 'katex/dist/katex.min.css';
import './styles.css';
import { installWebApi } from './webapi';
import App from './App';

installWebApi();
for (const f of ['400 15px "Inter Variable"', '600 15px "Inter Variable"', '400 13px "Geist Mono Variable"']) document.fonts.load(f).catch(() => {});
createRoot(document.getElementById('root')!).render(<App />);
