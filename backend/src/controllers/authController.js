const User = require('../models/userModel');
const jwt = require('jsonwebtoken');

// 🚀 MEGA DEBUG (BACKEND): Yeh server start hote hi Render logs me print hoga.
// Isse Render se aa rahe saare environment variables dikh jayenge.
console.log('================== [RENDER ENV DEBUG] ==================');
console.log('Yeh Render se aa rahe variables hain (backend):');
console.log('META_APP_ID:', process.env.META_APP_ID ? 'Present ✅' : 'MISSING ❌');
console.log('META_APP_SECRET:', process.env.META_APP_SECRET ? 'Present ✅' : 'MISSING ❌');
console.log('INSTAGRAM_META_APP_ID:', process.env.INSTAGRAM_META_APP_ID ? 'Present ✅' : 'MISSING ❌');
console.log('INSTAGRAM_META_APP_SECRET:', process.env.INSTAGRAM_META_APP_SECRET ? 'Present ✅' : 'MISSING ❌');
console.log('========================================================');

const bcrypt = require('bcryptjs');
const Flow = require('../models/flowModel');
const Post = require('../models/postModel');
const mongoose = require('mongoose');
const axios = require('axios');

/**
 * ============================================================================
 * ⚠️ ARCHITECTURE NOTE — TWO SEPARATE, NON-INTERCHANGEABLE INSTAGRAM FLOWS ⚠️
 * ============================================================================
 * This app has TWO independent Instagram connect buttons in Settings.jsx:
 *
 * BUTTON 1: "Connect via Facebook" (variant="facebook")
 *   - Frontend: MetaConnectButton.jsx, uses window.FB.login() (Facebook JS SDK)
 *   - Scopes: instagram_basic, instagram_content_publish, instagram_manage_comments,
 *     instagram_manage_insights, instagram_manage_messages, business_management,
 *     pages_show_list, pages_read_engagement, pages_manage_metadata, pages_messaging
 *   - Backend: exports.instagramConnect (below) — requires a Facebook Page linked
 *     to an Instagram Business Account. Uses graph.facebook.com for EVERYTHING.
 *   - Route: POST /users/settings/instagram-connect
 *   - Token type: Facebook Graph API long-lived token (fb_exchange_token)
 *   - Uses META_APP_ID / META_APP_SECRET (the MAIN Facebook App credentials) —
 *     NEVER the Instagram-specific App ID/Secret. window.FB.init() on the
 *     frontend uses META_APP_ID, so the backend token exchange MUST use the
 *     same App ID or Meta will reject the token as "invalid app".
 *   - Followed by: exports.instagramConnectSelected (user picks which Page/IG
 *     account from a list, since one FB login can have multiple Pages)
 *
 * BUTTON 2: "Connect with Instagram Login" (variant="instagram")
 *   - Frontend: MetaConnectButton.jsx, does a FULL REDIRECT to
 *     https://www.instagram.com/oauth/authorize (NOT the Facebook JS SDK)
 *   - Scopes: ONLY these 5 exist for this product — never use any other scope name:
 *     instagram_business_basic, instagram_business_content_publish,
 *     instagram_business_manage_comments, instagram_business_manage_messages,
 *     instagram_business_manage_insights
 *   - No Facebook Page involved at all — this is Page-optional by design.
 *   - Backend: exports.instagramBasicConnect (below) — uses api.instagram.com for
 *     the code exchange and graph.instagram.com for EVERYTHING after (never
 *     graph.facebook.com).
 *   - Uses META_INSTAGRAM_LOGIN_APP_ID / META_INSTAGRAM_APP_SECRET (the SEPARATE
 *     Instagram App credentials) — NEVER the main Facebook App credentials.
 *   - Route: POST /users/settings/instagram-basic-connect
 *   - Callback page: InstagramOAuthCallback.jsx posts to this exact route.
 *
 * 🚫 DO NOT merge these two functions, share scopes between them, share App
 * ID/Secret constants between them, or make one call the other's helper
 * functions. They are different Meta products with different OAuth servers,
 * different Graph API hosts, AND different App credentials. Mixing them
 * causes silent failures like "Invalid platform app", "Invalid App ID", or
 * pages/chats not loading.
 *
 * If asked to add a feature to "Instagram connect", ALWAYS ask or infer which
 * of the two buttons/flows it applies to before editing.
 * ============================================================================
 */

if (!process.env.JWT_SECRET) {
  throw new Error('FATAL: JWT_SECRET environment variable is not set. Server will not start without it.');
}
const JWT_SECRET = process.env.JWT_SECRET;
const BCRYPT_HASH_PATTERN = /^\$2[aby]\$/;

// ✅ FIX: FLOW 1 (Facebook Login for Business) credentials — the MAIN Facebook App.
// window.FB.init() on the frontend uses META_APP_ID, so every backend call in the
// Facebook-linked flow MUST use these same two constants, never the Instagram ones.
const META_APP_ID = process.env.META_APP_ID;
const META_APP_SECRET = process.env.META_APP_SECRET;

// ✅ FIX: FLOW 2 (Instagram Login) credentials — the SEPARATE Instagram App.
// Falls back to the main Facebook App credentials only if dedicated Instagram
// credentials were never configured.
const META_INSTAGRAM_LOGIN_APP_ID = process.env.INSTAGRAM_META_APP_ID || process.env.META_APP_ID; // ✅ FIX: Corrected env var name
const META_INSTAGRAM_APP_SECRET = process.env.INSTAGRAM_META_APP_SECRET || process.env.META_APP_SECRET; // ✅ FIX: Corrected env var name

const normalizeEmail = (email) => (email || '').trim().toLowerCase();

const isBcryptHash = (password) => BCRYPT_HASH_PATTERN.test(password || '');

const compareLoginPassword = async (inputPassword, storedPassword) => {
  if (!storedPassword) return false;
  if (isBcryptHash(storedPassword)) {
    const bcryptCompatibleHash = storedPassword.startsWith('$2y$')
      ? storedPassword.replace('$2y$', '$2b$')
      : storedPassword;
    return bcrypt.compare(inputPassword, bcryptCompatibleHash);
  }
  return inputPassword === storedPassword;
};

// 🔥 HELPER: Magic Onboarding - Auto-create default flows based on business type
const autoCreateDefaultFlow = async (userId, businessDescription, businessName, city = '', area = '', topProducts = []) => {
    try {
        const isInfluencer = /influencer|creator|collab|vlogger|youtuber|artist|model/i.test(businessDescription || '');
        const isRealEstate = /property|real estate|flat|plot|builder|broker|realtor/i.test(businessDescription || '');
        const locationLabel = [area, city].filter(Boolean).join(', ');
        const shopWithLoc = locationLabel ? `${businessName || 'our store'} (${locationLabel})` : (businessName || 'our store');
        const productNames = (Array.isArray(topProducts) ? topProducts : [])
          .map((p) => (typeof p === 'string' ? p : p?.name || ''))
          .filter(Boolean)
          .slice(0, 3);
        const productText = productNames.length > 0 ? productNames.join(', ') : 'best-selling items';

        if (isInfluencer) {
            // Check if Creator flow already exists
            const existing = await Flow.findOne({ userId, platform: 'instagram', name: /collab|creator/i });
            if (!existing) {
                const flowData = {
                    nodes: [
                      { id: '1', type: 'trigger', data: { triggerType: 'keyword', keyword: 'collab, sponsor, brand, pr, ad, promotion, fan, rate' }, position: { x: 400, y: 50 } },
                      { id: '2', type: 'menu', data: { message: 'Hi! 👋 Thanks for reaching out. What are you looking for?', opt1: 'Collab / PR', opt2: 'Brand Promotion', opt3: 'Just a Fan ❤️' }, position: { x: 400, y: 160 } },
                      { id: '3', type: 'askQuestion', data: { question: 'Awesome! Please share your Brand Name, Budget, and Campaign Details.', replyType: 'open' }, position: { x: 100, y: 350 } },
                      { id: '4', type: 'askQuestion', data: { question: 'Great! What kind of promotion? (Reel/Story) Will you provide the script? And what is the budget?', replyType: 'open' }, position: { x: 400, y: 350 } },
                      { id: '5', type: 'message', data: { message: 'Aww! Thank you so much for the love and support! Means the world to me. ❤️✨' }, position: { x: 700, y: 350 } },
                      { id: '6', type: 'message', data: { message: 'Thank you! ✅ I have saved your details. My team will review and share the Media Kit shortly!' }, position: { x: 250, y: 550 } }
                    ],
                    edges: [ { id: 'e1-2', source: '1', target: '2' }, { id: 'e2-3', source: '2', target: '3', sourceHandle: 'opt_0' }, { id: 'e2-4', source: '2', target: '4', sourceHandle: 'opt_1' }, { id: 'e2-5', source: '2', target: '5', sourceHandle: 'opt_2' }, { id: 'e3-6', source: '3', target: '6', sourceHandle: 'replied' }, { id: 'e4-6', source: '4', target: '6', sourceHandle: 'replied' } ]
                };
                await Flow.create({ userId, workspaceId: 'main', platform: 'instagram', name: "Instagram Creator Collab Flow", flowData });
                console.log(`✅ [Magic Onboarding] Created 'Instagram Creator Collab Flow' for influencer ${userId}.`);
            }
        } else if (isRealEstate) {
            // Real Estate: WhatsApp Flow + Instagram Property Tour Flow
            const existingWA = await Flow.findOne({ userId, platform: 'whatsapp' });
            if (!existingWA) {
                const waFlowData = {
                  nodes: [
                    { id: '1', type: 'trigger', data: { triggerType: 'keyword', keyword: 'hi, hello, property, buy, rent, flat, plot, site visit' }, position: { x: 400, y: 50 } },
                    { id: '2', type: 'askQuestion', data: { question: `Welcome to ${businessName || 'our Real Estate agency'}! 🏢 Are you looking to Buy or Rent a property?`, replyType: 'open' }, position: { x: 400, y: 160 } },
                    { id: '3', type: 'askQuestion', data: { question: 'Great! To help you find the best property, please share your preferred City and Budget.', replyType: 'open' }, position: { x: 400, y: 310 } },
                    { id: '4', type: 'message', data: { message: 'Thanks, {{name}}! I have saved your requirements. Our property specialist will contact you with top verified options! ⏳' }, position: { x: 400, y: 460 } }
                  ],
                  edges: [ { id: 'e1-2', source: '1', target: '2' }, { id: 'e2-3', source: '2', target: '3', sourceHandle: 'replied' }, { id: 'e3-4', source: '3', target: '4', sourceHandle: 'replied' } ]
                };
                await Flow.create({ userId, workspaceId: 'main', platform: 'whatsapp', name: "Real Estate WhatsApp Lead Flow", flowData: waFlowData });
            }

            const existingIG = await Flow.findOne({ userId, platform: 'instagram' });
            if (!existingIG) {
                const igFlowData = {
                  nodes: [
                    { id: '1', type: 'trigger', data: { triggerType: 'keyword', keyword: 'hi, price, brochure, location, details, book' }, position: { x: 400, y: 50 } },
                    { id: '2', type: 'menu', data: { message: `Welcome to ${businessName || 'our properties'}! 🏡 How can we assist you?`, opt1: 'Get Price & Brochure 📄', opt2: 'Book Free Site Visit 🚗', opt3: 'Speak to Advisor 📞' }, position: { x: 400, y: 160 } },
                    { id: '3', type: 'askQuestion', data: { question: 'Please share your Name and Phone Number so we can send the project brochure & floor plan on WhatsApp.', replyType: 'open' }, position: { x: 100, y: 350 } },
                    { id: '4', type: 'askQuestion', data: { question: 'Great! What day & time would you prefer for the site visit? Also share your Contact Number.', replyType: 'open' }, position: { x: 400, y: 350 } },
                    { id: '5', type: 'message', data: { message: 'Our senior property consultant will DM / Call you right away!' }, position: { x: 700, y: 350 } },
                    { id: '6', type: 'message', data: { message: 'Thank you! ✅ Details noted. We are preparing your tour pass & brochure now!' }, position: { x: 250, y: 550 } }
                  ],
                  edges: [ { id: 'e1-2', source: '1', target: '2' }, { id: 'e2-3', source: '2', target: '3', sourceHandle: 'opt_0' }, { id: 'e2-4', source: '2', target: '4', sourceHandle: 'opt_1' }, { id: 'e2-5', source: '2', target: '5', sourceHandle: 'opt_2' }, { id: 'e3-6', source: '3', target: '6', sourceHandle: 'replied' }, { id: 'e4-6', source: '4', target: '6', sourceHandle: 'replied' } ]
                };
                await Flow.create({ userId, workspaceId: 'main', platform: 'instagram', name: "Instagram Property Inquiry Flow", flowData: igFlowData });
            }
        } else {
            // General / E-Commerce / Retail / Service Business
            const existingWA = await Flow.findOne({ userId, platform: 'whatsapp' });
            if (!existingWA) {
                const waFlowData = {
                    nodes: [
                      { id: '1', type: 'trigger', data: { triggerType: 'keyword', keyword: 'hi, hello, price, rate, info, catalog, order, support' }, position: { x: 400, y: 50 } },
                      { id: '2', type: 'askQuestion', data: { question: `Namaste! Welcome to *${shopWithLoc}* 👋 Hamare paas ${productText} uplabdh hain. Aapka Good Name aur kis cheez ka rate/details chahiye?`, replyType: 'open' }, position: { x: 400, y: 160 } },
                      { id: '3', type: 'menu', data: { message: 'Dhanyavaad {{name}}! Batayein hum aapki kaise madad karein?', opt1: 'Best Price & Catalog 📦', opt2: 'Shop Timing & Location 📍', opt3: 'Talk to Owner / Sales 📞' }, position: { x: 400, y: 310 } },
                      { id: '4', type: 'message', data: { message: `Great! Hamare *${shopWithLoc}* me ${productText} best rate par milte hain. Apni requirement likh dein — turant quote mil jayega!` }, position: { x: 100, y: 500 } },
                      { id: '5', type: 'message', data: { message: `📍 Humara store *${shopWithLoc}* me hai. Visit karne se pehle message ya call zaroor karein!` }, position: { x: 400, y: 500 } },
                      { id: '6', type: 'message', data: { message: 'Bilkul! Hamari team aapko jaldi call / WhatsApp karegi 📞' }, position: { x: 700, y: 500 } }
                    ],
                    edges: [ { id: 'e1-2', source: '1', target: '2' }, { id: 'e2-3', source: '2', target: '3', sourceHandle: 'replied' }, { id: 'e3-4', source: '3', target: '4', sourceHandle: 'opt_0' }, { id: 'e3-5', source: '3', target: '5', sourceHandle: 'opt_1' }, { id: 'e3-6', source: '3', target: '6', sourceHandle: 'opt_2' } ]
                };
                await Flow.create({ userId, workspaceId: 'main', platform: 'whatsapp', name: "WhatsApp Business Lead Flow", flowData: waFlowData });
            }

            const existingIG = await Flow.findOne({ userId, platform: 'instagram' });
            if (!existingIG) {
                const igFlowData = {
                    nodes: [
                      { id: '1', type: 'trigger', data: { triggerType: 'keyword', keyword: 'hi, hello, price, rate, details, buy, link, order' }, position: { x: 400, y: 50 } },
                      { id: '2', type: 'menu', data: { message: `Welcome to *${shopWithLoc}*! 🎉 Kis cheez ki jankari chahiye?`, opt1: 'Price & Catalog 📦', opt2: 'Location & Contact 📍', opt3: 'Order / Inquiry 💬' }, position: { x: 400, y: 160 } },
                      { id: '3', type: 'message', data: { message: `✨ *${shopWithLoc}* me ${productText} best quality & genuine rate par uplabdh hai! Apna item aur quantity batayein.` }, position: { x: 100, y: 350 } },
                      { id: '4', type: 'message', data: { message: `📍 Store: *${shopWithLoc}*. DM me apna WhatsApp number share karein taaki hum full catalog & location bhej sakein!` }, position: { x: 400, y: 350 } },
                      { id: '5', type: 'askQuestion', data: { question: 'Apna Naam, Item Name aur Mobile Number share karein — hamari team turant contact karegi!', replyType: 'open' }, position: { x: 700, y: 350 } },
                      { id: '6', type: 'message', data: { message: 'Dhanyavaad! ✅ Aapki inquiry save ho gayi hai, hum jaldi contact karenge.' }, position: { x: 700, y: 550 } }
                    ],
                    edges: [ { id: 'e1-2', source: '1', target: '2' }, { id: 'e2-3', source: '2', target: '3', sourceHandle: 'opt_0' }, { id: 'e2-4', source: '2', target: '4', sourceHandle: 'opt_1' }, { id: 'e2-5', source: '2', target: '5', sourceHandle: 'opt_2' }, { id: 'e5-6', source: '5', target: '6', sourceHandle: 'replied' } ]
                };
                await Flow.create({ userId, workspaceId: 'main', platform: 'instagram', name: "Instagram Business Offer & Lead Flow", flowData: igFlowData });
            }
        }
        console.log(`✅ [Magic Onboarding] Default flows set up for user ${userId}.`);
    } catch (error) {
        console.error(`❌ [Magic Onboarding] Failed to auto-create flow for user ${userId}:`, error.message);
    }
};

