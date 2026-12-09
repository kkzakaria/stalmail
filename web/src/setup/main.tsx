import { createRoot } from 'react-dom/client';
// Polices du webmail, auto-hébergées (aucune requête vers un tiers).
import '@fontsource-variable/onest';
import '@fontsource-variable/geist-mono';
import './setup.css';
import { SetupApp } from './SetupApp';

createRoot(document.getElementById('root')!).render(<SetupApp />);
