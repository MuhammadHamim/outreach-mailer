import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import { ToastProvider } from './ui.jsx';
import './styles.css';
import './desktop.css';
import './insights.css';
import './polish.css';
import './ui-refresh.css';
import './resume/core/fontFaces';
import { applyTheme } from './theme.jsx';

applyTheme();
// Let the stylesheet know it runs inside the desktop (Electron) app and on which OS (title-bar insets, scroll feel)
if (window.desktop) document.documentElement.classList.add('is-desktop');
document.documentElement.dataset.platform = window.desktop?.platform || (/Mac/.test(navigator.platform) ? 'darwin' : /Win/.test(navigator.platform) ? 'win32' : 'linux');

createRoot(document.getElementById('root')).render(
  <BrowserRouter><ToastProvider><App /></ToastProvider></BrowserRouter>
);
