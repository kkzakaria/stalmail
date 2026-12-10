import { createRoot } from 'react-dom/client';
// Polices du webmail, auto-hébergées (aucune requête vers un tiers).
import '@fontsource-variable/onest';
import '@fontsource-variable/geist-mono';
import './setup.css';
import { applyTheme, getTheme } from '../app/theme';
import { SetupApp } from './SetupApp';

applyTheme(getTheme()); // thème du webmail (même clé) avant le premier rendu

createRoot(document.getElementById('root')!).render(<SetupApp />);
