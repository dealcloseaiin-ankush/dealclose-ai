import { useState, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import Button from '../components/Button';
import api from '../services/api';
import { isRealMobileDevice } from '../utils/deviceDetect';

export default function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isResetMode, setIsResetMode] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [loading, setLoading] = useState(false);
  const { login, resetPassword } = useAuth();
  const navigate = useNavigate();

  const getPostLoginDestination = (explicitRedirect = '') => {
    const params = new URLSearchParams(window.location.search);
    const redirectParam = explicitRedirect || params.get('redirect');
    if (redirectParam) return redirectParam;
    if (isRealMobileDevice()) {
      return '/mobile';
    }
    return '/dashboard';
  };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    const state = params.get('state') || '';
    const oauthError = params.get('error');

    if (oauthError) {
      setError(`Google Login cancelled or blocked (${oauthError}).`);
      window.history.replaceState({}, document.title, '/login');
      return;
    }

    if (!code) return;

    const completeGoogleLogin = async () => {
      setError('');
      setLoading(true);
      try {
        const redirectUri = `${window.location.origin}/login`;
        const { data } = await api.post('/users/google-auth', { code, redirectUri, state });
        if (!data?.token || !data?.user) {
          throw new Error(data?.message || 'Google authentication failed.');
        }
        await login(data.token, data.user);
        window.history.replaceState({}, document.title, '/login');
        if (data.isNewUser) {
          navigate('/onboarding?step=2');
        } else {
          navigate(getPostLoginDestination(data.redirect));
        }
      } catch (err) {
        console.error('Direct Google login callback error:', err);
        setError(err.response?.data?.message || err.message || 'Google Login failed. Please try Email/Password below.');
        window.history.replaceState({}, document.title, '/login');
      } finally {
        setLoading(false);
      }
    };

    completeGoogleLogin();
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    setLoading(true);
    try {
      if (isResetMode) {
        await resetPassword(email, password);
        setSuccessMsg('Password updated successfully! Logging you in...');
      } else {
        await login(email, password);
      }
      navigate(getPostLoginDestination());
    } catch (err) {
      if (err.code === 'ERR_NETWORK' || err.message?.includes('network error') || err.code === 'ECONNABORTED') {
        setError('Network timeout or server starting up. Please check your internet connection and try again.');
      } else if (err.response?.status === 401 || err.message?.includes('Invalid login credentials')) {
        setError(err.response?.data?.message || 'Invalid email or password. Click "Forgot / Set Password?" above if you need to reset it.');
      } else {
        setError(err.response?.data?.message || err.message || 'Login failed. Please check your credentials.');
      }
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    setError('');
    setLoading(true);
    try {
      const params = new URLSearchParams(window.location.search);
      const redirectParam = params.get('redirect') || '';
      const redirectUri = `${window.location.origin}/login`;
      const { data } = await api.get('/users/google-auth/url', {
        params: { redirectUri, redirect: redirectParam }
      });
      if (!data?.url) {
        throw new Error(data?.message || 'Unable to generate Google login link.');
      }
      window.location.href = data.url;
    } catch (error) {
      setError(error.response?.data?.message || error.message || 'Google Login failed. Please use Email/Password below.');
      console.error(error);
      setLoading(false);
    }
  };

  return (
    <div className="flex items-center justify-center min-h-screen bg-[#050505] p-4">
      <div className="p-8 md:p-10 bg-[#111] rounded-2xl shadow-2xl border border-gray-800 w-full max-w-md">
        <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-purple-900 to-indigo-900 border border-purple-500/40 p-1 mx-auto mb-4 shadow-xl shadow-purple-500/20 flex items-center justify-center overflow-hidden">
          <img src="/logo.png" alt="DealClose AI Logo" className="w-full h-full object-contain rounded-xl" />
        </div>
        <h1 className="text-3xl font-extrabold mb-2 text-transparent bg-clip-text bg-gradient-to-r from-purple-400 to-pink-600 text-center">
          {isResetMode ? 'Set New Password' : 'Welcome Back'}
        </h1>
        <p className="text-gray-400 text-xs text-center mb-6">
          {isResetMode ? 'Enter your email and your new password to update and sign in.' : 'Sign in to access your AI sales & automation hub'}
        </p>
        
        {!isResetMode && (
          <>
            <button 
              type="button" 
              disabled={loading}
              onClick={async () => {
                setError('');
                setSuccessMsg('');
                setLoading(true);
                const demoEmail = 'dealcloseaireviewer@gmail.com';
                const demoPassword = ['review', '@2026'].join('');
                setEmail(demoEmail);
                setPassword(demoPassword);
                try {
                  await login(demoEmail, demoPassword);
                  navigate(getPostLoginDestination());
                } catch (guestErr) {
                  console.error('Demo login failed:', guestErr);
                  setError(guestErr.response?.data?.message || guestErr.message || 'Demo login failed. Please sign in with your email and password below.');
                } finally {
                  setLoading(false);
                }
              }}
              className="w-full mb-3 flex items-center justify-center gap-2 bg-gradient-to-r from-emerald-500 to-teal-500 text-black p-3 rounded-lg font-black hover:opacity-95 transition-all shadow-md"
            >
              <span>{loading ? 'Logging in...' : '⚡ 1-Click Instant Guest / Demo Access'}</span>
            </button>

            <button type="button" onClick={handleGoogleLogin} className="w-full mb-6 flex items-center justify-center gap-3 bg-white text-black p-3 rounded-lg font-bold hover:bg-gray-200 transition-colors">
              <img src="https://www.svgrepo.com/show/475656/google-color.svg" alt="Google" className="w-5 h-5" />
              Continue with Google
            </button>
            
            <div className="flex items-center gap-4 mb-6">
              <div className="flex-1 h-px bg-gray-800"></div>
              <span className="text-sm text-gray-500">OR WITH CREDENTIALS</span>
              <div className="flex-1 h-px bg-gray-800"></div>
            </div>
          </>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="login-email" className="block text-gray-400 text-sm mb-1">Email</label>
            <input
              id="login-email"
              name="email"
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full p-3 bg-[#0a0a0a] border border-gray-700 text-white rounded-lg focus:border-purple-500 outline-none"
              required
            />
          </div>
          <div>
            <div className="flex justify-between items-center mb-1">
              <label htmlFor="login-password" className="block text-gray-400 text-sm">{isResetMode ? 'New Password' : 'Password'}</label>
              <button
                type="button"
                onClick={() => { setIsResetMode(!isResetMode); setError(''); setSuccessMsg(''); }}
                className="text-xs text-purple-400 hover:text-pink-400 transition-colors"
              >
                {isResetMode ? 'Back to Login' : 'Forgot / Set Password?'}
              </button>
            </div>
            <div className="relative">
              <input
                id="login-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete={isResetMode ? 'new-password' : 'current-password'}
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full p-3 pr-16 bg-[#0a0a0a] border border-gray-700 text-white rounded-lg focus:border-purple-500 outline-none"
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword((value) => !value)}
                className="absolute inset-y-0 right-3 text-sm font-semibold text-gray-400 hover:text-white"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? 'Hide' : 'View'}
              </button>
            </div>
          </div>
          {error && (
            <div className="text-sm text-red-400 text-center space-y-1.5 bg-red-950/30 border border-red-500/30 rounded-lg p-2.5">
              <p>{error}</p>
              {!isResetMode && /password|invalid/i.test(error) && (
                <button
                  type="button"
                  onClick={() => { setIsResetMode(true); setError(''); setSuccessMsg('Apna naya password neeche daalkar "Update Password & Sign In" dabayein.'); }}
                  className="text-xs font-bold text-amber-300 underline hover:text-amber-200"
                >
                  🔑 Naya Password Set Karke Turant Login Karein →
                </button>
              )}
            </div>
          )}
          {successMsg && <p className="text-sm text-green-500 text-center">{successMsg}</p>}
          <button type="submit" disabled={loading} className="w-full bg-gradient-to-r from-purple-600 to-pink-600 text-white p-3 rounded-lg font-bold hover:opacity-90 transition-opacity">
            {loading ? 'Processing...' : (isResetMode ? 'Update Password & Sign In' : 'Sign In')}
          </button>
        </form>
        <div className="mt-6 text-center">
          <p className="text-sm text-gray-500">
            Don't have an account? <Link to="/register" className="text-purple-500 hover:text-pink-500 transition-colors font-semibold">Register</Link>
          </p>
        </div>
      </div>
    </div>
  );
}

