import React, { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/global.css'
import { AuthProvider } from './hooks/useAuth'
import App from './App.jsx'
import { isChunkLoadError, recoverFromStaleChunk } from './utils/chunkRecovery'

class GlobalErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, info) {
    console.error("Global Error Caught by Boundary:", error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div style={{ minHeight: '100vh', background: '#050505', color: '#fff', padding: '24px', fontFamily: 'sans-serif', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center' }}>
          <div style={{ width: '48px', height: '48px', borderRadius: '16px', background: '#ef444420', color: '#ef4444', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '24px', marginBottom: '16px' }}>
            ⚠️
          </div>
          <h2 style={{ fontSize: '18px', fontWeight: 'bold', color: '#fff' }}>DealClose AI</h2>
          <p style={{ color: '#9ca3af', fontSize: '12px', marginTop: '6px', maxWidth: '350px' }}>
            A temporary screen refresh is needed. Tap below to reload seamlessly.
          </p>
          {this.state.error && (
            <div style={{ background: '#1c1917', border: '1px solid #dc2626', borderRadius: '8px', padding: '8px 12px', marginTop: '10px', fontSize: '11px', color: '#f87171', maxWidth: '350px', textAlign: 'left', wordBreak: 'break-all', fontFamily: 'monospace' }}>
              {this.state.error?.message || String(this.state.error)}
            </div>
          )}
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '10px', marginTop: '20px' }}>
            <button
              onClick={() => {
                window.location.reload();
              }}
              style={{ padding: '10px 18px', background: '#10b981', color: '#000', fontWeight: 'bold', borderRadius: '12px', border: 'none', cursor: 'pointer', fontSize: '12px' }}
            >
              🔄 Reload Screen
            </button>
            <button
              onClick={() => {
                try {
                  localStorage.removeItem('dealclose_active_workspace');
                  localStorage.removeItem('dealclose_mobile_active_tab');
                  sessionStorage.clear();
                } catch(e) {}
                window.location.href = '/mobile';
              }}
              style={{ padding: '10px 18px', background: '#374151', color: '#fff', fontWeight: 'bold', borderRadius: '12px', border: 'none', cursor: 'pointer', fontSize: '12px' }}
            >
              📱 Mobile Home
            </button>
            <button
              onClick={() => {
                try {
                  localStorage.clear();
                  sessionStorage.clear();
                  if ('caches' in window) {
                    caches.keys().then(keys => keys.forEach(k => caches.delete(k)));
                  }
                } catch(e) {}
                window.location.href = '/mobile';
              }}
              style={{ padding: '10px 18px', background: '#e11d48', color: '#fff', fontWeight: 'bold', borderRadius: '12px', border: 'none', cursor: 'pointer', fontSize: '12px' }}
            >
              ⚡ Reset App Cache
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

// 🚀 AUTO-RECOVERY: Safely recover on new deployments when old chunk hashes change (with 30s loop guard)
window.addEventListener('error', (e) => {
  if (isChunkLoadError(e?.message)) {
    recoverFromStaleChunk();
  }
});

window.addEventListener('unhandledrejection', (e) => {
  if (isChunkLoadError(e?.reason)) {
    recoverFromStaleChunk();
  }
});

// Automatically reload Desktop/Web PWA when a new Service Worker takes control
if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  let swRefreshing = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (swRefreshing) return;
    try {
      if (sessionStorage.getItem('dealclose_sw_reloaded') === '1') return;
      sessionStorage.setItem('dealclose_sw_reloaded', '1');
    } catch {
      // Ignore storage errors
    }
    swRefreshing = true;
    window.location.reload();
  });
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <GlobalErrorBoundary>
      <AuthProvider>
        <App />
      </AuthProvider>
    </GlobalErrorBoundary>
  </StrictMode>,
)