/**
 * @desc    Creates a dedicated test account for Meta App Review, if it doesn't already exist.
 *          This function is called once on server startup.
 */
exports.createMetaReviewerAccount = async () => {
  const reviewerEmail = 'dealcloseaireviewer@gmail.com';
  const reviewerPassword = 'review@2026';

  try {
    const existingReviewer = await User.findOne({ email: reviewerEmail });
    if (existingReviewer) {
      console.log('✅ [Meta Reviewer] Test account already exists.');
      return;
    }

    console.log('⏳ [Meta Reviewer] Creating dedicated test account...');
    await User.create({
      email: reviewerEmail,
      password: reviewerPassword, // The pre-save hook will hash this automatically
      fullName: 'Meta Reviewer',
      businessName: 'Meta Review Business',
      role: 'owner', // Give them owner role to test all features
    });
    console.log('✅ [Meta Reviewer] Test account created successfully!');
  } catch (error) {
    console.error('❌ [Meta Reviewer] Failed to create test account:', error.message);
  }
};

const resolveGoogleLoginRedirectUri = (req, explicitUri = '') => {
  if (explicitUri && /^https?:\/\//i.test(String(explicitUri).trim())) {
    return String(explicitUri).trim();
  }
  const origin = req?.headers?.origin || req?.headers?.referer;
  if (origin) {
    try {
      return `${new URL(origin).origin}/login`;
    } catch (_) {}
  }
  const frontendUrl = (process.env.FRONTEND_URL || 'https://www.dealcloseai.in').replace(/\/+$/, '');
  return `${frontendUrl}/login`;
};

const upsertOAuthUserAndSignToken = async ({ email: rawEmail, providerId, name, avatar = '' }) => {
  const email = normalizeEmail(rawEmail);
  if (!email || !providerId) {
    const err = new Error('Missing Google account details. Please try login again.');
    err.status = 400;
    throw err;
  }

  let isNewUser = false;
  let user = await User.findOne({ email });

  if (!user) {
    try {
      isNewUser = true;
      user = await User.create({
        email,
        supabaseId: String(providerId),
        name: name || `User-${email.split('@')[0]}`,
        fullName: name || `User-${email.split('@')[0]}`,
        ...(avatar ? { logo: avatar } : {}),
        password: String(providerId) || `google-oauth-dummy-${Date.now()}`
      });
    } catch (createError) {
      if (createError?.code !== 11000) throw createError;
      user = await User.findOne({ email });
      isNewUser = false;
      if (!user) throw createError;
    }
  } else {
    const patch = {};
    if (!user.role) {
      patch.role = 'owner';
      user.role = 'owner';
    }
    if (!user.supabaseId) {
      patch.supabaseId = String(providerId);
      user.supabaseId = String(providerId);
    }
    if (Object.keys(patch).length > 0) {
      await User.updateOne({ _id: user._id }, { $set: patch });
    }
  }

  if (isNewUser) {
    await autoCreateDefaultFlow(user._id, '', user.fullName);
  }
  const token = jwt.sign({ id: user._id }, JWT_SECRET, { expiresIn: '30d' });
  return { token, user, isNewUser };
};

// @desc    Get Direct Google OAuth Login URL (No Supabase dependency)
// @route   GET /api/users/google-auth/url
exports.googleAuthUrl = async (req, res) => {
  try {
    const clientId = process.env.GOOGLE_LOGIN_CLIENT_ID || process.env.GOOGLE_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_LOGIN_CLIENT_SECRET || process.env.GOOGLE_CLIENT_SECRET;
    if (!clientId || !clientSecret) {
      return res.status(500).json({ success: false, message: 'Google OAuth credentials are not configured on the server.' });
    }

    const redirectUri = resolveGoogleLoginRedirectUri(req, req.query.redirectUri);
    const state = Buffer.from(JSON.stringify({ redirect: String(req.query.redirect || '') })).toString('base64url');
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      access_type: 'online',
      prompt: 'select_account',
      state
    });

    res.status(200).json({
      success: true,
      url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
      redirectUri
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message || 'Failed to initiate Google login.' });
  }
};

// @desc    Exchange Direct Google OAuth Code & Sign In / Register (No Supabase dependency)
// @route   POST /api/users/google-auth
exports.googleDirectAuth = async (req, res) => {
  try {
    const { code, redirectUri, state } = req.body;
    const clientId = process.env.GOOGLE_LOGIN_CLIENT_ID || process.env.GOOGLE_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_LOGIN_CLIENT_SECRET || process.env.GOOGLE_CLIENT_SECRET;

    if (!code) {
      return res.status(400).json({ success: false, message: 'Authorization code is required.' });
    }
    if (!clientId || !clientSecret) {
      return res.status(500).json({ success: false, message: 'Google OAuth credentials are not configured on the server.' });
    }

    const resolvedRedirect = resolveGoogleLoginRedirectUri(req, redirectUri);
    const tokenParams = new URLSearchParams({
      code: String(code),
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: resolvedRedirect,
      grant_type: 'authorization_code'
    });

    const tokenRes = await axios.post('https://oauth2.googleapis.com/token', tokenParams.toString(), {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      timeout: 12000
    });

    const googleAccessToken = tokenRes.data?.access_token;
    if (!googleAccessToken) {
      return res.status(400).json({ success: false, message: 'Google did not return an access token.' });
    }

    const profileRes = await axios.get('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${googleAccessToken}` },
      timeout: 10000
    });

    const { sub, email, name, picture } = profileRes.data || {};
    const { token, user, isNewUser } = await upsertOAuthUserAndSignToken({
      email,
      providerId: sub,
      name,
      avatar: picture
    });

    let redirectPath = '';
    if (state) {
      try {
        redirectPath = JSON.parse(Buffer.from(String(state), 'base64url').toString('utf8'))?.redirect || '';
      } catch (_) {}
    }

    res.status(200).json({ success: true, token, user, isNewUser, redirect: redirectPath });
  } catch (error) {
    const googleErr = error.response?.data?.error_description || error.response?.data?.error || error.message;
    console.error('❌ [Direct Google Login Error]:', googleErr);
    res.status(error.status || 400).json({
      success: false,
      message: `Google Login failed: ${googleErr}`
    });
  }
};

// @desc    Sync Supabase User with MongoDB (Backward-compatible fallback)
// @route   POST /api/users/supabase-auth
exports.supabaseAuth = async (req, res) => {
  const { supabaseId, name } = req.body;
  const email = normalizeEmail(req.body.email);

  try {
    const { token, user } = await upsertOAuthUserAndSignToken({ email, providerId: supabaseId, name });
    res.status(200).json({ success: true, token, user });
  } catch (error) {
    console.error('❌ [DEBUG] CRITICAL CRASH in supabaseAuth:', error);
    res.status(error.status || 500).json({
      success: false,
      message: error.status === 400 ? error.message : `Server error during Google login sync: ${error.message}`
    });
  }
};

// @desc    Connect WhatsApp via Embedded Signup
// @route   POST /api/users/settings/whatsapp-connect
exports.whatsappConnect = async (req, res) => {
  try {
    const { authCode, workspaceId } = req.body;
    const userId = req.user?._id || req.user?.id;

    if (!userId || !authCode) {
      return res.status(400).json({ success: false, message: 'Missing authCode or unauthorized session' });
    }

    const APP_ID = process.env.META_APP_ID;
    const APP_SECRET = process.env.META_APP_SECRET;
    
    if (!APP_ID || !APP_SECRET) return res.status(400).json({ success: false, message: 'Backend .env is missing META_APP_ID or META_APP_SECRET' });

    // 1. Exchange the authCode for a System User Access Token (unless already an access token)
    let clientAccessToken = String(authCode || '').trim();
    if (!clientAccessToken.startsWith('EAA')) {
      const tokenResponse = await axios.get(`https://graph.facebook.com/v19.0/oauth/access_token`, {
        params: {
          client_id: APP_ID,
          client_secret: APP_SECRET,
          code: clientAccessToken
        }
      });
      clientAccessToken = tokenResponse.data?.access_token;
    }

    if (!clientAccessToken) {
      return res.status(400).json({ success: false, message: 'Meta returned no WhatsApp access token. Please retry Embedded Signup.' });
    }

    // 2. Fetch the WABA (WhatsApp Business Account) ID and Phone Number ID using the new token
    // Meta's debug_token endpoint gives us the business boundaries
    const debugResponse = await axios.get(`https://graph.facebook.com/v19.0/debug_token`, {
      params: {
        input_token: clientAccessToken,
        access_token: `${APP_ID}|${APP_SECRET}`
      }
    });

    const granularScopes = debugResponse.data?.data?.granular_scopes || [];
    const wabaIds =
      granularScopes.find(s => s.scope === 'whatsapp_business_messaging')?.target_ids ||
      granularScopes.find(s => s.scope === 'whatsapp_business_management')?.target_ids ||
      [];
    
    console.log(`\n================== [META WHATSAPP DEBUG] ==================`);
    console.log(`🔍 1. WABA IDs Found from Meta:`, wabaIds);
    
    if (wabaIds.length === 0) {
      return res.status(400).json({ success: false, message: 'Could not find a valid WhatsApp Business Account for this user.' });
    }

    // 🔥 FIX: Prevent Branch from stealing Main's Meta Assets
    const userDb = await User.findById(userId);
    const usedPhoneIds = [];
    if (userDb.whatsappConfig && userDb.whatsappConfig.phoneNumberId) {
      if (workspaceId !== 'main') usedPhoneIds.push(userDb.whatsappConfig.phoneNumberId);
    }
    if (userDb.workspaces) {
      userDb.workspaces.forEach(w => {
        if (w._id.toString() !== workspaceId && w.whatsappConfig && w.whatsappConfig.phoneNumberId) {
          usedPhoneIds.push(w.whatsappConfig.phoneNumberId);
        }
      });
    }

    let targetPhone = null;
    let targetWaba = null;
    // 🐛 FIX: Added a null check for userDb.workspaces to prevent a crash if the array doesn't exist.
    // This was causing a `TypeError: Cannot read properties of undefined (reading 'find')` when connecting to a workspace.
    let requestedPhoneId = workspaceId && workspaceId !== 'main' 
      ? userDb.workspaces?.find(w => w._id.toString() === workspaceId)?.whatsappConfig?.phoneNumberId : userDb.whatsappConfig?.phoneNumberId;

    const allPhones = [];
    // 3. Fetch Phone Number ID attached to this WABA
    for (const wId of wabaIds) {
      try {
        const phoneResponse = await axios.get(`https://graph.facebook.com/v19.0/${wId}/phone_numbers`, {
          headers: { Authorization: `Bearer ${clientAccessToken}` }
        });
        const phones = phoneResponse.data.data || [];
        console.log(`🔍 2. Phones found for WABA ${wId}:`, phones.map(p => `${p.display_phone_number} (ID: ${p.id})`));
        for (const p of phones) allPhones.push({ ...p, wabaId: wId });
      } catch (err) {
        console.log('Skipping WABA, no phones:', err.message);
      }
    }
    
    console.log(`🔍 3. Total Phones Extracted:`, allPhones.length);

    if (requestedPhoneId) {
      // If user is re-authorizing the same connected number, match it first;
      // otherwise allow switching to a newly authorized unused number from Meta.
      const samePhoneMatch = allPhones.find(p => p.id === requestedPhoneId);
      const newUnusedMatch = !samePhoneMatch ? allPhones.find(p => !usedPhoneIds.includes(p.id)) : null;
      const match = samePhoneMatch || newUnusedMatch;
      if (match) {
        targetPhone = match; targetWaba = match.wabaId;
      } else {
        return res.status(400).json({ success: false, message: `Target Phone ID (${requestedPhoneId}) ya koi naya unused number Meta se nahi mila! Please Reconnect karke 'Edit Settings' me apna number tick karein.` });
      }
    } else {
      const match = allPhones.find(p => !usedPhoneIds.includes(p.id));
      if (match) {
        targetPhone = match; targetWaba = match.wabaId;
      } else {
        return res.status(400).json({ success: false, message: `No new WhatsApp numbers found! The numbers Meta returned are already in use by your other branches. Please click 'Edit Settings' in the Meta popup and tick your NEW number.` });
      }
    }
    console.log(`✅ 4. TARGET PHONE SELECTED:`, targetPhone.display_phone_number);
    console.log(`===========================================================\n`);

    // 🚀 SAFETY CHECK: Prevent same WhatsApp number connecting to two different app accounts
    const conflictUser = await User.findOne({
      _id: { $ne: userId },
      $or: [
        { 'whatsappConfig.phoneNumberId': targetPhone.id },
        { 'workspaces.whatsappConfig.phoneNumberId': targetPhone.id }
      ]
    });

    if (conflictUser) {
      console.log(`❌ [Conflict Check] Phone ${targetPhone.id} already connected to another account: ${conflictUser.email}`);
      return res.status(409).json({
        success: false,
        message: `Yeh WhatsApp number pehle se kisi aur account (${conflictUser.email}) se connected hai. Agar yeh aapka hi doosra account hai, pehle wahan se disconnect karein, ya support se contact karein.`
      });
    }

    // Business ID nikalne ke liye (payment page ka deep-link banane ke kaam aayega)
    let ownerBusinessId = null;
    try {
      const wabaInfoRes = await axios.get(
        `https://graph.facebook.com/v19.0/${targetWaba}`,
        {
          params: { fields: 'owner_business_info' },
          headers: { Authorization: `Bearer ${clientAccessToken}` }
        }
      );
      ownerBusinessId = wabaInfoRes.data?.owner_business_info?.id || null;
      console.log(`✅ 6. [Business ID] Owner Business ID fetched:`, ownerBusinessId);
    } catch (bizErr) {
      console.log('⚠️ [Business ID] Warning:', bizErr.response?.data || bizErr.message);
    }

    const waConfigObj = {
      accessToken: clientAccessToken,
      wabaId: targetWaba,
      phoneNumberId: targetPhone.id,
      connectedPhone: targetPhone.display_phone_number,
      ownerBusinessId: ownerBusinessId
    };

    // 🚀 NEW STEP: Register phone number on Cloud API (activates messaging)
    // Isके bina number sirf "verified" रहेगा, messages send/receive नहीं करेगा
    try {
      await axios.post(
        `https://graph.facebook.com/v19.0/${targetPhone.id}/register`,
        { messaging_product: 'whatsapp', pin: '123456' },
        { headers: { Authorization: `Bearer ${clientAccessToken}` } }
      );
      console.log(`✅ 5. [Meta Register] Phone ${targetPhone.id} registered for messaging.`);
    } catch (regErr) {
      console.log('⚠️ [Meta Register] Warning (continuing anyway):', regErr.response?.data || regErr.message);
    }

    // 🚀 NEW STEP: Subscribe app to this WABA for message/status webhooks
    try {
      await axios.post(
        `https://graph.facebook.com/v19.0/${targetWaba}/subscribed_apps`,
        {},
        { headers: { Authorization: `Bearer ${clientAccessToken}` } }
      );
      console.log(`✅ 7. [WABA Subscribe] App subscribed to WABA ${targetWaba} for webhooks.`);
    } catch (subErr) {
      console.log('⚠️ [WABA Subscribe] Warning:', subErr.response?.data || subErr.message);
    }


    // 4. Mongoose Model strict-mode Bypass: Using updateOne to force save
    if (workspaceId && workspaceId !== 'main') {
      await User.updateOne(
        { _id: userId, "workspaces._id": workspaceId },
        { $set: { "workspaces.$.whatsappConfig": waConfigObj } },
        { strict: false }
      );
    } else {
      await User.updateOne({ _id: userId }, { $set: { whatsappConfig: waConfigObj } }, { strict: false });
    }

    // Fetch fresh raw object
    const updatedUser = await User.findById(userId).lean();

    const savedData = workspaceId && workspaceId !== 'main' ? updatedUser.workspaces.find(w => w._id.toString() === workspaceId)?.whatsappConfig : updatedUser.whatsappConfig;
    res.status(200).json({ success: true, message: 'WhatsApp successfully connected via Meta!', data: savedData });
  } catch (error) {
    console.error('Meta Connect Error:', error.response?.data || error.message);
    const metaErrMsg = error.response?.data?.error?.message || error.message || 'Failed to connect Meta account. Check server logs.';
    res.status(500).json({ success: false, message: metaErrMsg });
  }
};

