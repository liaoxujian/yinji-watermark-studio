import React from 'react';
import ReactDOM from 'react-dom/client';
import './styles/app.css';
import { App } from './App';

if ('serviceWorker' in navigator && window.location.protocol !== 'file:') {
  window.addEventListener('DOMContentLoaded', () => {
    navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {
      // Ignore SW failure in restricted preview contexts
    });
  });
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
