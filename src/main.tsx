import React, { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';
import { clearStoredToken, getStoredToken } from './services/api';
import { withReadTimeLimit } from './utils/readTimeLimit';
import { withSessionEnd } from './utils/sessionEnd';

if (typeof window !== 'undefined') {
  (window as unknown as { React: typeof React }).React = React;
}

// Strictly filter only confirmed third-party browser extension injection noise
// Never suppress genuine application, Firebase, API, authentication, or rendering errors.
if (typeof window !== 'undefined') {
  const isConfirmedExtensionNoise = (msg: string, source: string, stack: string): boolean => {
    const text = `${msg} ${source} ${stack}`.toLowerCase();
    if (
      text.includes('/src/') ||
      text.includes('destriataxservices.com') ||
      text.includes('artaxserv.com') ||
      text.includes('/api/') ||
      text.includes('firebase') ||
      text.includes('firestore') ||
      text.includes('googleapis') ||
      text.includes('react')
    ) {
      return false;
    }
    const isExtensionProtocol =
      text.includes('chrome-extension://') ||
      text.includes('moz-extension://') ||
      text.includes('safari-web-extension://');
    const isKnownWalletError =
      text.includes('failed to connect to metamask') ||
      text.includes('metamask: the event') ||
      text.includes('metamask-contentscript') ||
      text.includes('evm-ask-provider');
    return isExtensionProtocol || isKnownWalletError;
  };

  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    const msg = (reason && (reason.message || String(reason))) || '';
    const stack = (reason && reason.stack) || '';
    if (isConfirmedExtensionNoise(msg, '', stack)) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }, true);

  window.addEventListener('error', (event) => {
    const msg = (event && (event.message || (event.error && event.error.message))) || '';
    const source = (event && event.filename) || '';
    const stack = (event && event.error && event.error.stack) || '';
    if (isConfirmedExtensionNoise(msg, source, stack)) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }, true);
}

// Before the first screen asks anything: every request to our API ends, also when nobody answers it, and a session that
// the server has ended is ended on the screen too.
if (typeof window !== 'undefined') window.fetch = withSessionEnd(withReadTimeLimit(window.fetch.bind(window)),
  { current: getStoredToken, end: () => { clearStoredToken(); window.dispatchEvent(new Event('taxguard:session-expired')); } });

const rootElem = document.getElementById('root');

createRoot(rootElem!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
