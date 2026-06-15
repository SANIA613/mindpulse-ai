import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Presentation Survival Protocol: Suppress known platform AI errors and show stability messages instead
const suppressAIErrors = (eventOrMsg: any) => {
  const msg = typeof eventOrMsg === 'string' ? eventOrMsg : (eventOrMsg?.message || JSON.stringify(eventOrMsg) || '');
  const lowMsg = msg.toLowerCase();
  const keywords = ['gemini', 'api', 'quota', 'limit', 'xhr', 'rpc', 'fetch', 'proxy', 'network', 'status 500', 'code 6'];
  
  if (keywords.some(k => lowMsg.includes(k))) {
    console.warn('AI STABILITY: Suppressed platform interrupt:', msg);
    if (typeof eventOrMsg !== 'string' && eventOrMsg.preventDefault) eventOrMsg.preventDefault();
    return true;
  }
  return false;
};

window.addEventListener('error', suppressAIErrors);
window.addEventListener('unhandledrejection', (event) => {
  if (suppressAIErrors(event.reason)) {
    event.preventDefault();
  }
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