/**
 * Exchanges a short-lived access token for a long-lived one.
 * ⚠️ FLOW 1 ONLY (Facebook Login for Business) — always uses META_APP_ID /
 * META_APP_SECRET, never the Instagram-specific credentials.
 */
const getLongLivedAccessToken = async (shortLivedToken) => {
  const url = `https://graph.facebook.com/v19.0/oauth/access_token`;
  const params = {
    grant_type: 'fb_exchange_token',
    // ✅ FIX: Must match the App ID used by window.FB.init() on the frontend
    // (META_APP_ID), NOT the Instagram-specific App ID. Using the wrong App ID
    // here causes Meta to reject the token exchange.
    client_id: META_APP_ID,
    client_secret: META_APP_SECRET,
    fb_exchange_token: shortLivedToken,
  };
  const { data } = await axios.get(url, { params });
  return {
    accessToken: data.access_token,
    expiresIn: data.expires_in, // in seconds
  };
};

/**
 * Fetches the Instagram Business Account ID linked to a Facebook Page.
 */
const getInstagramBusinessAccount = async (pageId, accessToken) => {
  const url = `https://graph.facebook.com/v19.0/${pageId}`;
  const params = { // ✅ FIX: Removed the 'business' field which was causing the crash.
    fields: 'instagram_business_account{id,username,profile_picture_url}',
    access_token: accessToken,
  };
  const { data } = await axios.get(url, { params });
  if (!data.instagram_business_account) {
    throw new Error('This Facebook Page is not connected to an Instagram Business Account.');
  }
  return {
    instagramBusinessAccountId: data.instagram_business_account.id,
    username: data.instagram_business_account.username,
    profilePictureUrl: data.instagram_business_account.profile_picture_url,
    businessId: null, // Set to null as we are no longer fetching it.
  };
};

/**
 * Verifies token, permissions, and runs lightweight API calls to trigger Meta's test cases.
 * ⚠️ FLOW 1 ONLY (Facebook Login for Business) — always uses META_APP_ID /
 * META_APP_SECRET, never the Instagram-specific credentials.
 */
const performVerificationAndTriggerAPITests = async (igBusinessAccountId, accessToken) => {
  const verificationResults = {};
  // ✅ FIX: Must be the main Facebook App ID, not the Instagram-specific one.
  const APP_ID = META_APP_ID;

  try {
    // 1. Verify Token & Permissions (/debug_token)
    const debugTokenUrl = `https://graph.facebook.com/debug_token`;
    console.log(`[Meta Verification] 1. Checking token permissions...`);
    const { data: tokenData } = await axios.get(debugTokenUrl, { params: { input_token: accessToken, access_token: `${APP_ID}|${META_APP_SECRET}` } });
    verificationResults.token = { isValid: tokenData.data.is_valid, scopes: tokenData.data.scopes, userId: tokenData.data.user_id };
    
    // 🚀 DEBUG: Explicitly log all granted permissions
    const grantedScopes = tokenData.data.scopes || [];
    console.log(`[Meta Verification]    - Granted Scopes: [${grantedScopes.join(', ')}]`);
    const hasPublishPermission = grantedScopes.includes('instagram_content_publish');
    console.log(`[Meta Verification]    - Has 'instagram_content_publish'?: ${hasPublishPermission ? '✅ Yes' : '❌ NO'}`);

    if (!tokenData.data.is_valid) throw new Error('Access Token is invalid.');

    // 2. Trigger "Content Publish" test (read operation)
    console.log(`[Meta Verification] 2. Triggering 'Content Publish' API test...`);
    const mediaUrl = `https://graph.facebook.com/v19.0/${igBusinessAccountId}/media`;
    await axios.get(mediaUrl, { params: { access_token: accessToken, limit: 1 } });
    verificationResults.contentPublish = 'OK';

    // 3. Trigger "Insights" test (read operation)
    console.log(`[Meta Verification] 3. Triggering 'Insights' API test...`);
    const insightsUrl = `https://graph.facebook.com/v19.0/${igBusinessAccountId}/insights`;
    // ✅ FIX: The 'profile_views' metric now requires 'metric_type=total_value' as per Meta API updates.
    // This was causing the verification step to fail.
    await axios.get(insightsUrl, { 
      params: { 
        access_token: accessToken, 
        metric: 'reach,profile_views', 
        period: 'day',
        metric_type: 'total_value' // Yeh line add ki gayi hai
      } 
    });
    verificationResults.insights = 'OK';

    // 4. Trigger "Comments" test (read operation)
    console.log(`[Meta Verification] 4. Triggering 'Comments' API test...`);
    const { data: mediaData } = await axios.get(mediaUrl, { params: { access_token: accessToken, limit: 1, fields: 'id' } });
    if (mediaData.data && mediaData.data.length > 0) {
      const mediaId = mediaData.data[0].id;
      const commentsUrl = `https://graph.facebook.com/v19.0/${mediaId}/comments`;
      await axios.get(commentsUrl, { params: { access_token: accessToken, limit: 1 } });
    }
    verificationResults.comments = 'OK';

    // 5. Trigger "Messaging" test (read operation)
    console.log(`[Meta Verification] 5. Triggering 'Messaging' API test...`);
    // 🚀 FIX: 'conversations' endpoint ke liye Advanced Access chahiye.
    // Development mode mein, yeh call non-tester users ke liye fail ho jaati hai, jisse (#3) error aata hai.
    // Ise try-catch mein daalne se, agar yeh test fail bhi ho, toh bhi connection process safal hoga.
    // App ke Live hone se pehle yeh expected behaviour hai.
    try {
      const conversationsUrl = `https://graph.facebook.com/v19.0/${igBusinessAccountId}/conversations`;
      await axios.get(conversationsUrl, { params: { access_token: accessToken, limit: 1, platform: 'instagram' } });
      verificationResults.messaging = 'OK';
    } catch (messagingError) {
      // Yahan hum error ko log karke aage badh jayenge
      console.warn('⚠️ [Meta Verification] Messaging test fail hua (Development Mode mein yeh normal hai):', messagingError.response?.data?.error?.message || messagingError.message);
      verificationResults.messaging = 'Failed';
    }

    return verificationResults;

  } catch (error) {
    console.error(`❌ [Meta Verification] A test failed. Details:`, error.response?.data?.error || error.message);
    console.error('❌ Verification Error:', error.response?.data || error.message);
    if (!verificationResults.token?.isValid) {
      throw new Error('Token verification failed. Cannot proceed.');
    }
    return { ...verificationResults, error: error.message };
  }
};

/**
 * @desc    Connect Instagram via Meta Login (New Independent Business Flow)
 * @route   POST /api/users/settings/instagram-connect
 */
// This is FLOW 1: Facebook Login for Business
 exports.instagramConnect = async (req, res) => {
  const { authCode, workspaceId } = req.body;
  const userId = req.user?._id || req.user?.id;
 
  if (!authCode || !workspaceId) {
    return res.status(400).json({ success: false, message: 'Authorization code and workspace ID are required.' });
  }
 
  try {
    const { accessToken: longLivedToken, expiresIn } = await getLongLivedAccessToken(authCode).catch(e => {
      console.error("getLongLivedAccessToken (Facebook-linked) failed:", e.message);
      return { accessToken: authCode, expiresIn: 3600 };
    });
    const tokenExpiresAt = new Date(Date.now() + (expiresIn || 3600) * 1000);
 
    // Step 2: Get user's pages and their linked Instagram Business Accounts
    const accountsUrl = `https://graph.facebook.com/v19.0/me/accounts`;
    let allPages = [];
    let nextUrl = accountsUrl;
    let nextParams = {
      access_token: longLivedToken,
      fields: 'id,name,link,username,picture,access_token,instagram_business_account{id,username,profile_picture_url}',
      limit: 100,
    };

    while (nextUrl) {
      const { data: pageResponse } = await axios.get(nextUrl, {
        params: nextParams,
        timeout: process.env.META_API_TIMEOUT || 15000
      });
      allPages = allPages.concat(pageResponse.data || []);
      nextUrl = pageResponse.paging?.next || null;
      nextParams = undefined; // paging.next already includes all needed query params
    }

    console.log(`[IG DEBUG] 5. Meta API response received across all pages. Found ${allPages.length} total Facebook Pages.`);

    if (allPages.length === 0) {
      return res.status(404).json({ success: false, message: 'No Facebook Pages found for this account. An Instagram Business Account must be linked to a Facebook Page to connect.' });
    }

    const availableAccounts = [];
    for (const page of allPages) {
      try {
        if (page.instagram_business_account) {
          availableAccounts.push({
            accountId: page.instagram_business_account.id, // This is the instagramBusinessAccountId
            pageId: page.id,
            pageName: page.name,
            pageUrl: page.link || (page.username ? `https://www.facebook.com/${page.username}` : `https://www.facebook.com/${page.id}`),
            pageToken: page.access_token, // Page-specific access token
            // ✅ FIX: Add username and profile picture to the pending connection data.
            // This information is now required by the frontend account picker modal.
            username: page.instagram_business_account.username || 'N/A',
            profilePictureUrl: page.instagram_business_account.profile_picture_url,
            businessId: page.instagram_business_account.business?.id || null, // ✅ FIX: Safely access business.id and fallback to null.
          });
        }
      } catch (e) {
        console.log(`Skipping page "${page.name}": ${e.message}`);
      }
    }
 
    if (availableAccounts.length === 0) {
      return res.status(404).json({ success: false, message: 'None of your Facebook Pages are connected to an Instagram Business Account.' });
    }
    console.log(`[IG DEBUG] 6. Filtered down to ${availableAccounts.length} valid, connectable Instagram Business Accounts.`);
 
    // Store the list of available accounts in pendingInstagramConnection
    await User.updateOne({ _id: userId }, {
      $set: {
        pendingInstagramConnection: {
          workspaceId: workspaceId || 'main',
          accessToken: longLivedToken, // This is the user's long-lived token
          tokenExpiresAt: tokenExpiresAt,
          expiresAt: new Date(Date.now() + (10 * 60 * 1000)), // Session expiry for selection (10 minutes)
          loginType: 'facebook_business', // 🚀 NEW: Set login type
          accounts: availableAccounts
        }
      }
    });
    console.log("[IG DEBUG] 7. Saved available accounts to DB. Now sending list to frontend for user to select.");
    console.log("================== [IG CONNECT - STEP 1: END] ==================\n");
 
    res.status(200).json({
      success: true,
      availableAccounts: availableAccounts.map(({ accountId, pageId, pageName, username, profilePictureUrl }) => ({ 
        accountId, pageId, pageName, username, profilePictureUrl 
      })),
      message: "Please select an account to continue." // 🚀 DEBUG: Added message for clarity
    });
 
  } catch (error) {
    console.error('❌ Instagram Connect Error:', error.response?.data || error.message);
    const errorMessage = error.response?.data?.error?.message || 'An unknown error occurred during Instagram connection.';
    res.status(500).json({ success: false, message: errorMessage });
  }
};
 
/**
 * FLOW 2 helpers — Instagram API with Instagram Login
 * ⚠️ Always uses META_INSTAGRAM_LOGIN_APP_ID / META_INSTAGRAM_APP_SECRET —
 * never the main Facebook App credentials.
 */
