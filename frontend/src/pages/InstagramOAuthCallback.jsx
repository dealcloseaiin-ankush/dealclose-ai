import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../services/api';

// ⚠️ This page ONLY handles the callback for the "Connect with Instagram Login"
// button (variant="instagram" in MetaConnectButton.jsx). It must always POST to
// /users/settings/instagram-basic-connect — never /users/settings/instagram-connect,
// which belongs to the separate "Connect via Facebook" flow and expects a
// Facebook Graph token, not an Instagram Login authorization code.

// ✅ FIX: Check for parameters outside the component to set initial state correctly.
// This avoids a cascading render and resolves the ESLint warning.
const urlParams = new URLSearchParams(window.location.search);
const codeFromUrl = urlParams.get('code');
const storedWorkspaceIdFromStorage = localStorage.getItem('instagramLoginWorkspaceId');
// ✅ FIX: Hardcode the redirect URI to match the one sent to Meta, preventing any mismatch.
const correctRedirectUri = 'https://www.dealcloseai.in/instagram-oauth-callback';
const initialError = (!codeFromUrl || !storedWorkspaceIdFromStorage)
  ? 'Missing authorization code or session data. Please try connecting again from Settings.'
  : null;

export default function InstagramOAuthCallback() {
  const navigate = useNavigate();
  const [message, setMessage] = useState('Connecting your Instagram account...');
  const [error, setError] = useState(initialError);

  useEffect(() => {
    // If there was an initial error, don't proceed with the API call.
    if (initialError) return;

    localStorage.removeItem('instagramLoginWorkspaceId');
    const returnTo = localStorage.getItem('instagramLoginReturnTo') || '/settings';
    localStorage.removeItem('instagramLoginReturnTo');

    // 🐛 FIX: The backend route for the Instagram Login (Basic Display) flow is 'instagram-basic-connect'.
    // ✅ FIX: Changed to call the correct backend route for Instagram Business Login flow.
    api.post('/users/settings/instagram-basic-connect', {
      authCode: codeFromUrl,
      workspaceId: storedWorkspaceIdFromStorage,
      redirectUri: correctRedirectUri, // Send the correct, hardcoded URI to the backend for validation.
    })
      .then(res => {
        if (res.data.success) {
          setMessage('🎉 Instagram Business account connected successfully!');
          if (res.data.webhookWarning) {
            setMessage(prev => prev + `\n\n⚠️ Warning: ${res.data.webhookWarning}`);
          }
          if (returnTo.startsWith('/mobile') || returnTo.startsWith('/app')) {
            localStorage.setItem('dealclose_mobile_onboard_step', '3');
            setTimeout(() => navigate(returnTo), 2000);
          } else if (returnTo.startsWith('/onboarding')) {
            setTimeout(() => navigate('/onboarding?step=3'), 2000);
          } else {
            setTimeout(() => navigate(returnTo), 2000);
          }
        } else {
          setError(res.data.message || 'Failed to connect Instagram.');
        }
      })
      .catch(err => {
        setError(err.response?.data?.message || err.message || 'An unexpected error occurred.');
      });
  }, [navigate]); // The dependencies are correct as they don't change.

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#050505] text-gray-100">
      <div className="text-center p-8 rounded-lg shadow-xl bg-[#111] border border-gray-800">
        {error ? (
          <p className="text-red-500 text-lg">❌ Error: {error}</p>
        ) : (
          <p className="text-green-400 text-lg">{message}</p>
        )}
        <p className="mt-4 text-sm text-gray-500">You will be redirected shortly.</p>
      </div>
    </div>
  );
}