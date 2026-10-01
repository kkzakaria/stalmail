import { createRoot } from 'react-dom/client';
import './mail.css';
import { t } from './strings';

createRoot(document.getElementById('root')!).render(<p>{t.appName}</p>);
