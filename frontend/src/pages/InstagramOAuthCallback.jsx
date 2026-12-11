import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../services/api';

// ⚠️ This page ONLY handles the callback for the "Connect with Instagram Login"
// button (variant="instagram" in MetaConnectButton.jsx). It must always POST to
// /users/settings/instagram-basic-connect — never /users/settings/instagram-connect.

const REGISTERED_REDIRECT_URI = 'https://www.dealcloseai.in/instagram-oauth-callback';

function parseOAuthState(rawState) {
  if (!rawState) return null;
  try {
    return JSON.parse(decodeURIComponent(escape(atob(rawState))));
  } catch (e) {
    try {
      return JSON.parse(rawState);
    } catch (_) {
      return null;
    }
  }
}

export default function InstagramOAuthCallback() {
  const navigate = useNavigate();
  const [message, setMessage] = useState('Connecting your Instagram account...');
  const [error, setError] = useState(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const oauthError = params.get('error_description') || params.get('error');
    const code = params.get('code');
    const stateObj = parseOAuthState(params.get('state'));

    if (oauthError) {
      setError(decodeURIComponent(oauthError));
      return;
    }

    // If user initiated OAuth from another origin (e.g. dealcloseai.in without www or Android WebView),
    // Meta redirected to www.dealcloseai.in where JWT token may not be in localStorage.
    // Forward cleanly back to the initiating origin on the same dealcloseai.in domain / localhost.
    const targetOrigin = stateObj?.origin;
    const hasJwt = Boolean(localStorage.getItem('token'));
    if (
      targetOrigin &&
      !hasJwt &&
      targetOrigin !== window.location.origin &&
      (/^https:\/\/([a-z0-9-]+\.)?dealcloseai\.in$/i.test(targetOrigin) ||
        /^http:\/\/localhost(:\d+)?$/i.test(targetOrigin))
    ) {
      window.location.replace(`${targetOrigin}/instagram-oauth-callback${window.location.search}`);
      return;
    }

    const workspaceId = stateObj?.workspaceId || localStorage.getItem('instagramLoginWorkspaceId') || 'main';
    const returnTo = stateObj?.returnTo || localStorage.getItem('instagramLoginReturnTo') || '/settings';

    if (!code) {
      setError('Missing authorization code from Instagram. Please try connecting again.');
      return;
    }

    localStorage.removeItem('instagramLoginWorkspaceId');
    localStorage.removeItem('instagramLoginReturnTo');
    localStorage.removeItem('instagramLoginRedirectUri');

    api.post('/users/settings/instagram-basic-connect', {
      authCode: code,
      workspaceId,
      redirectUri: REGISTERED_REDIRECT_URI,
    })
      .then(res => {
        if (res.data.success) {
          setMessage('🎉 Instagram Business account connected successfully!');
          if (res.data.webhookWarning) {
            setMessage(prev => prev + `\n\n⚠️ Warning: ${res.data.webhookWarning}`);
          }
          if (returnTo.startsWith('/mobile') || returnTo.startsWith('/app')) {
            localStorage.setItem('dealclose_mobile_onboard_step', '3');
            setTimeout(() => navigate(returnTo), 1500);
          } else if (returnTo.startsWith('/onboarding')) {
            setTimeout(() => navigate('/onboarding?step=3'), 1500);
          } else {
            setTimeout(() => navigate(returnTo), 1500);
          }
        } else {
          setError(res.data.message || 'Failed to connect Instagram.');
        }
      })
      .catch(err => {
        setError(err.response?.data?.message || err.message || 'An unexpected error occurred.');
      });
  }, [navigate]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#050505] text-gray-100">
      <div className="text-center p-8 rounded-lg shadow-xl bg-[#111] border border-gray-800 max-w-md mx-4">
        {error ? (
          <p className="text-red-500 text-lg">❌ Error: {error}</p>
        ) : (
          <p className="text-green-400 text-lg whitespace-pre-line">{message}</p>
        )}
        <p className="mt-4 text-sm text-gray-500">You will be redirected shortly.</p>
      </div>
    </div>
  );
}