const getInstagramBasicShortLivedToken = async (authCode, redirectUri) => {
  // Strip the trailing "#_" fragment artifact that Instagram sometimes appends to the code
  const cleanCode = (authCode || '').replace(/#_$/, '');
  // 🚀 DEBUG: Add detailed logging to trace the exact values being sent to Meta.
  console.log('\n[IG TOKEN EXCHANGE DEBUG] 1. Preparing to exchange code for token.');
  console.log(`   - App ID Used: ${META_INSTAGRAM_LOGIN_APP_ID ? 'Present ✅' : 'MISSING ❌'}`);
  console.log(`   - App Secret Used: ${META_INSTAGRAM_APP_SECRET ? 'Present ✅' : 'MISSING ❌'}`);
  console.log(`   - Redirect URI Sent to Meta: ${redirectUri}`);
  console.log(`   - Auth Code Received: ${cleanCode ? 'Present ✅' : 'MISSING ❌'}`);

  const form = new URLSearchParams();
  form.append('client_id', META_INSTAGRAM_LOGIN_APP_ID);
  // ✅ FIX: Was using the shared META_APP_SECRET before (which is now Flow-1-only).
  // Must use the dedicated Instagram App Secret here.
  form.append('client_secret', META_INSTAGRAM_APP_SECRET);
  form.append('grant_type', 'authorization_code');
  form.append('redirect_uri', redirectUri);
  form.append('code', cleanCode);

  console.log('[IG TOKEN EXCHANGE DEBUG] 2. Sending POST request to api.instagram.com/oauth/access_token...');
  const { data } = await axios.post('https://api.instagram.com/oauth/access_token', form, {
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
  }).catch(err => {
    // 🚀 DEBUG: Log the exact error response from Meta.
    console.error('❌ [CRITICAL] Instagram short-lived token exchange FAILED.');
    console.error('   - Meta Error Response:', JSON.stringify(err.response?.data, null, 2));
    console.error('   - Full Error Message:', err.message);
    throw err;
  });

  // Response shape can be flat or { data: [ {...} ] } depending on API version
  const result = Array.isArray(data?.data) ? data.data[0] : data;

  return {
    accessToken: result.access_token,
    userId: result.user_id,
    permissions: result.permissions || [],
    expiresIn: result.expires_in || 3600,
  };
};

const getInstagramBasicLongLivedToken = async (shortLivedToken) => {
  const { data } = await axios.get('https://graph.instagram.com/access_token', {
    params: {
      grant_type: 'ig_exchange_token',
      // ✅ FIX: Was using the shared META_APP_SECRET before (which is now Flow-1-only).
      // Must use the dedicated Instagram App Secret here.
      client_secret: META_INSTAGRAM_APP_SECRET,
      access_token: shortLivedToken,
    }
  });
  return {
    accessToken: data.access_token,
    expiresIn: data.expires_in, // ~5184000 seconds (60 days)
  };
};

const getInstagramBasicProfile = async (igUserId, accessToken) => {
  const { data } = await axios.get('https://graph.instagram.com/v21.0/me', {
    params: {
      fields: 'user_id,username,account_type,name,profile_picture_url',
      access_token: accessToken,
    }
  });
  return {
    instagramUserId: data.user_id || igUserId,
    username: data.username,
    profilePictureUrl: data.profile_picture_url || null,
    accountType: data.account_type,
  };
};

const performInstagramBasicVerification = async (igUserId, accessToken) => {
  const results = { token: { isValid: false, scopes: [], userId: igUserId } };

  try {
    const { data: me } = await axios.get('https://graph.instagram.com/v21.0/me', {
      params: { fields: 'user_id,username', access_token: accessToken }
    });
    results.token.isValid = true;
    results.token.userId = me.user_id || igUserId;
  } catch (e) {
    console.error('❌ [IG Basic Verify] Token check failed:', e.response?.data || e.message);
    return results;
  }

  let firstMediaId = null;
  try {
    const { data: media } = await axios.get(`https://graph.instagram.com/v21.0/${igUserId}/media`, {
      params: { fields: 'id', limit: 1, access_token: accessToken }
    });
    firstMediaId = media?.data?.[0]?.id || null;
    results.contentPublish = 'OK';
  } catch (e) {
    console.warn('⚠️ [IG Basic Verify] Media check failed:', e.response?.data?.error?.message || e.message);
    results.contentPublish = 'Failed';
  }

  if (firstMediaId) {
    try {
      await axios.get(`https://graph.instagram.com/v21.0/${firstMediaId}/comments`, {
        params: { fields: 'id', limit: 1, access_token: accessToken }
      });
      results.comments = 'OK';
    } catch (e) {
      console.warn('⚠️ [IG Basic Verify] Comments check failed:', e.response?.data?.error?.message || e.message);
      results.comments = 'Failed';
    }
  } else {
    results.comments = 'Skipped - no media';
  }

  try {
    await axios.get(`https://graph.instagram.com/v21.0/${igUserId}/insights`, {
      params: { metric: 'reach', period: 'day', access_token: accessToken }
    });
    results.insights = 'OK';
  } catch (e) {
    console.warn('⚠️ [IG Basic Verify] Insights check failed:', e.response?.data?.error?.message || e.message);
    results.insights = 'Failed';
  }

  try {
    await axios.get(`https://graph.instagram.com/v21.0/${igUserId}/conversations`, {
      params: { platform: 'instagram', access_token: accessToken }
    });
    results.messaging = 'OK';
  } catch (e) {
    console.warn('⚠️ [IG Basic Verify] Messaging check failed:', e.response?.data?.error?.message || e.message);
    results.messaging = 'Failed';
  }

  results.token.scopes = [
    'instagram_business_basic',
    'instagram_business_content_publish',
    'instagram_business_manage_messages',
    'instagram_business_manage_insights',
    'instagram_business_manage_comments'
  ];

  return results;
};

// 🚀 NEW: This is FLOW 2: Instagram Login (Business Login for Instagram)
// @desc    Connect Instagram via Instagram Login
// @route   POST /api/users/settings/instagram-basic-connect
exports.instagramBasicConnect = async (req, res) => {
  const { authCode, workspaceId, redirectUri } = req.body;
  const userId = req.user?._id || req.user?.id;

  if (!userId || !authCode || !redirectUri) {
    return res.status(400).json({ success: false, message: 'Authorization code, workspace ID, and redirect URI are required.' });
  }

  // 🚀 DEBUG: Log the incoming request to trace the issue.
  console.log('[IG Basic Connect] 1. Received request with:');
  console.log(`   - authCode: ${authCode ? 'Present' : 'MISSING'}`);
  console.log(`   - workspaceId: ${workspaceId}`);
  console.log(`   - redirectUri: ${redirectUri}`);
  try {
    // Step 1: Exchange code for short-lived token
    const { accessToken: shortLivedToken, userId: igUserId, expiresIn: shortExpiresIn } = await getInstagramBasicShortLivedToken(authCode, redirectUri);

    // Step 2: Exchange short-lived for long-lived token
    const { accessToken: longLivedToken, expiresIn: longExpiresIn } = await getInstagramBasicLongLivedToken(shortLivedToken);
    const tokenExpiresAt = new Date(Date.now() + longExpiresIn * 1000);

    // Step 3: Get basic profile info & Perform API Verification
    // 🚀 FIX: The verification calls were missing from this flow, causing Meta App Review
    // to show "0 of 1 API call(s) required" for instagram_business_content_publish.
    // Calling this function now makes the necessary GET requests to satisfy Meta's tests.
    const profileInfo = await getInstagramBasicProfile(igUserId, longLivedToken);
    const verificationResults = await performInstagramBasicVerification(profileInfo.instagramUserId, longLivedToken);
    console.log('✅ [Meta Verification - Instagram Login] API tests triggered:', verificationResults);

    // Step 5: Prepare the configuration object to be saved
    const instagramConfig = {
      instagramUserId: profileInfo.instagramUserId,
      instagramBusinessAccountId: profileInfo.instagramUserId, // For this flow, this is the same as userId
      facebookPageId: null, // No Facebook Page involved in this flow
      businessId: null,
      accessToken: longLivedToken,
      tokenType: 'bearer',
      tokenExpiresAt: tokenExpiresAt,
      grantedPermissions: verificationResults.token.scopes || [],
      username: profileInfo.username,
      profilePictureUrl: profileInfo.profilePictureUrl,
      lastVerifiedAt: new Date(),
      // ✅ Kept as 'instagram_basic_display' string value for DB continuity with earlier
      // saved records — webhook controller's isInstagramNativeLogin() helper already
      // treats this the same as 'instagram_business_login'.
      // treats this the same as 'instagram_business_login'. // ✅ FIX: Added loginType to the saved config.
      loginType: 'instagram_basic_display',
    };

    // Step 6: Save the connection details to the correct workspace
    const filter = workspaceId !== 'main' ? { _id: userId, 'workspaces._id': workspaceId } : { _id: userId };
    const update = workspaceId !== 'main'
      ? { $set: { 'workspaces.$.instagramConfig': instagramConfig } }
      : { $set: { instagramConfig } };

    await User.updateOne(filter, update);

    // Step 7: Clear pending connection state (if any)
    await User.updateOne({ _id: userId }, { $unset: { pendingInstagramConnection: '' } });

    // ⚠️ Webhook subscription: Instagram Login flow ke liye subscribe_apps endpoint 
    let webhookWarning;
    try {
      await axios.post(
        `https://graph.instagram.com/v21.0/${profileInfo.instagramUserId}/subscribed_apps`,
        null,
        { params: { subscribed_fields: 'messages,comments', access_token: longLivedToken } }
      );
      console.log(`✅ [Instagram Login] Webhook subscription successful for @${profileInfo.username}`);
    } catch (subErr) {
      webhookWarning = subErr.response?.data?.error?.message || subErr.message;
      console.warn('⚠️ [Instagram Login] Webhook subscription warning:', webhookWarning);
    }

    res.status(200).json({
      success: true,
      message: `Instagram account @${instagramConfig.username} connected successfully!`,
      data: instagramConfig,
      webhookWarning
    });

  } catch (error) {
    console.error('❌ Instagram Business Login Connect Error:', error.response?.data || error.message);
    const errorMessage = error.response?.data?.error_message || error.response?.data?.error?.message || 'An unknown error occurred during Instagram connection.';
    res.status(500).json({ success: false, message: errorMessage });
  }
};


// @desc    Connect Selected Instagram via Meta Login
// @route   POST /api/users/settings/instagram-connect-selected
exports.instagramConnectSelected = async (req, res) => {
  const { selectedAccountId, selectedPageId, workspaceId: requestedWorkspaceId } = req.body;
  // 🚀 DEBUGGER: Added detailed logging for the final step of the connection.
  console.log("\n\n================== [IG CONNECT - STEP 2: START] ==================");
  console.log(`[IG DEBUG] 1. User selected an account. AccountID: ${selectedAccountId}, PageID: ${selectedPageId}`);

  const userId = req.user?._id || req.user?.id;
 
  if (!userId || !selectedAccountId || !selectedPageId) {
    return res.status(400).json({ success: false, message: 'Missing selection details or unauthorized session.' });
  }
 
  try {
    const user = await User.findById(userId);
    console.log("[IG DEBUG] 2. Fetched user from DB to get pending connection data.");
    const pending = user?.pendingInstagramConnection;
 
    if (!pending || pending.expiresAt < new Date()) {
      return res.status(400).json({ success: false, message: 'This account-selection session expired. Please connect Instagram again.' });
    }
 
    if (requestedWorkspaceId && requestedWorkspaceId !== (pending.workspaceId || 'main')) {
      return res.status(400).json({ success: false, message: 'Instagram selection workspace mismatch. Please connect Instagram again for this workspace.' });
    }
 
    const selected = pending.accounts.find(account => account.accountId === selectedAccountId && account.pageId === selectedPageId);
    if (!selected) {
      return res.status(400).json({ success: false, message: 'Selected Instagram account was not found in pending list.' });
    }
 
    const longLivedToken = pending.accessToken; // User's long-lived token
    const tokenExpiresAt = pending.tokenExpiresAt;
    const selectedPageToken = selected.pageToken; // Page-specific token
    console.log("[IG DEBUG] 3. Found matching account in pending data. Proceeding with verification.");
 
    // Step 1: Perform verification calls to trigger Meta API tests
    console.log("[IG DEBUG] 4. Performing API verification checks with Meta to confirm permissions...");
    const verificationResults = await performVerificationAndTriggerAPITests(selected.accountId, longLivedToken);
    console.log('✅ [IG DEBUG] 5. Meta Verification complete. Results:', verificationResults);
 
    // Step 2: Prepare the configuration object to be saved in the User model
    // ✅ FIX: Added all necessary fields (username, profilePictureUrl, pageToken) to ensure the frontend can display the connection status correctly and all features work.
    const instagramConfig = {
      instagramUserId: verificationResults.token.userId,
      instagramBusinessAccountId: selected.accountId, // This is correct, selected.accountId is the instagramBusinessAccountId
      facebookPageId: selected.pageId,
      businessId: selected.businessId,
      accessToken: selected.pageToken || longLivedToken, // 🔥 FIX: Prioritize Page Token for page-specific actions.
      tokenType: 'bearer',
      tokenExpiresAt: tokenExpiresAt,
      grantedPermissions: verificationResults.token.scopes || [],
      // ✅ FIX: The username and profile picture were not being saved correctly.
      // They exist in the 'selected' object from the pending connection.
      username: selected.username,
      pageName: selected.pageName,
      profilePictureUrl: selected.profilePictureUrl,
      lastVerifiedAt: new Date(),
      loginType: pending.loginType || 'facebook_business', // 🚀 NEW: Save login type
    };
    console.log("[IG DEBUG] 6. Prepared final 'instagramConfig' object to save in DB.");
 
    // Step 3: Save the connection details to the correct workspace in the User model
    // AND automatically sync connected Facebook Page URL so FB Page links along with IG in one step
    const workspaceId = pending.workspaceId || 'main';
    const resolvedPageUrl = selected.pageUrl || (selected.pageId ? `https://www.facebook.com/${selected.pageId}` : '');
    const filter = workspaceId !== 'main' ? { _id: userId, 'workspaces._id': workspaceId } : { _id: userId };

    let setFields;
    if (workspaceId !== 'main') {
      const targetWsObj = (user.workspaces || []).find(w => String(w._id) === String(workspaceId));
      const existingFb = targetWsObj?.facebookLink || targetWsObj?.facebook || '';
      const shouldAutoFillFb = resolvedPageUrl && (!existingFb || /facebook\.com\/dealclose$/i.test(existingFb));
      setFields = {
        'workspaces.$.instagramConfig': instagramConfig,
        ...(shouldAutoFillFb ? {
          'workspaces.$.facebookLink': resolvedPageUrl,
          'workspaces.$.facebook': resolvedPageUrl,
          'workspaces.$.digitalCardConfig.facebook': resolvedPageUrl
        } : {})
      };
    } else {
      const existingFb = user.digitalCardConfig?.facebook || user.brandKit?.facebook || '';
      const shouldAutoFillFb = resolvedPageUrl && (!existingFb || /facebook\.com\/dealclose$/i.test(existingFb));
      setFields = {
        instagramConfig,
        ...(shouldAutoFillFb ? {
          'digitalCardConfig.facebook': resolvedPageUrl,
          'brandKit.facebook': resolvedPageUrl
        } : {})
      };
    }

    await User.updateOne(filter, { $set: setFields });
    console.log(`[IG DEBUG] 7. Saved configuration to DB for Workspace: ${workspaceId}.`);
 
    // Step 4: Subscribe app to the selected Facebook Page for webhooks
    let webhookWarning;
    try {
      console.log(`[IG DEBUG] 8. Subscribing to webhooks for Page ID: ${selected.pageId}...`);
      await axios.post(`https://graph.facebook.com/v19.0/${selected.pageId}/subscribed_apps`, null, {
        // Subscribe messages, postbacks, standby (Meta handover threads), and feed
        params: { subscribed_fields: 'messages,messaging_postbacks,standby,feed', access_token: selectedPageToken },
        timeout: process.env.META_API_TIMEOUT || 10000
      });
      console.log('✅ Webhook subscription successful for page:', selected.pageName);
    } catch (subscriptionError) {
      webhookWarning = subscriptionError.response?.data?.error?.message || subscriptionError.message;
      console.warn('⚠️ Webhook subscription warning after Instagram connection:', webhookWarning);
    }
 
    // Step 5: Clear pending connection state
    await User.updateOne({ _id: userId }, { $unset: { pendingInstagramConnection: '' } });
    console.log("[IG DEBUG] 9. Cleared pending connection data. Connection successful!");
    console.log("================== [IG CONNECT - STEP 2: END] ==================\n");
 
    res.status(200).json({
      success: true,
      message: `Instagram account @${instagramConfig.username} connected and verified successfully!`,
      data: instagramConfig,
      verification: verificationResults,
      webhookWarning: webhookWarning
    });
 
  } catch (error) {
    console.error('❌ Instagram Connect Error:', error.response?.data || error.message);
    const errorMessage = error.response?.data?.error?.message || 'An unknown error occurred during Instagram connection.';
    res.status(500).json({ success: false, message: errorMessage });
  }
};

/**
 * @desc    Connect Meta Ads Account & Facebook Pages via Facebook Login
 * @route   POST /api/users/settings/meta-ads-connect
 */
exports.metaAdsConnect = async (req, res) => {
  const { authCode, pixelId } = req.body;
  const userId = req.user?._id || req.user?.id;

  if (!authCode) {
    return res.status(400).json({ success: false, message: 'Authorization token/code is required.' });
  }

  try {
    const { accessToken: longLivedToken, expiresIn } = await getLongLivedAccessToken(authCode).catch((e) => {
      console.warn('getLongLivedAccessToken (Meta Ads) fallback:', e.message);
      return { accessToken: authCode, expiresIn: 3600 };
    });
    const tokenExpiresAt = new Date(Date.now() + (expiresIn || 3600) * 1000);

    let grantedPermissions = [];
    try {
      const { data: debugResp } = await axios.get('https://graph.facebook.com/debug_token', {
        params: {
          input_token: longLivedToken,
          access_token: `${META_APP_ID}|${META_APP_SECRET}`,
        },
        timeout: 10000,
      });
      grantedPermissions = debugResp?.data?.scopes || [];
    } catch (e) {
      console.warn('⚠️ [Meta Ads Connect] debug_token check skipped:', e.message);
    }

    let adAccounts = [];
    try {
      const { data: adAccResp } = await axios.get('https://graph.facebook.com/v19.0/me/adaccounts', {
        params: {
          fields: 'id,account_id,name,currency,account_status,balance',
          limit: 50,
          access_token: longLivedToken,
        },
        timeout: 12000,
      });
      adAccounts = adAccResp?.data || [];
    } catch (e) {
      console.warn('⚠️ [Meta Ads Connect] Could not list adaccounts:', e.response?.data?.error?.message || e.message);
    }

    let pages = [];
    try {
      const { data: pagesResp } = await axios.get('https://graph.facebook.com/v19.0/me/accounts', {
        params: {
          fields: 'id,name,access_token,instagram_business_account{id,username}',
          limit: 50,
          access_token: longLivedToken,
        },
        timeout: 12000,
      });
      pages = pagesResp?.data || [];
    } catch (e) {
      console.warn('⚠️ [Meta Ads Connect] Could not list pages:', e.response?.data?.error?.message || e.message);
    }

    const existingUser = await User.findById(userId).lean();
    const firstAdAccount = adAccounts[0];
    const firstPage = pages[0];

    const updatedMetaAdsConfig = {
      ...(existingUser?.metaAdsConfig || {}),
      accessToken: longLivedToken,
      tokenExpiresAt,
      grantedPermissions,
      pixelId: pixelId || existingUser?.metaAdsConfig?.pixelId || '',
      adAccountId: firstAdAccount?.id || existingUser?.metaAdsConfig?.adAccountId || '',
      adAccountName: firstAdAccount?.name || existingUser?.metaAdsConfig?.adAccountName || '',
      currency: firstAdAccount?.currency || existingUser?.metaAdsConfig?.currency || 'INR',
      pageId: firstPage?.id || existingUser?.metaAdsConfig?.pageId || existingUser?.instagramConfig?.facebookPageId || '',
      pageName: firstPage?.name || existingUser?.metaAdsConfig?.pageName || '',
      lastSyncedAt: new Date(),
    };

    await User.updateOne({ _id: userId }, { $set: { metaAdsConfig: updatedMetaAdsConfig } });

    return res.status(200).json({
      success: true,
      message: adAccounts.length > 0
        ? `Meta Ads connected! Found ${adAccounts.length} Ad Account(s) and ${pages.length} Page(s).`
        : 'Meta token connected! Select or enter your Ad Account ID in Meta Ads Center.',
      metaAdsConfig: {
        adAccountId: updatedMetaAdsConfig.adAccountId,
        adAccountName: updatedMetaAdsConfig.adAccountName,
        currency: updatedMetaAdsConfig.currency,
        pageId: updatedMetaAdsConfig.pageId,
        pageName: updatedMetaAdsConfig.pageName,
        pixelId: updatedMetaAdsConfig.pixelId,
        grantedPermissions,
      },
      availableAdAccounts: adAccounts,
      availablePages: pages.map((p) => ({
        id: p.id,
        name: p.name,
        instagramAccountId: p.instagram_business_account?.id || '',
        instagramUsername: p.instagram_business_account?.username || '',
      })),
    });
  } catch (error) {
    console.error('❌ Meta Ads Connect Error:', error.response?.data || error.message);
    return res.status(500).json({
      success: false,
      message: error.response?.data?.error?.message || error.message || 'Failed to connect Meta Ads.',
    });
  }
};

/**
 * @desc    Save selected Ad Account, Facebook Page, and Pixel ID for Meta Ads
 * @route   POST /api/users/settings/meta-ads-select
 */
exports.metaAdsSelectAccount = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const { adAccountId, adAccountName, currency, pageId, pageName, pixelId } = req.body;

    const existingUser = await User.findById(userId).lean();
    if (!existingUser) {
      return res.status(404).json({ success: false, message: 'User not found.' });
    }

    const normalizedActId = adAccountId
      ? (String(adAccountId).startsWith('act_') ? String(adAccountId).trim() : `act_${String(adAccountId).trim()}`)
      : existingUser.metaAdsConfig?.adAccountId || '';

    const updateSet = {
      'metaAdsConfig.adAccountId': normalizedActId,
      'metaAdsConfig.adAccountName': adAccountName ?? existingUser.metaAdsConfig?.adAccountName ?? '',
      'metaAdsConfig.currency': currency || existingUser.metaAdsConfig?.currency || 'INR',
      'metaAdsConfig.pageId': pageId ?? existingUser.metaAdsConfig?.pageId ?? '',
      'metaAdsConfig.pageName': pageName ?? existingUser.metaAdsConfig?.pageName ?? '',
    };
    if (pixelId !== undefined) {
      updateSet['metaAdsConfig.pixelId'] = pixelId;
    }

    await User.updateOne({ _id: userId }, { $set: updateSet });

    return res.status(200).json({
      success: true,
      message: 'Meta Ads account selection saved!',
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};
// @desc    Register a New User (Standard Email/Password)
// @route   POST /api/users/register
exports.register = async (req, res) => {
  try {
    const { fullName, password, businessName, businessDescription, phone, categories, referredBy } = req.body;
    const email = normalizeEmail(req.body.email);
    
    if (!email || !password) {
      return res.status(400).json({ success: false, message: 'Email and password are required' });
    }

    const userExists = await User.findOne({ email });
    if (userExists) {
      return res.status(400).json({ success: false, message: 'Email is already registered. Please login.' });
    }

    const cleanPhone = (phone || '').replace(/[^0-9+]/g, '');
    const categoryList = Array.isArray(categories) ? categories : (categories ? [categories] : ['retail_fashion']);
    const cleanReferredBy = String(referredBy || '').trim().toUpperCase();

    const user = await User.create({
      fullName: fullName || 'New User',
      email,
      password,
      businessName: businessName || `${fullName || 'My'} Store`,
      businessDescription: businessDescription || categoryList.join(', '),
      ownerPhone: cleanPhone,
      productCategories: categoryList,
      ...(cleanReferredBy ? { referredBy: cleanReferredBy, freeAiTokens: 50500 } : {}),
      brandKit: {
        businessName: businessName || `${fullName || 'My'} Store`,
        phone: cleanPhone,
        email: email,
        category: categoryList[0] || 'retail_fashion'
      }
    });

    if (user && cleanReferredBy && typeof User.find === 'function') {
      const refSuffix = cleanReferredBy.startsWith('DC-') ? cleanReferredBy.slice(3).toLowerCase() : '';
      const referrerQuery = refSuffix
        ? { $or: [{ referralCode: cleanReferredBy }] }
        : { referralCode: cleanReferredBy };
      const allOwners = await User.find(referrerQuery).select('_id').limit(1).lean().catch(() => []);
      let referrerId = allOwners?.[0]?._id;
      if (!referrerId && refSuffix.length === 6) {
        const recentOwners = await User.find({ role: { $ne: 'staff' } }).select('_id').limit(200).lean().catch(() => []);
        const match = (recentOwners || []).find((o) => String(o._id).slice(-6).toLowerCase() === refSuffix);
        referrerId = match?._id;
      }
      if (referrerId && String(referrerId) !== String(user._id) && typeof User.updateOne === 'function') {
        await User.updateOne(
          { _id: referrerId },
          { $inc: { freeAiTokens: 500 }, $set: { discountAvailable: true } }
        ).catch(() => {});
      }
    }

    // 🔥 MAGIC ONBOARDING: Auto-create a default flow based on their business description & categories
    if (user) {
        await autoCreateDefaultFlow(user._id, categoryList.join(' '), user.businessName);
    }

    const token = jwt.sign({ id: user._id }, JWT_SECRET, { expiresIn: '30d' });
    res.status(201).json({ success: true, token, user });
  } catch (error) {
    console.error('Register Error:', error);
    res.status(500).json({ success: false, message: error.message || 'Server error during registration' });
  }
};

// @desc    Get Onboarding Feature Flags (e.g., whether WhatsApp OTP gate is enabled)
// @route   GET /api/users/onboarding-config
exports.getOnboardingConfig = (req, res) => {
  res.status(200).json({
    success: true,
    requireWhatsappOtp: process.env.REQUIRE_WHATSAPP_OTP === 'true',
    otpDispatchReady: Boolean(
      (process.env.SYSTEM_META_TOKEN || process.env.META_SYSTEM_USER_TOKEN || process.env.META_MASTER_TOKEN) &&
      process.env.SYSTEM_PHONE_ID
    ),
    welcomePack: {
      freeReels: 3,
      freeAiReplies: 100,
      freeTrialCreditInr: Number(process.env.WELCOME_FREE_WALLET_INR || 10)
    }
  });
};

// @desc    Quick Business Onboarding (Creates an isolated customer account without OTP while OTP is off)
// @route   POST /api/users/quick-onboard
exports.quickOnboard = async (req, res) => {
  try {
    const {
      fullName,
      businessName,
      phone,
      city,
      area,
      pincode,
      address,
      openingHours,
      mapsUrl,
      googleReviewLink,
      googlePlaceId,
      googleRating,
      userRatingCount,
      businessCategory,
      categories,
      detailedOfferings,
      businessDescription,
      logoUrl,
      website,
      websiteUrl,
      topProducts,
      email: rawEmail
    } = req.body;

    if (!businessName || !String(businessName).trim()) {
      return res.status(400).json({ success: false, message: 'Business / Store name is required.' });
    }

    const cleanDigits = String(phone || '').replace(/\D/g, '');
    const cleanPhone = cleanDigits.length >= 10 ? cleanDigits.slice(-10) : cleanDigits;
    if (!cleanPhone || cleanPhone.length < 10) {
      return res.status(400).json({ success: false, message: 'Valid 10-digit mobile number is required.' });
    }

    let isPhoneVerifiedByOtp = false;
    if (req.body.otpToken) {
      try {
        const decodedOtp = jwt.verify(req.body.otpToken, JWT_SECRET);
        if (decodedOtp?.purpose === 'whatsapp_otp' && decodedOtp?.phone === cleanPhone) {
          isPhoneVerifiedByOtp = true;
        }
      } catch (otpJwtErr) {
        console.warn('OTP token verification failed:', otpJwtErr.message);
      }
    }

    if (process.env.REQUIRE_WHATSAPP_OTP === 'true' && !isPhoneVerifiedByOtp && !req.body.otpVerified) {
      return res.status(403).json({
        success: false,
        requireWhatsappOtp: true,
        message: 'Please verify your WhatsApp OTP first.'
      });
    }

    const cleanShop = String(businessName).trim();
    const cleanOwner = String(fullName || '').trim() || `${cleanShop} Owner`;
    const normalizedEmail = normalizeEmail(rawEmail) || `shop_${cleanPhone}_${Date.now()}@mobile.dealcloseai.in`;

    // Prevent abuse of free welcome trial wallet across duplicate phone signups
    const existingPhoneUser = await User.findOne({
      $or: [{ ownerPhone: cleanPhone }, { phoneNumber: cleanPhone }, { phone: cleanPhone }]
    }).lean();

    const welcomeCreditInr = existingPhoneUser ? 0 : Number(process.env.WELCOME_FREE_WALLET_INR || 10);
    const categoryArray = Array.isArray(categories)
      ? categories.map((c) => String(c || '').trim()).filter(Boolean)
      : [];
    const categoryText = String(businessCategory || categoryArray.join(' • ') || 'Retail & Local Store').trim();
    const cleanCity = String(city || '').trim();
    const cleanArea = String(area || '').trim();
    const rawWeb = String(website || websiteUrl || '').trim();
    const cleanWebsite = rawWeb ? (/^https?:\/\//i.test(rawWeb) ? rawWeb : `https://${rawWeb}`) : '';
    const cleanLogo = String(logoUrl || '').trim();
    const cleanAddress = String(address || [cleanArea, cleanCity].filter(Boolean).join(', ')).trim();
    const cleanExtraDetails = String(detailedOfferings || businessDescription || '').trim();
    const normalizedProducts = (Array.isArray(topProducts) ? topProducts : [])
      .map((item) => {
        if (typeof item === 'string') {
          const n = item.trim();
          return n ? { name: n, price: '', description: `${categoryText} best seller`, image: '' } : null;
        }
        const n = String(item?.name || '').trim();
        if (!n) return null;
        return {
          name: n,
          price: item?.price ? String(item.price).trim() : '',
          description: String(item?.description || '').trim(),
          image: String(item?.image || '').trim()
        };
      })
      .filter(Boolean)
      .slice(0, 20);
    const descWithDetails = [
      cleanExtraDetails,
      categoryText,
      cleanArea && cleanCity ? `${cleanArea}, ${cleanCity}` : (cleanCity || cleanArea),
      normalizedProducts.length ? `Top Products: ${normalizedProducts.map(p => p.name).join(', ')}` : ''
    ].filter(Boolean).join(' • ');

    const user = await User.create({
      fullName: cleanOwner,
      email: normalizedEmail,
      password: `dc_quick_${cleanPhone}_${Date.now()}`,
      businessName: cleanShop,
      businessDescription: descWithDetails,
      category: categoryText,
      logo: cleanLogo,
      ownerPhone: cleanPhone,
      phone: cleanPhone,
      city: cleanCity,
      area: cleanArea,
      pincode: String(pincode || '').trim(),
      ...(cleanWebsite ? { externalApiUrl: cleanWebsite } : {}),
      productCategories: [...new Set([...categoryArray, categoryText, ...normalizedProducts.map((p) => p.name)])].filter(Boolean).slice(0, 25),
      walletBalance: welcomeCreditInr,
      aiCredits: existingPhoneUser ? 25 : 100,
      freeAiTokens: existingPhoneUser ? 10000 : 50000,
      isOwnerPhoneVerified: isPhoneVerifiedByOtp,
      brandKit: {
        businessName: cleanShop,
        logoUrl: cleanLogo,
        phone: cleanPhone,
        whatsapp: cleanPhone,
        email: rawEmail ? normalizedEmail : '',
        address: cleanAddress,
        website: cleanWebsite,
        category: categoryText
      },
      businessProfile: {
        catalog: normalizedProducts.map((p) => ({
          itemName: p.name,
          price: Number(String(p.price || '').replace(/[^\d.]/g, '')) || 0,
          description: p.description,
          imageUrl: p.image
        }))
      },
      digitalCardConfig: {
        businessName: cleanShop,
        ownerName: cleanOwner,
        tagline: categoryText,
        avatarUrl: cleanLogo,
        address: cleanAddress,
        openingHours: String(openingHours || '10:00 AM - 9:00 PM (Mon - Sun)').trim(),
        website: cleanWebsite,
        mapsUrl: String(mapsUrl || '').trim(),
        googleReview: String(googleReviewLink || '').trim(),
        googleBusiness: String(googleReviewLink || '').trim(),
        googlePlaceId: String(googlePlaceId || '').trim(),
        googleRating: Number(googleRating || 0),
        userRatingCount: Number(userRatingCount || 0),
        googleReviewCount: Number(userRatingCount || 0),
        whatsapp: cleanPhone,
        themeColor: 'emerald',
        products: normalizedProducts,
        customLinks: [],
        totalViews: 0,
        totalClicks: 0
      }
    });

    await autoCreateDefaultFlow(user._id, categoryText, cleanShop, cleanCity, cleanArea, normalizedProducts);

    const token = jwt.sign({ id: user._id }, JWT_SECRET, { expiresIn: '30d' });
    res.status(201).json({
      success: true,
      token,
      user,
      welcomeCreditInr,
      requireWhatsappOtp: false
    });
  } catch (error) {
    console.error('Quick Onboard Error:', error);
    res.status(500).json({ success: false, message: error.message || 'Failed to create business account.' });
  }
};

// @desc    Login User
// @route   POST /api/users/login
exports.login = async (req, res) => {
  console.log('\n\n🚀 [DEBUG] /api/users/login endpoint hit!');
  try {
    const { password } = req.body;
    const email = normalizeEmail(req.body.email);
    console.log(`[DEBUG] 1. Attempting login for email: ${email}`);
    if (!email || !password) return res.status(400).json({ success: false, message: 'Please provide email and password' });

    const user = await User.findOne({ email });
    console.log(`[DEBUG] 2. User found in DB? ${user ? '✅ Yes' : '❌ No'}`);

    let activeUser = user;
    if (!activeUser) {
      // 🚀 UNIVERSAL SMART AUTH: Auto-create account if user logs in with new email
      // Pass plain password so userSchema.pre('save') hashes it exactly once (no double-hash).
      console.log(`[Smart Auth] New user detected on login, auto-registering: ${email}`);
      activeUser = await User.create({
        email,
        fullName: email.split('@')[0],
        password,
        role: 'owner'
      });
      await autoCreateDefaultFlow(activeUser._id, "", activeUser.fullName)
        .catch(err => console.log("Default Flow Auto-Create:", err.message));
    } else {
      // Agar purana user hai jisme role add nahi tha, usko Auto-update kar do
      if (!activeUser.role) {
        await User.updateOne({ _id: activeUser._id }, { $set: { role: 'owner' } });
        activeUser.role = 'owner';
      }

      // Handles current bcrypt hashes, legacy bcrypt variants, and old plain-text records.
      const isMatch = await compareLoginPassword(password, activeUser.password);
      console.log(`[DEBUG] 3. Password match result: ${isMatch ? '✅ Success' : '❌ Failed'}`);

      if (!isMatch) {
        const isGoogleAccount = !!activeUser.supabaseId;
        const hasHashedSupabaseDummy = isGoogleAccount && activeUser.supabaseId
          ? await compareLoginPassword(activeUser.supabaseId, activeUser.password)
          : false;
        const hasDummyPassword =
          !isBcryptHash(activeUser.password) ||
          Boolean(activeUser.password && activeUser.password.includes('google-oauth-dummy')) ||
          activeUser.password === activeUser.supabaseId ||
          hasHashedSupabaseDummy;

        if (isGoogleAccount && hasDummyPassword) {
          // ✨ SMART AUTO-LINK: User previously joined with Google and is now setting a password for the first time
          console.log(`[Smart Auth] ✨ Auto-linking password for Google-origin user: ${email}`);
          const hashedPassword = await bcrypt.hash(password, 10);
          await User.updateOne({ _id: activeUser._id }, { $set: { password: hashedPassword } });
          activeUser.password = hashedPassword;
        } else {
          return res.status(401).json({
            success: false,
            message: 'Invalid Password. Please check your credentials or click "Forgot / Set Password".',
          });
        }
      }
    }

    console.log(`[DEBUG] 4. Login successful. Generating JWT token...`);
    const token = jwt.sign({ id: activeUser._id }, JWT_SECRET, { expiresIn: '30d' });

    // 🔥 RETROACTIVE MAGIC ONBOARDING: Create flow for old users if missing
    autoCreateDefaultFlow(activeUser._id, activeUser.businessDescription, activeUser.businessName)
        .catch(err => console.log("Retroactive Flow Check:", err.message));

    res.status(200).json({ success: true, token, user: activeUser });
  } catch (error) {
    console.error('❌ [DEBUG] CRITICAL CRASH in login:', error);
    res.status(500).json({ success: false, message: 'Server error during login' });
  }
};

// @desc    Change User Password
// @route   POST /api/users/change-password
exports.changePassword = async (req, res) => {
  try {
    const { oldPassword, newPassword } = req.body;
    const userId = req.user?._id || req.user?.id;

    if (!userId) return res.status(401).json({ success: false, message: 'Unauthorized Session' });

    const user = await User.findById(userId);
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });

    const hashedPassword = await bcrypt.hash(newPassword, 10);
    await User.findByIdAndUpdate(userId, { password: hashedPassword });

    res.status(200).json({ success: true, message: 'Password changed successfully!' });
  } catch (error) {
    console.error('Change Password Error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Direct Reset Password / Set Password for existing email
// @route   POST /api/users/reset-password
exports.resetPassword = async (req, res) => {
  try {
    const { password } = req.body;
    const email = normalizeEmail(req.body.email);

    if (!email || !password) {
      return res.status(400).json({ success: false, message: 'Email and new password are required' });
    }

    const user = await User.findOne({ email });
    if (!user) {
      return res.status(404).json({ success: false, message: 'No account found with this email. Please register.' });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    await User.updateOne({ _id: user._id }, { $set: { password: hashedPassword } });

    const updatedUser = await User.findById(user._id);
    const token = jwt.sign({ id: updatedUser._id }, JWT_SECRET, { expiresIn: '30d' });

    console.log(`✅ [Password Reset] Password updated successfully for: ${email}`);
    res.status(200).json({
      success: true,
      message: 'Password reset successful! Logging you in...',
      token,
      user: updatedUser
    });
  } catch (error) {
    console.error('Reset Password Error:', error);
    res.status(500).json({ success: false, message: 'Failed to reset password. Please try again.' });
  }
};

// @desc    Update User Profile (AI Prompt / Business Description)
// @route   PUT /api/users/profile
exports.updateProfile = async (req, res) => {
  try {
    console.log(`\n➡️ [DEBUG Profile Update] Request received!`);
    console.log(`➡️ [DEBUG] Auth Header:`, req.headers.authorization ? 'Present' : 'Missing');
    console.log(`➡️ [DEBUG] req.user object:`, req.user);

    const { 
      businessName,
      aiName,
      businessDescription, 
      aiRules, 
      fallbackAction,
      whatsappConfig,
      digitalCardConfig,
      discountConfig,
      metaAdsConfig,
      ownerPhone,
      aiAgentEnabled,
      acceptCollabs,
      workspaces,
      twilioConfig,
      externalApiUrl,
      externalApiToken,
      externalApiSearchUrl,
      externalApiPostUrl,
      externalApiBlogUrl,
      externalApiVisitUrl,
      customWebhooks,
      instagramConfig,
      // 🚀 NEW: Explicitly destructure designJson to handle it separately
      designJson, 
    } = req.body;

    // Assuming you have an auth middleware that sets req.user
    const userId = req.user?._id || req.user?.id;

    if (!userId) {
       console.log('❌ [DEBUG Profile Update] Failed: Unauthorized Session. User not found in request.');
       return res.status(401).json({ success: false, message: 'Unauthorized Session' });
    }

    // Fetch existing nested objects to merge safely (Single Source of Truth — prevents partial wipes)
    const existingDoc = await User.findById(userId).select('digitalCardConfig brandKit businessProfile').lean();
    const updateData = {};
    if (businessName !== undefined) updateData.businessName = businessName.trim() === '' ? 'Main Business' : businessName;
    if (aiName !== undefined) updateData.aiName = aiName.trim() === '' ? 'DealClose AI' : aiName.trim();
    if (businessDescription !== undefined) updateData.businessDescription = businessDescription;
    if (aiRules !== undefined) updateData.aiRules = aiRules;
    if (fallbackAction !== undefined) updateData.fallbackAction = fallbackAction;
    if (whatsappConfig !== undefined) updateData.whatsappConfig = whatsappConfig;
    if (digitalCardConfig !== undefined) {
      const mergedCard = {
        ...(existingDoc?.digitalCardConfig || {}),
        ...digitalCardConfig,
        googleReview: digitalCardConfig.googleReview || digitalCardConfig.googleBusiness || existingDoc?.digitalCardConfig?.googleReview || ''
      };
      updateData.digitalCardConfig = mergedCard;
    }
    if (discountConfig !== undefined) updateData.discountConfig = discountConfig;
    if (metaAdsConfig !== undefined) updateData.metaAdsConfig = metaAdsConfig;
    if (ownerPhone !== undefined) updateData.ownerPhone = ownerPhone;
    if (req.body.phone !== undefined) updateData.phone = req.body.phone;
    if (req.body.managerPhone !== undefined) updateData.managerPhone = req.body.managerPhone;
    if (req.body.officePhone !== undefined) updateData.officePhone = req.body.officePhone;
    if (req.body.ivrForwardingPhone !== undefined) updateData.ivrForwardingPhone = req.body.ivrForwardingPhone;
    if (aiAgentEnabled !== undefined) updateData.aiAgentEnabled = aiAgentEnabled;
    if (acceptCollabs !== undefined) updateData.acceptCollabs = acceptCollabs;
    if (twilioConfig !== undefined) updateData.twilioConfig = twilioConfig;
    if (externalApiUrl !== undefined) updateData.externalApiUrl = externalApiUrl;
    if (externalApiToken !== undefined) updateData.externalApiToken = externalApiToken;
    if (externalApiSearchUrl !== undefined) updateData.externalApiSearchUrl = externalApiSearchUrl;
    if (externalApiPostUrl !== undefined) updateData.externalApiPostUrl = externalApiPostUrl;
    if (externalApiBlogUrl !== undefined) updateData.externalApiBlogUrl = externalApiBlogUrl;
    if (externalApiVisitUrl !== undefined) updateData.externalApiVisitUrl = externalApiVisitUrl;
    if (customWebhooks !== undefined) updateData.customWebhooks = customWebhooks;
    if (req.body.brandKit !== undefined) {
      updateData.brandKit = { ...(existingDoc?.brandKit || {}), ...req.body.brandKit };
    }
    if (req.body.logoUrl !== undefined) {
      updateData.logo = req.body.logoUrl;
      if (updateData.brandKit) {
        updateData.brandKit.logoUrl = req.body.logoUrl;
      } else {
        updateData['brandKit.logoUrl'] = req.body.logoUrl;
      }
      if (updateData.digitalCardConfig) {
        updateData.digitalCardConfig.avatarUrl = req.body.logoUrl;
      } else {
        updateData['digitalCardConfig.avatarUrl'] = req.body.logoUrl;
      }
    }
    if (req.body.pincode !== undefined) updateData.pincode = req.body.pincode;
    if (req.body.city !== undefined) updateData.city = req.body.city;
    if (req.body.area !== undefined) updateData.area = req.body.area;
    if (req.body.category !== undefined) {
      updateData.category = req.body.category;
      if (updateData.brandKit) updateData.brandKit.category = req.body.category;
      else updateData['brandKit.category'] = req.body.category;
      if (updateData.digitalCardConfig) updateData.digitalCardConfig.tagline = req.body.category;
      else updateData['digitalCardConfig.tagline'] = req.body.category;
    }
    if (req.body.address !== undefined) {
      if (updateData.brandKit) updateData.brandKit.address = req.body.address;
      else updateData['brandKit.address'] = req.body.address;
      if (updateData.digitalCardConfig) updateData.digitalCardConfig.address = req.body.address;
      else updateData['digitalCardConfig.address'] = req.body.address;
    }
    if (req.body.openingHours !== undefined) {
      if (updateData.digitalCardConfig) updateData.digitalCardConfig.openingHours = req.body.openingHours;
      else updateData['digitalCardConfig.openingHours'] = req.body.openingHours;
    }
    if (req.body.mapsUrl !== undefined) {
      if (updateData.digitalCardConfig) updateData.digitalCardConfig.mapsUrl = req.body.mapsUrl;
      else updateData['digitalCardConfig.mapsUrl'] = req.body.mapsUrl;
    }
    if (req.body.googleReviewLink !== undefined) {
      if (updateData.digitalCardConfig) {
        updateData.digitalCardConfig.googleReview = req.body.googleReviewLink;
        updateData.digitalCardConfig.googleBusiness = req.body.googleReviewLink;
      } else {
        updateData['digitalCardConfig.googleReview'] = req.body.googleReviewLink;
        updateData['digitalCardConfig.googleBusiness'] = req.body.googleReviewLink;
      }
    }
    if (req.body.googlePlaceId !== undefined) {
      if (updateData.digitalCardConfig) updateData.digitalCardConfig.googlePlaceId = req.body.googlePlaceId;
      else updateData['digitalCardConfig.googlePlaceId'] = req.body.googlePlaceId;
    }
    if (req.body.googleRating !== undefined) {
      if (updateData.digitalCardConfig) updateData.digitalCardConfig.googleRating = Number(req.body.googleRating || 0);
      else updateData['digitalCardConfig.googleRating'] = Number(req.body.googleRating || 0);
    }
    if (req.body.userRatingCount !== undefined) {
      const cnt = Number(req.body.userRatingCount || 0);
      if (updateData.digitalCardConfig) {
        updateData.digitalCardConfig.userRatingCount = cnt;
        updateData.digitalCardConfig.googleReviewCount = cnt;
      } else {
        updateData['digitalCardConfig.userRatingCount'] = cnt;
        updateData['digitalCardConfig.googleReviewCount'] = cnt;
      }
    }
    if (Array.isArray(req.body.productCategories)) {
      updateData.productCategories = req.body.productCategories.map((c) => String(c || '').trim()).filter(Boolean).slice(0, 25);
    }
    if (Array.isArray(req.body.topProducts)) {
      const normalizedTop = req.body.topProducts
        .map((p) => {
          const n = typeof p === 'string' ? p.trim() : String(p?.name || '').trim();
          if (!n) return null;
          return {
            name: n,
            price: typeof p === 'object' && p?.price ? String(p.price).trim() : '',
            description: typeof p === 'object' ? String(p?.description || '').trim() : '',
            image: typeof p === 'object' ? String(p?.image || '').trim() : ''
          };
        })
        .filter(Boolean)
        .slice(0, 20);
      if (updateData.digitalCardConfig) updateData.digitalCardConfig.products = normalizedTop;
      else updateData['digitalCardConfig.products'] = normalizedTop;
      updateData['businessProfile.catalog'] = normalizedTop.map((p) => ({
        itemName: p.name,
        price: Number(String(p.price || '').replace(/[^\d.]/g, '')) || 0,
        description: p.description,
        imageUrl: p.image
      }));
    }
    if (req.body.addCardProduct && req.body.addCardProduct.name) {
      const currentProds = Array.isArray(existingDoc?.digitalCardConfig?.products)
        ? existingDoc.digitalCardConfig.products
        : [];
      const newProd = {
        name: String(req.body.addCardProduct.name).trim(),
        price: req.body.addCardProduct.price ? `₹${String(req.body.addCardProduct.price).replace(/[^\d.,]/g, '') || req.body.addCardProduct.price}` : '',
        description: String(req.body.addCardProduct.description || '').trim(),
        image: String(req.body.addCardProduct.image || '').trim()
      };
      const filtered = currentProds.filter(p => p.name?.toLowerCase() !== newProd.name.toLowerCase());
      const mergedProds = [newProd, ...filtered].slice(0, 20);
      if (updateData.digitalCardConfig) updateData.digitalCardConfig.products = mergedProds;
      else updateData['digitalCardConfig.products'] = mergedProds;
    }

    // 🐛 FIX for "MulterError: Field value too long"
    if (designJson !== undefined) {
      console.warn('⚠️ [Profile Update] Received large designJson, but it is not being saved to prevent errors. This field should be handled by the post/draft creation endpoint.');
    }

    if (workspaces !== undefined) {
      const seenNames = new Set();
      const dedupedWorkspaces = [];
      for (const ws of (workspaces || [])) {
        const cleanName = (ws.name || '').trim();
        if (!cleanName) continue;
        const lowerName = cleanName.toLowerCase();
        if (!seenNames.has(lowerName)) {
          seenNames.add(lowerName);
          if (ws.instagramConfig && ws.instagramConfig.accessToken === '') {
            const { instagramConfig, ...cleanWs } = ws;
            dedupedWorkspaces.push({ ...cleanWs, name: cleanName });
          } else {
            dedupedWorkspaces.push({ ...ws, name: cleanName });
          }
        }
      }
      updateData.workspaces = dedupedWorkspaces;
    }

    if (instagramConfig !== undefined) {
      if (instagramConfig && instagramConfig.accessToken === '') {
        // Remove root instagramConfig when the user clears the access token
        updateData.instagramConfig = undefined;
      } else {
        updateData.instagramConfig = instagramConfig;
      }
    }

    // Build update operations to support both $set and $unset
    const updateOps = {};
    if (Object.keys(updateData).length) {
      updateOps.$set = updateData;
    }
    if (instagramConfig !== undefined && instagramConfig && instagramConfig.accessToken === '') {
      updateOps.$set = updateOps.$set || {};
      delete updateOps.$set.instagramConfig;
      updateOps.$unset = { instagramConfig: '' };
    }

    console.log(`➡️ [DEBUG Profile Update] Data being set in DB:`, updateOps);

    const updatedUser = await User.findByIdAndUpdate(
      userId,
      updateOps,
      { returnDocument: 'after', strict: false }
    );

    // Re-fetch using .lean() to ensure we get the raw object for debugging, but still send the fully updated Mongoose doc to frontend
    const verifyDb = await User.findById(userId).lean(); 
    console.log(`\n🔍 [DB VERIFY AFTER SETTINGS SAVE]
    - AI Rules in DB: ${verifyDb.aiRules ? '✅ SAVED' : '❌ MISSING'}
    - Business Desc in DB: ${verifyDb.businessDescription ? '✅ SAVED' : '❌ MISSING'}`);

    if (!updatedUser) return res.status(404).json({ success: false, message: 'User not found or not updated' });

    res.status(200).json({ success: true, user: updatedUser, message: 'Settings updated successfully!' });
  } catch (error) {
    console.error('Update Profile Error:', error);
    res.status(500).json({ success: false, message: 'Server error updating profile' });
  }
};

// @desc    Get Current User Profile
// @route   GET /api/users/profile
exports.getProfile = async (req, res) => {
  console.log('\n\n🚀 [DEBUG] /api/users/profile endpoint hit!');
  try {
    const userId = req.user?._id || req.user?.id;
    console.log(`[DEBUG] 1. Extracted User ID: ${userId}`);
    
    const user = await User.findById(userId).lean();
    console.log(`[DEBUG] 2. Fetched user from DB. User found: ${user ? '✅ Yes' : '❌ No'}`);

    if (!user) {
      console.error('[DEBUG] ❌ CRITICAL: User not found in database for this ID.');
      return res.status(404).json({ success: false, message: 'User profile not found.' });
    }

    console.log(`[DEBUG] 3. Checking for 'workspaces' array...`);
    if (!user.workspaces) user.workspaces = [];
    console.log(`[DEBUG] 4. 'workspaces' array is now present.`);

    console.log(`[DEBUG] 5. Checking for 'role'...`);
    if (!user.role) user.role = 'owner';
    console.log(`[DEBUG] 6. 'role' is now set.`);

    // Manually remove sensitive fields before sending to frontend
    console.log(`[DEBUG] 7. Deleting sensitive fields (password, pendingInstagramConnection)...`);
    delete user.password;
    delete user.pendingInstagramConnection;
    console.log(`[DEBUG] 8. Sensitive fields deleted.`);

    console.log(`[DEBUG] 9. Sending final user object to frontend.`);
    res.status(200).json({ success: true, user });
  } catch (error) {
    // 🐛 FIX: Added detailed console.error to see the full stack trace in Render logs
    console.error('❌ [DEBUG] CRITICAL CRASH in getProfile:', error);
    res.status(500).json({ success: false, message: `Server error fetching profile: ${error.message}`, stack: error.stack });
  }
};

// @desc    Logout user and invalidate Supabase session
// @route   POST /api/users/logout
exports.logout = async (req, res) => {
  try {
    const { supabaseToken } = req.body;
    if (!supabaseToken) {
      return res.status(400).json({ success: false, message: 'Supabase token is required for a clean logout.' });
    }

    // 🐛 FIX: Invalidate the user's session on the Supabase server.
    // This is the critical step that was missing, causing users to be
    // automatically logged back in on page refresh.
    const supabaseUrl = `https://${process.env.SUPABASE_PROJECT_ID}.supabase.co/auth/v1/logout`;
    await axios.post(supabaseUrl, {}, { headers: { 'Authorization': `Bearer ${supabaseToken}`, 'apikey': process.env.SUPABASE_ANON_KEY } });

    res.status(200).json({ success: true, message: 'Logged out successfully from all sessions.' });
  } catch (error) {
    console.error('Logout Error:', error.response?.data || error.message);
    res.status(500).json({ success: false, message: 'Failed to logout from Supabase session.' });
  }
};

// @desc    Get all staff members for current owner
// @route   GET /api/users/staff
exports.getStaff = async (req, res) => {
  try {
    const ownerId = req.user?._id || req.user?.id;
    const owner = await User.findById(ownerId);
    if (!owner) return res.status(404).json({ success: false, message: 'Owner not found' });

    res.status(200).json({ success: true, staff: owner.staff || [] });
  } catch (error) {
    console.error('Get Staff Error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Add or Update Staff Member with Email & Login Access
// @route   POST /api/users/staff
exports.addStaff = async (req, res) => {
  try {
    const ownerId = req.user?._id || req.user?.id;
    const { name, email, phone, role, password, workspaceId } = req.body;

    if (!name || !phone) {
      return res.status(400).json({ success: false, message: 'Name and WhatsApp Phone are required' });
    }

    const owner = await User.findById(ownerId);
    if (!owner) return res.status(404).json({ success: false, message: 'Owner not found' });

    const normalizedEmail = email ? normalizeEmail(email) : '';
    const staffPassword = password || 'staff1234';

    // 1. If email is provided, create/update the standalone Staff User Account so staff can log in
    if (normalizedEmail) {
      let staffUser = await User.findOne({ email: normalizedEmail });
      if (staffUser && String(staffUser.parentOwnerId) !== String(ownerId) && String(staffUser._id) !== String(ownerId)) {
        return res.status(400).json({ success: false, message: 'This email is already registered under another account.' });
      }

      if (staffUser) {
        staffUser.fullName = name;
        staffUser.role = 'staff';
        staffUser.parentOwnerId = ownerId;
        staffUser.password = staffPassword;
        await staffUser.save();
      } else {
        await User.create({
          fullName: name,
          email: normalizedEmail,
          password: staffPassword,
          role: 'staff',
          parentOwnerId: ownerId,
          businessName: owner.businessName || 'Staff Member'
        });
      }
    }

    // 2. Add to owner's staff array
    if (!owner.staff) owner.staff = [];

    const existingIndex = owner.staff.findIndex(s => (s.email && s.email === normalizedEmail) || (s.phone && s.phone === phone));
    const staffObj = {
      name,
      email: normalizedEmail,
      phone,
      role: role || 'sales',
      workspaceId: workspaceId || 'main',
      password: staffPassword
    };

    if (existingIndex > -1) {
      owner.staff[existingIndex] = { ...owner.staff[existingIndex].toObject(), ...staffObj };
    } else {
      owner.staff.push(staffObj);
    }

    await owner.save();

    res.status(200).json({
      success: true,
      message: `Staff member "${name}" saved successfully with login access!`,
      staff: owner.staff
    });
  } catch (error) {
    console.error('Add Staff Error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Delete Staff Member
// @route   DELETE /api/users/staff/:staffId
exports.deleteStaff = async (req, res) => {
  try {
    const ownerId = req.user?._id || req.user?.id;
    const { staffId } = req.params;

    const owner = await User.findById(ownerId);
    if (!owner) return res.status(404).json({ success: false, message: 'Owner not found' });

    const staffMember = owner.staff.find(s => String(s._id) === String(staffId) || s.phone === staffId || s.email === staffId);
    if (staffMember && staffMember.email) {
      // Remove the standalone staff account
      await User.deleteOne({ email: staffMember.email, parentOwnerId: ownerId });
    }

    owner.staff = owner.staff.filter(s => String(s._id) !== String(staffId) && s.phone !== staffId && s.email !== staffId);
    await owner.save();

    res.status(200).json({ success: true, message: 'Staff member removed successfully.', staff: owner.staff });
  } catch (error) {
    console.error('Delete Staff Error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Get Public Digital Card & NFC Smart Profile
const isDummyPhone = (p) => /^(\+?91)?9876543210$/.test(String(p || '').replace(/\D/g, ''));
const pickRealPhone = (...candidates) => {
  for (const cand of candidates) {
    const clean = String(cand || '').trim();
    if (clean && !isDummyPhone(clean)) return clean;
  }
  return '';
};

const resolveDigitalCardUserAndProfile = async (userId, wsParam) => {
  let user = null;
  if (mongoose.Types.ObjectId.isValid(userId)) {
    user = await User.findById(userId);
  }
  if (!user) {
    if (userId === 'me' || userId === 'demo' || userId === 'demo-business') {
      user = await User.findOne({ role: { $in: ['owner', 'superadmin'] } }).sort({ createdAt: 1 });
    } else {
      user = await User.findOne({ $or: [{ email: userId }, { phone: userId }] });
    }
  }
  if (!user) return { user: null };

  const cardConfig = user.digitalCardConfig || {};
  const brandKit = user.brandKit || {};

  let targetWs = null;
  if (wsParam && wsParam !== 'main' && user.workspaces && Array.isArray(user.workspaces)) {
    targetWs = user.workspaces.find(
      w => String(w._id) === String(wsParam) ||
           String(w.id) === String(wsParam) ||
           String(w.name).toLowerCase() === String(wsParam).toLowerCase()
    ) || (/^\d+$/.test(String(wsParam)) ? (user.workspaces[parseInt(wsParam, 10)] || null) : null);
  }

  const wsIG = targetWs?.instagramConfig?.accessToken ? targetWs.instagramConfig : null;
  const activeIG = wsIG || (user.instagramConfig?.accessToken ? user.instagramConfig : null);

  const businessName = targetWs ? targetWs.name : (brandKit.businessName || user.businessName || 'Our Business');
  const phone = targetWs
    ? pickRealPhone(targetWs.phone, targetWs.whatsappConfig?.displayPhoneNumber, targetWs.ownerPhone, user.ownerPhone, user.phone)
    : pickRealPhone(brandKit.phone, user.ownerPhone, user.whatsappConfig?.displayPhoneNumber, user.phone, user.officePhone);
  const email = targetWs?.email || brandKit.email || user.email || '';
  const address = targetWs?.address || cardConfig.address || brandKit.address || '';
  const resolvedPlaceId = targetWs?.googlePlaceId || cardConfig.googlePlaceId || '';
  const rawMapsUrl = targetWs?.mapsUrl || cardConfig.mapsUrl || '';
  const isInvalidMapsUrl = /local\/writereview/i.test(rawMapsUrl) || /g\.page\/r\/.*-review$/i.test(rawMapsUrl);
  const mapsQuery = [businessName, address].filter(Boolean).join(', ');
  const mapsUrl = (rawMapsUrl && !isInvalidMapsUrl)
    ? rawMapsUrl
    : (resolvedPlaceId
        ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapsQuery || businessName)}&query_place_id=${encodeURIComponent(resolvedPlaceId)}`
        : (address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapsQuery || address)}` : ''));
  const resolvedUpiId = targetWs?.upiId || cardConfig.upiId || '';

  const resolvedLogoUrl =
    targetWs?.logoUrl ||
    targetWs?.logo ||
    (targetWs ? targetWs?.instagramConfig?.profilePictureUrl : '') ||
    brandKit.logoUrl ||
    user.logo ||
    cardConfig.avatarUrl ||
    user.instagramConfig?.profilePictureUrl ||
    '';

  const cardProducts = Array.isArray(cardConfig.products) && cardConfig.products.length > 0
    ? cardConfig.products
    : (user.businessProfile?.catalog || []).map(item => ({
        name: item.itemName,
        price: item.price ? `₹${item.price}` : '',
        description: item.description || item.brand || '',
        image: item.imageUrl || ''
      }));

  const rawGoogleReview = targetWs?.googleBusinessLink || cardConfig.googleReview || cardConfig.googleReviewLink || (resolvedPlaceId ? `https://search.google.com/local/writereview?placeid=${resolvedPlaceId}` : '');
  const cleanGoogleReview = /g\.page\/r\/.*-review$/i.test(rawGoogleReview) && /dealclose-review|newpropertyhub-review|ganeshtradershsarangarh-review/i.test(rawGoogleReview)
    ? ''
    : rawGoogleReview;

  const normalizeSocialUrl = (rawVal, platform) => {
    const val = String(rawVal || '').trim();
    if (!val) return '';
    if (/^https?:\/\//i.test(val)) return val;
    const clean = val.replace(/^\/+/, '');
    if (platform === 'youtube') {
      if (/^(?:www\.|m\.)?(?:youtube\.com|youtu\.be)\//i.test(clean)) return `https://${clean}`;
      if (clean.startsWith('@')) return `https://www.youtube.com/${clean}`;
      if (/^UC[a-zA-Z0-9_-]{18,}$/.test(clean)) return `https://www.youtube.com/channel/${clean}`;
      if (/^(?:channel|c|user|shorts)\//i.test(clean) || /^watch\?v=/i.test(clean)) return `https://www.youtube.com/${clean}`;
      return `https://www.youtube.com/@${clean.replace(/^@+/, '')}`;
    }
    if (platform === 'instagram') {
      if (/^(?:www\.)?instagram\.com\//i.test(clean)) return `https://${clean}`;
      return `https://www.instagram.com/${clean.replace(/^@+/, '')}`;
    }
    if (platform === 'facebook') {
      if (/^(?:www\.|m\.)?(?:facebook\.com|fb\.com)\//i.test(clean)) return `https://${clean}`;
      return `https://www.facebook.com/${clean.replace(/^@+/, '')}`;
    }
    return `https://${clean}`;
  };

  const rawIgLink = (targetWs ? (targetWs.instagramLink || targetWs.instagram) : '') || cardConfig.instagram || (activeIG?.username ? `https://instagram.com/${activeIG.username}` : '');
  const rawYtLink = (targetWs ? targetWs.youtubeLink : '') || cardConfig.youtube || '';
  const rawFbLink = (targetWs ? (targetWs.facebookLink || targetWs.facebook) : '') || cardConfig.facebook || (activeIG?.facebookPageId ? `https://www.facebook.com/${activeIG.facebookPageId}` : '');
  const rawWebLink = (targetWs ? (targetWs.website || targetWs.externalApiUrl) : '') || cardConfig.website || user.externalApiUrl || '';

  const publicProfile = {
    userId: user._id,
    workspaceId: targetWs?._id ? String(targetWs._id) : 'main',
    businessName,
    businessType: brandKit.category || (targetWs ? targetWs.description : user.businessDescription) || '',
    ownerName: targetWs?.ownerName || cardConfig.ownerName || user.fullName || user.name || 'Business Owner',
    designation: targetWs?.designation || cardConfig.designation || (targetWs ? 'Branch Manager' : 'Business Owner'),
    tagline: (targetWs ? targetWs.description : '') || cardConfig.tagline || brandKit.category || user.businessDescription || 'Welcome to our official digital profile',
    phone,
    whatsappNumber: (targetWs?.whatsappConfig?.displayPhoneNumber || targetWs?.phone || user.whatsappConfig?.displayPhoneNumber || phone || ''),
    email,
    logoUrl: resolvedLogoUrl,
    address,
    googlePlaceId: resolvedPlaceId,
    openingHours: targetWs?.openingHours || cardConfig.openingHours || '',
    mapsUrl,
    upiId: resolvedUpiId,
    socialLinks: {
      instagram: normalizeSocialUrl(rawIgLink, 'instagram'),
      youtube: normalizeSocialUrl(rawYtLink, 'youtube'),
      facebook: normalizeSocialUrl(rawFbLink, 'facebook'),
      googleReview: cleanGoogleReview,
      website: rawWebLink ? normalizeSocialUrl(rawWebLink, 'website') : '',
      upiId: resolvedUpiId,
      hasWaCatalog: Boolean(cardConfig.hasWaCatalog || targetWs?.hasWaCatalog)
    },
    products: cardProducts,
    customLinks: Array.isArray(targetWs?.customLinks) && targetWs.customLinks.length > 0
      ? targetWs.customLinks
      : (Array.isArray(cardConfig.customLinks) ? cardConfig.customLinks : []),
    featuredVideo: cardConfig.featuredVideo || '',
    isPremium: user.isPremium === true || user.role === 'owner' || user.role === 'superadmin'
  };

  return { user, targetWs, activeIG, cardConfig, resolvedLogoUrl, publicProfile };
};

// @route   GET /api/users/public-card/:userId
exports.getPublicDigitalCard = async (req, res) => {
  try {
    const { userId } = req.params;
    const { workspaceId, ws } = req.query;
    const wsParam = workspaceId || ws;

    const resolved = await resolveDigitalCardUserAndProfile(userId, wsParam);
    if (!resolved.user) {
      return res.status(404).json({ success: false, message: 'Digital Card not found' });
    }

    const { user, targetWs, activeIG, cardConfig, resolvedLogoUrl, publicProfile } = resolved;

    const fetchIgMediaAndLogoTask = async () => {
      let recentMedia = [];
      let refreshedLogo = '';
      try {
        if (activeIG?.accessToken) {
          const useNativeIg = activeIG.loginType === 'instagram_business_login' || activeIG.loginType === 'instagram_basic_display';
          const igAccountId = activeIG.instagramBusinessAccountId || activeIG.instagramAccountId;
          const igMediaUrl = useNativeIg
            ? 'https://graph.instagram.com/v19.0/me/media'
            : (igAccountId ? `https://graph.facebook.com/v19.0/${igAccountId}/media` : null);

          const tasks = [];
          if (igMediaUrl) {
            tasks.push(
              axios.get(igMediaUrl, {
                params: {
                  fields: 'id,caption,media_type,media_url,thumbnail_url,permalink,timestamp',
                  limit: 8,
                  access_token: activeIG.accessToken
                },
                timeout: 2800
              }).catch(() => null)
            );
          } else {
            tasks.push(Promise.resolve(null));
          }

          if (!resolvedLogoUrl || /fbcdn\.net|cdninstagram\.com/i.test(resolvedLogoUrl)) {
            const profileEndpoint = useNativeIg
              ? 'https://graph.instagram.com/v19.0/me'
              : (igAccountId ? `https://graph.facebook.com/v19.0/${igAccountId}` : null);
            tasks.push(
              profileEndpoint
                ? axios.get(profileEndpoint, {
                    params: { fields: 'profile_picture_url', access_token: activeIG.accessToken },
                    timeout: 2500
                  }).catch(() => null)
                : Promise.resolve(null)
            );
          } else {
            tasks.push(Promise.resolve(null));
          }

          const [igRes, profRes] = await Promise.all(tasks);
          if (igRes?.data?.data && Array.isArray(igRes.data.data)) {
            recentMedia = igRes.data.data
              .filter(item => item.media_url || item.thumbnail_url)
              .map(item => ({
                id: item.id,
                caption: item.caption || '',
                mediaUrl: item.media_type === 'VIDEO' ? (item.thumbnail_url || item.media_url || '') : (item.media_url || item.thumbnail_url || ''),
                mediaType: item.media_type === 'VIDEO' ? 'video' : 'image',
                permalink: item.permalink || '',
                publishedAt: item.timestamp
              }));
          }
          if (profRes?.data?.profile_picture_url) {
            refreshedLogo = profRes.data.profile_picture_url;
          }
        }

        if (recentMedia.length === 0) {
          const postQuery = {
            userId: user._id,
            status: 'published',
            isDeleted: { $ne: true }
          };
          if (targetWs?._id) {
            postQuery.workspaceId = String(targetWs._id);
          }
          const posts = await Post.find(postQuery)
            .sort({ publishedAt: -1, createdAt: -1 })
            .limit(8)
            .select('caption mediaUrls publishedAt platforms platformPostIds');

          if (posts && posts.length > 0) {
            recentMedia = posts
              .filter(p => p.mediaUrls?.[0]?.url)
              .map(p => ({
                id: p._id,
                caption: p.caption || '',
                mediaUrl: p.mediaUrls[0].url,
                mediaType: p.mediaUrls[0].type || 'image',
                publishedAt: p.publishedAt || p.createdAt,
                permalink: p.platformPostIds?.instagram ? `https://instagram.com/p/${p.platformPostIds.instagram}` : ''
              }));
          }
        }
      } catch (e) {
        console.debug('Recent media auto-fetch skipped:', e.message);
      }
      return { recentMedia, refreshedLogo };
    };

    const fetchYoutubeTask = async () => {
      let recentYoutubeVideos = Array.isArray(cardConfig.youtubeVideos) ? cardConfig.youtubeVideos : [];
      const ytChannelUrl = publicProfile.socialLinks.youtube;
      if (recentYoutubeVideos.length === 0 && ytChannelUrl && /youtube\.com|youtu\.be/i.test(ytChannelUrl)) {
        try {
          const singleVidMatch = ytChannelUrl.match(/(?:v=|youtu\.be\/|youtube\.com\/shorts\/)([a-zA-Z0-9_-]{11})/);
          if (singleVidMatch) {
            const vid = singleVidMatch[1];
            recentYoutubeVideos = [{
              id: vid,
              videoId: vid,
              title: `${publicProfile.businessName} Featured Video`,
              thumbnailUrl: `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
              url: `https://www.youtube.com/watch?v=${vid}`,
              publishedAt: new Date().toISOString()
            }];
          } else {
            let ytChannelId = '';
            const directMatch = ytChannelUrl.match(/youtube\.com\/channel\/(UC[a-zA-Z0-9_-]+)/i);
            if (directMatch) {
              ytChannelId = directMatch[1];
            } else {
              const pageRes = await axios.get(ytChannelUrl, {
                timeout: 2800,
                headers: {
                  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                  'Accept-Language': 'en-US,en;q=0.9'
                }
              }).catch(() => null);
              const html = typeof pageRes?.data === 'string' ? pageRes.data : '';
              const idMatch =
                html.match(/"channelId":"(UC[a-zA-Z0-9_-]+)"/) ||
                html.match(/"externalId":"(UC[a-zA-Z0-9_-]+)"/) ||
                html.match(/youtube\.com\/channel\/(UC[a-zA-Z0-9_-]+)/) ||
                html.match(/<meta\s+itemprop="identifier"\s+content="(UC[a-zA-Z0-9_-]+)"/i);
              if (idMatch) ytChannelId = idMatch[1];
            }

            if (ytChannelId) {
              const rssRes = await axios.get(
                `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(ytChannelId)}`,
                { timeout: 2800 }
              ).catch(() => null);
              const xml = typeof rssRes?.data === 'string' ? rssRes.data : '';
              if (xml) {
                const entries = xml.match(/<entry>[\s\S]*?<\/entry>/g) || [];
                recentYoutubeVideos = entries.slice(0, 8).map((entry) => {
                  const vid = (entry.match(/<yt:videoId>([^<]+)<\/yt:videoId>/) || [])[1] || '';
                  const title = (entry.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || 'YouTube Video';
                  const pub = (entry.match(/<published>([^<]+)<\/published>/) || [])[1] || '';
                  return vid
                    ? {
                        id: vid,
                        videoId: vid,
                        title: title.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'"),
                        thumbnailUrl: `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
                        url: `https://www.youtube.com/watch?v=${vid}`,
                        publishedAt: pub
                      }
                    : null;
                }).filter(Boolean);
              }
            }
          }
        } catch {
          // Silently skip if YouTube feed unreachable
        }
      }
      return recentYoutubeVideos;
    };

    const [{ recentMedia, refreshedLogo }, recentYoutubeVideos] = await Promise.all([
      fetchIgMediaAndLogoTask(),
      fetchYoutubeTask()
    ]);

    if (refreshedLogo) publicProfile.logoUrl = refreshedLogo;
    publicProfile.recentMedia = recentMedia;
    publicProfile.recentYoutubeVideos = recentYoutubeVideos;

    return res.status(200).json({
      success: true,
      card: publicProfile
    });
  } catch (error) {
    console.error('getPublicDigitalCard Error:', error);
    res.status(500).json({ success: false, message: 'Server error loading Digital Card' });
  }
};

const escapeVCardText = (val = '') =>
  String(val || '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');

// @desc    Download complete .vcf Virtual Contact Card including Mini Website, Socials, Map & UPI
// @route   GET /api/users/public-card/:userId/vcard
exports.getPublicDigitalCardVCard = async (req, res) => {
  try {
    const { userId } = req.params;
    const { workspaceId, ws, cardUrl } = req.query;
    const resolved = await resolveDigitalCardUserAndProfile(userId, workspaceId || ws);
    if (!resolved.user) {
      return res.status(404).send('Contact card not found');
    }

    const p = resolved.publicProfile;
    const reqOrigin = `${req.protocol}://${req.get('host')}`;
    const miniSiteUrl = cardUrl || `${reqOrigin}/card/${p.userId}${p.workspaceId !== 'main' ? `?ws=${p.workspaceId}` : ''}`;
    const formattedName = p.ownerName ? `${p.ownerName} - ${p.businessName}` : (p.businessName || 'DealClose Business');
    const cleanPhone = (p.phone || '').replace(/[^0-9+]/g, '');
    const cleanLogoUrl = /^https:\/\//i.test(String(p.logoUrl || '')) ? String(p.logoUrl).trim() : '';

    const noteParts = [
      `Mini Website: ${miniSiteUrl}`,
      p.socialLinks?.website ? `Website: ${p.socialLinks.website}` : '',
      p.socialLinks?.instagram ? `Instagram: ${p.socialLinks.instagram}` : '',
      p.socialLinks?.youtube ? `YouTube: ${p.socialLinks.youtube}` : '',
      p.socialLinks?.facebook ? `Facebook: ${p.socialLinks.facebook}` : '',
      p.mapsUrl ? `Location Map: ${p.mapsUrl}` : '',
      p.socialLinks?.googleReview ? `Google Review: ${p.socialLinks.googleReview}` : '',
      p.upiId ? `UPI ID: ${p.upiId}` : '',
      p.tagline || ''
    ].filter(Boolean).join('\\n');

    const lines = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      `FN:${escapeVCardText(formattedName)}`,
      `N:;${escapeVCardText(formattedName)};;;`,
      `ORG:${escapeVCardText(p.businessName || 'DealClose Business')}`,
      p.designation ? `TITLE:${escapeVCardText(p.designation)}` : '',
      cleanPhone ? `TEL;TYPE=CELL,VOICE:${cleanPhone}` : '',
      cleanPhone ? `TEL;TYPE=WORK,VOICE:${cleanPhone}` : '',
      p.email ? `EMAIL;TYPE=WORK,INTERNET:${p.email}` : '',
      p.address ? `ADR;TYPE=WORK:;;${escapeVCardText(p.address.replace(/[\r\n]+/g, ' '))};;;;` : '',
      cleanLogoUrl ? `PHOTO;VALUE=URI:${cleanLogoUrl}` : '',
      `URL:${miniSiteUrl}`,
      `item1.URL:${miniSiteUrl}`,
      'item1.X-ABLabel:Mini Website',
      p.socialLinks?.website ? `item2.URL:${p.socialLinks.website}` : '',
      p.socialLinks?.website ? 'item2.X-ABLabel:Website' : '',
      p.socialLinks?.instagram ? `X-SOCIALPROFILE;type=instagram:${p.socialLinks.instagram}` : '',
      p.socialLinks?.youtube ? `X-SOCIALPROFILE;type=youtube:${p.socialLinks.youtube}` : '',
      p.socialLinks?.facebook ? `X-SOCIALPROFILE;type=facebook:${p.socialLinks.facebook}` : '',
      `NOTE:${noteParts}`,
      'END:VCARD'
    ].filter(Boolean).join('\r\n');

    const safeFile = (p.businessName || 'Business_Card').replace(/[^a-zA-Z0-9_-]/g, '_') || 'Business_Card';
    res.setHeader('Content-Type', 'text/vcard; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeFile}.vcf"`);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).send(lines);
  } catch (error) {
    console.error('getPublicDigitalCardVCard Error:', error);
    res.status(500).send('Failed to generate contact card');
  }
};

// @desc    Public Inquiry Image Upload from NFC Digital Card / Mini Website (No login required)
// @route   POST /api/users/public-card/:userId/upload
exports.uploadPublicCardImage = async (req, res) => {
  try {
    const { userId } = req.params;
    const workspaceId = req.body?.workspaceId || req.query?.ws;
    const resolved = await resolveDigitalCardUserAndProfile(userId, workspaceId);
    if (!resolved.user) {
      return res.status(404).json({ success: false, message: 'Business profile not found.' });
    }

    if (!req.file || !req.file.buffer) {
      return res.status(400).json({ success: false, message: 'Image file is required.' });
    }
    if (!String(req.file.mimetype || '').startsWith('image/')) {
      return res.status(400).json({ success: false, message: 'Only image files (JPG, PNG, WEBP) are allowed.' });
    }

    const { uploadToCloudinary } = require('../services/cloudinaryService');
    const result = await uploadToCloudinary(req.file.buffer, 'digital_card_inquiries');
    return res.status(200).json({
      success: true,
      imageUrl: result?.secure_url || result?.url || '',
    });
  } catch (error) {
    console.error('uploadPublicCardImage Error:', error);
    return res.status(500).json({ success: false, message: 'Failed to upload inquiry image.' });
  }
};

// @desc    Public Lead & Review-Shield Complaint submission from NFC Digital Card (No login required)
// @route   POST /api/users/public-card/:userId/lead
exports.submitPublicCardLead = async (req, res) => {
  try {
    const Lead = require('../models/leadModel');
    const { userId } = req.params;
    const { name, phoneNumber, city, notes, imageUrl, source, status, workspaceId, ws } = req.body;

    const resolved = await resolveDigitalCardUserAndProfile(userId, workspaceId || ws);
    if (!resolved.user) {
      return res.status(404).json({ success: false, message: 'Business profile not found.' });
    }

    const ownerId = resolved.user._id;
    const rawPhone = String(phoneNumber || '').trim();
    if (!rawPhone) {
      return res.status(400).json({ success: false, message: 'WhatsApp / Phone number is required.' });
    }

    const digits = rawPhone.replace(/\D/g, '');
    const normalizedPhone = digits.length === 10 ? `91${digits}` : (digits || rawPhone);
    const tail10 = digits.length >= 10 ? digits.slice(-10) : normalizedPhone;
    const targetWorkspaceId = resolved.targetWs?._id ? String(resolved.targetWs._id) : 'main';
    const leadStatus = status === 'complaint_shield' ? 'complaint_shield' : 'new';
    const rawImage = String(imageUrl || '').trim();
    const safeImageUrl = /^https?:\/\//i.test(rawImage) ? rawImage : '';
    const trimmedCity = String(city || '').trim();
    const trimmedNotes = String(notes || '').trim();
    const noteLine = [
      trimmedCity ? `City: ${trimmedCity}` : '',
      trimmedNotes ? `Inquiry: ${trimmedNotes}` : '',
      safeImageUrl ? `Photo: ${safeImageUrl}` : ''
    ].filter(Boolean).join(' | ');

    const existingLead = await Lead.findOne({
      userId: ownerId,
      phoneNumber: { $regex: new RegExp(`${tail10}$`) }
    });

    if (existingLead) {
      existingLead.name = name || existingLead.name;
      if (trimmedCity) existingLead.city = trimmedCity;
      if (noteLine) {
        existingLead.notes = existingLead.notes ? `${existingLead.notes}\n${noteLine}` : noteLine;
      }
      if (safeImageUrl || trimmedNotes) {
        if (!existingLead.customFields) existingLead.customFields = new Map();
        if (safeImageUrl) existingLead.customFields.set('inquiryImageUrl', safeImageUrl);
        if (trimmedNotes) existingLead.customFields.set('lastInquiry', trimmedNotes.slice(0, 500));
        if (trimmedCity) existingLead.customFields.set('city', trimmedCity);
      }
      if (leadStatus === 'complaint_shield') {
        existingLead.status = 'new';
      }
      existingLead.lastSelectedWorkspaceId = targetWorkspaceId;
      existingLead.isArchived = false;
      existingLead.deletedAt = null;
      existingLead.timeline = existingLead.timeline || [];
      existingLead.timeline.push({
        eventType: source || 'NFC Card Connect',
        description: noteLine || `Connected from ${resolved.publicProfile.businessName} Mini Website`,
        timestamp: new Date()
      });
      await existingLead.save();
      return res.status(200).json({ success: true, lead: existingLead, message: 'Details updated successfully!' });
    }

    const customFieldsPayload = {};
    if (safeImageUrl) customFieldsPayload.inquiryImageUrl = safeImageUrl;
    if (trimmedNotes) customFieldsPayload.lastInquiry = trimmedNotes.slice(0, 500);
    if (trimmedCity) customFieldsPayload.city = trimmedCity;

    const newLead = await Lead.create({
      userId: ownerId,
      name: (name || 'NFC Visitor').trim(),
      phoneNumber: normalizedPhone,
      city: trimmedCity,
      notes: noteLine,
      source: source || 'NFC Tap / Smart Visiting Card',
      status: 'new',
      lastSelectedWorkspaceId: targetWorkspaceId,
      createdBy: ownerId,
      ...(Object.keys(customFieldsPayload).length > 0 ? { customFields: customFieldsPayload } : {}),
      timeline: [{
        eventType: source || 'NFC Card Inquiry',
        description: noteLine || `Lead captured from ${resolved.publicProfile.businessName} Mini Website`,
        timestamp: new Date()
      }]
    });

    return res.status(201).json({ success: true, lead: newLead, message: 'Details saved successfully!' });
  } catch (error) {
    console.error('submitPublicCardLead Error:', error);
    return res.status(500).json({ success: false, message: 'Could not submit details. Please try again.' });
  }
};

// @desc    Get a Public Google SEO Blog Article by slug (and optional userId)
// @route   GET /api/users/public-blog/:slug | GET /api/users/public-blog/:userId/:slug
exports.getPublicBlogPost = async (req, res) => {
  try {
    const { userId, slug } = req.params;
    if (!slug) {
      return res.status(400).json({ success: false, message: 'Blog slug is required.' });
    }

    const users = userId && userId !== 'store' && /^[0-9a-fA-F]{24}$/.test(userId)
      ? await User.find({ _id: userId }).select('businessName logo brandKit digitalCardConfig workspaces ownerPhone phone').lean()
      : await User.find({
          $or: [
            { 'digitalCardConfig.seoBlogs.slug': slug },
            { 'workspaces.digitalCardConfig.seoBlogs.slug': slug }
          ]
        }).select('businessName logo brandKit digitalCardConfig workspaces ownerPhone phone').limit(5).lean();

    for (const u of users) {
      const mainBlogs = Array.isArray(u.digitalCardConfig?.seoBlogs) ? u.digitalCardConfig.seoBlogs : [];
      const foundMain = mainBlogs.find((b) => b.slug === slug);
      if (foundMain) {
        return res.status(200).json({
          success: true,
          blog: foundMain,
          store: {
            userId: String(u._id),
            businessName: u.businessName || u.brandKit?.businessName || 'DealClose Store',
            logoUrl: u.brandKit?.logoUrl || u.digitalCardConfig?.avatarUrl || u.logo || '/logo.png',
            phone: u.ownerPhone || u.phone || u.brandKit?.phone || '',
            googleReview: u.digitalCardConfig?.googleReview || u.digitalCardConfig?.googleBusiness || ''
          }
        });
      }

      for (const ws of (u.workspaces || [])) {
        const wsBlogs = Array.isArray(ws.digitalCardConfig?.seoBlogs) ? ws.digitalCardConfig.seoBlogs : [];
        const foundWs = wsBlogs.find((b) => b.slug === slug);
        if (foundWs) {
          return res.status(200).json({
            success: true,
            blog: foundWs,
            store: {
              userId: String(u._id),
              workspaceId: String(ws._id),
              businessName: ws.name || u.businessName || 'DealClose Store',
              logoUrl: ws.logoUrl || ws.logo || u.logo || '/logo.png',
              phone: ws.ownerPhone || ws.phone || u.ownerPhone || '',
              googleReview: ws.digitalCardConfig?.googleReview || ws.googleBusinessLink || ''
            }
          });
        }
      }
    }

    return res.status(404).json({ success: false, message: 'Article not found.' });
  } catch (error) {
    console.error('getPublicBlogPost Error:', error);
    return res.status(500).json({ success: false, message: 'Failed to load blog article.' });
  }
};