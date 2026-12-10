import React, { useState, useEffect, Suspense, lazy } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import toast, { Toaster } from 'react-hot-toast';
import api from './services/api';
import MainLayout from './layouts/MainLayout';
import ProtectedRoute from './components/ProtectedRoute';
import { useAuth } from './hooks/useAuth';
import { useInboxStore } from './store/inboxStore';
import { isRealMobileDevice } from './utils/deviceDetect';
import { recoverFromStaleChunk } from './utils/chunkRecovery';
import AppUpdatePopup from './components/AppUpdatePopup';

// 🚀 PERFORMANCE & AUTO-RECOVERY: Retry once on transient network blip, then recover cleanly from stale deploy chunks
const lazyWithRetry = (componentImport) =>
  lazy(async () => {
    try {
      return await componentImport();
    } catch (firstError) {
      try {
        await new Promise((r) => setTimeout(r, 350));
        return await componentImport();
      } catch (error) {
        console.warn('Chunk load error detected, recovering latest version...', error);
        const reloaded = await recoverFromStaleChunk();
        if (reloaded) {
          return { default: () => <div className="h-screen bg-[#050505] flex items-center justify-center text-white text-sm">Loading updated version...</div> };
        }
        throw error;
      }
    }
  });

const LandingPage = lazyWithRetry(() => import('./pages/LandingPage'));
const Login = lazyWithRetry(() => import('./pages/Login'));
const Register = lazyWithRetry(() => import('./pages/Register'));
const Dashboard = lazyWithRetry(() => import('./pages/Dashboard'));
const Onboarding = lazyWithRetry(() => import('./pages/Onboarding'));
const ResultsPage = lazyWithRetry(() => import('./pages/ResultsPage'));
const Catalog = lazyWithRetry(() => import('./pages/Catalog'));
const OrderDispatch = lazyWithRetry(() => import('./pages/OrderDispatch'));
const AIAgent = lazyWithRetry(() => import('./pages/AIAgent'));
const Campaigns = lazyWithRetry(() => import('./pages/Campaigns'));
const FlowBuilder = lazyWithRetry(() => import('./pages/FlowBuilder'));
const MonthlyReport = lazyWithRetry(() => import('./pages/MonthlyReport'));
const Automations = lazyWithRetry(() => import('./pages/Automations'));
const TrackingAnalytics = lazyWithRetry(() => import('./pages/TrackingAnalytics'));
const WhatsAppTemplates = lazyWithRetry(() => import('./pages/WhatsAppTemplates'));
const Chats = lazyWithRetry(() => import('./pages/Chats'));
const Contacts = lazyWithRetry(() => import('./pages/Contacts'));
const Calls = lazyWithRetry(() => import('./pages/Calls'));
const CallRouting = lazyWithRetry(() => import('./pages/CallRouting'));
const Wallet = lazyWithRetry(() => import('./pages/Wallet'));
const Settings = lazyWithRetry(() => import('./pages/Settings'));
const CrmPage = lazyWithRetry(() => import('./pages/CrmPage'));
const StaffManagement = lazyWithRetry(() => import('./pages/StaffManagement'));
const Forms = lazyWithRetry(() => import('./pages/Forms'));
const InstagramAutomation = lazyWithRetry(() => import('./pages/InstagramAutomation'));
const PrivacyPolicy = lazyWithRetry(() => import('./pages/PrivacyPolicy'));
const TermsAndConditions = lazyWithRetry(() => import('./pages/TermsAndConditions'));
const AboutUs = lazyWithRetry(() => import('./pages/AboutUs'));
const FAQ = lazyWithRetry(() => import('./pages/FAQ'));
const Help = lazyWithRetry(() => import('./pages/Help'));
const DataDeletion = lazyWithRetry(() => import('./pages/DataDeletion'));
const DigitalCard = lazyWithRetry(() => import('./pages/DigitalCard'));
const AIVideoLanding = lazyWithRetry(() => import('./pages/AIVideoLanding'));
const ScanIQ = lazyWithRetry(() => import('./pages/ScanIQ'));
const AIVideoDashboard = lazyWithRetry(() => import('./pages/AIVideoDashboard'));
const WhatsAppRules = lazyWithRetry(() => import('./pages/WhatsAppRules'));
const SuperAdmin = lazyWithRetry(() => import('./pages/SuperAdmin'));
const PublishPost = lazyWithRetry(() => import('./pages/PublishPost'));
const SolutionRecommender = lazyWithRetry(() => import('./pages/SolutionRecommender'));
const Publisher = lazyWithRetry(() => import('./pages/Publisher'));
const AdminTemplates = lazyWithRetry(() => import('./pages/AdminTemplates'));
const AutoMarketerDashboard = lazyWithRetry(() => import('./pages/AutoMarketerDashboard'));
const InstagramOAuthCallback = lazyWithRetry(() => import('./pages/InstagramOAuthCallback'));
const MetaAdsManager = lazyWithRetry(() => import('./pages/MetaAdsManager'));
const BillingPage = lazyWithRetry(() => import('./pages/BillingPage'));
const ChangePassword = lazyWithRetry(() => import('./pages/ChangePassword'));
const PricingPage = lazyWithRetry(() => import('./pages/PricingPage'));
const ComparePage = lazyWithRetry(() => import('./pages/ComparePage'));
const IndustryPage = lazyWithRetry(() => import('./pages/IndustryPage'));
const MobileDashboard = lazyWithRetry(() => import('./pages/MobileDashboard'));
const ProductStudio = lazyWithRetry(() => import('./pages/ProductStudio'));
const LoyaltyOffersHub = lazyWithRetry(() => import('./modules/loyalty-offers/LoyaltyOffersHub'));
const CustomerPassView = lazyWithRetry(() => import('./modules/loyalty-offers/CustomerPassView'));
const CustomerRegisterLoyalty = lazyWithRetry(() => import('./modules/loyalty-offers/CustomerRegisterLoyalty'));
const BillingUdharHub = lazyWithRetry(() => import('./modules/msme-billing-udhar/BillingUdharHub'));
const CreditMandateHub = lazyWithRetry(() => import('./modules/msme-credit-mandate/CreditMandateHub'));
const InfluencerCRM = lazyWithRetry(() => import('./pages/InfluencerCRM'));
const GoogleBusinessProfile = lazyWithRetry(() => import('./pages/GoogleBusinessProfile'));
const BlogPostPublic = lazyWithRetry(() => import('./pages/BlogPostPublic'));


// Smart Redirects for Logged In Users
const PublicRoute = ({ children }) => {
  const { user, loading } = useAuth();
  if (loading) return <div className="h-screen bg-[#050505] flex items-center justify-center"><div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-purple-500"></div></div>;
  if (user) {
    const isMobile = isRealMobileDevice();
    return <Navigate to={isMobile ? "/mobile" : "/dashboard"} replace />;
  }
  return children;
};

const RootRoute = ({ children }) => {
  const { user, loading } = useAuth();
  if (loading) return <div className="h-screen bg-[#050505] flex items-center justify-center"><div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-purple-500"></div></div>;
  if (user) {
    const isMobile = isRealMobileDevice();
    return <Navigate to={isMobile ? "/mobile" : "/dashboard"} replace />;
  }
  return children;
};

// 🚀 GLOBAL NOTIFICATION SYSTEM: Plays sound once and shows single popup per new message
const GlobalNotification = () => {
  const auth = useAuth();
  const user = auth?.user;
  const isFirstCheckRef = React.useRef(true);
  const seenMessageIdsRef = React.useRef(new Set());
  const shouldPoll = React.useRef(true);

  useEffect(() => {
    if (!user) return;
    shouldPoll.current = true;
    isFirstCheckRef.current = true;

    const checkMessages = async () => {
      if (!shouldPoll.current) return;
      try {
        const { data } = await api.get('/chats');
        if (!shouldPoll.current) return;
        const messages = Array.isArray(data) ? data : data.data || [];
        if (messages.length === 0) {
          useInboxStore.getState().setNotifications([], 0);
          return;
        }

        // Calculate unread incoming messages
        const unreadIncoming = messages.filter(m => m.direction === 'incoming' && m.status !== 'read');
        const unreadCount = unreadIncoming.length;

        // Sort unread messages newest first for notifications dropdown
        const sortedUnread = [...unreadIncoming].sort((a, b) => {
          const dateA = new Date(a.timestamp || a.createdAt || 0).getTime();
          const dateB = new Date(b.timestamp || b.createdAt || 0).getTime();
          return dateB - dateA;
        });

        // On first app load, seed existing message IDs into seenMessageIdsRef and seed unread notifications
        if (isFirstCheckRef.current) {
          messages.forEach(m => {
            if (m._id) seenMessageIdsRef.current.add(String(m._id));
            if (m.id) seenMessageIdsRef.current.add(String(m.id));
          });
          isFirstCheckRef.current = false;
          useInboxStore.getState().setNotifications(sortedUnread.slice(0, 30), unreadCount);
          return;
        }

        // Find genuinely NEW incoming messages that have NOT been seen or notified yet
        const newIncoming = messages.filter(m => {
          const msgId = String(m._id || m.id || '');
          return msgId && !seenMessageIdsRef.current.has(msgId) && m.direction === 'incoming';
        });

        // Mark all current message IDs as seen
        messages.forEach(m => {
          if (m._id) seenMessageIdsRef.current.add(String(m._id));
          if (m.id) seenMessageIdsRef.current.add(String(m.id));
        });

        // If there are new incoming messages, play sound
        if (newIncoming.length > 0) {
          useInboxStore.getState().playNotificationSound();
        }
        
        // Sync notifications dropdown & unread count with backend truth
        useInboxStore.getState().setNotifications(sortedUnread.slice(0, 30), unreadCount);

        // 🚀 GLOBAL BLUE DOT EVENT: Broadcasts unread status so Sidebar/Navbar can catch it globally
        const hasUnread = unreadCount > 0;
        window.dispatchEvent(new CustomEvent('update_unread_badge', { detail: { hasUnread, unreadCount } }));
      } catch(error) {
        if (error.response?.status === 401) {
          shouldPoll.current = false;
        }
        console.debug('Background chat check skipped.', error.message);
      }
    };

    checkMessages();
    const interval = setInterval(checkMessages, 10000);
    return () => {
      shouldPoll.current = false;
      clearInterval(interval);
    };
  }, [user]);

  return null;
};

// 🚀 SMART PWA APP INSTALL POPUP + OFFLINE INDICATOR
const OfflineStatusBanner = () => {
  const [isOffline, setIsOffline] = useState(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );

  useEffect(() => {
    const goOffline = () => setIsOffline(true);
    const goOnline = () => setIsOffline(false);
    window.addEventListener('offline', goOffline);
    window.addEventListener('online', goOnline);
    return () => {
      window.removeEventListener('offline', goOffline);
      window.removeEventListener('online', goOnline);
    };
  }, []);

  if (!isOffline) return null;
  return (
    <div className="bg-amber-500/15 border-b border-amber-500/40 text-amber-200 px-3 py-1.5 text-[11px] font-bold text-center sticky top-0 z-[120] backdrop-blur-md">
      📡 Offline Mode — Cached images, catalog &amp; studio available (WhatsApp/Instagram/AI need internet)
    </div>
  );
};

const PWAInstallPopup = () => {
  const [deferredPrompt, setDeferredPrompt] = useState(null);
  const [showPopup, setShowPopup] = useState(false);

  useEffect(() => {
    const isDismissed = localStorage.getItem('dealclose_app_dismissed');

    const handleBeforeInstall = (e) => {
      e.preventDefault();
      window.__dealcloseDeferredInstall = e;
      setDeferredPrompt(e);
      if (!isDismissed) {
        setShowPopup(true);
      }
    };

    const handleAppInstalled = () => {
      window.__dealcloseDeferredInstall = null;
      setDeferredPrompt(null);
      setShowPopup(false);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('appinstalled', handleAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const handleInstall = async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      console.log('📱 App Installed Successfully!');
      // Future Update: API call karke backend me count badha sakte hain jab backend route ready ho
      // api.post('/tracking/event', { event: 'app_installed', pageUrl: window.location.href }).catch(() => {});
    }
    setDeferredPrompt(null);
    setShowPopup(false);
  };

  const handleDismiss = () => {
    localStorage.setItem('dealclose_app_dismissed', 'true');
    setShowPopup(false);
  };

  if (!showPopup) return null;

  return (
    <div className="fixed bottom-4 left-4 right-4 md:left-1/2 md:-translate-x-1/2 md:w-96 bg-[#111] border border-gray-700 p-5 rounded-3xl shadow-2xl z-[100] flex flex-col gap-4 animate-fade-in-up">
      <div className="flex items-center gap-4">
        <img
          src="/logo.png"
          alt="DealClose AI Logo"
          className="w-12 h-12 rounded-xl bg-white p-1 object-contain shadow-lg shrink-0"
        />
        <div className="flex-1">
          <h4 className="text-white font-bold text-md">Install DealClose AI</h4>
          <p className="text-gray-400 text-xs mt-0.5">Get faster access & notifications</p>
        </div>
        <button onClick={handleDismiss} className="text-gray-500 hover:text-white bg-gray-800 hover:bg-gray-700 w-8 h-8 rounded-full flex items-center justify-center transition-colors">✕</button>
      </div>
      <button onClick={handleInstall} className="w-full bg-blue-600 hover:bg-blue-500 text-white font-bold py-3 rounded-xl transition-all shadow-lg shadow-blue-500/30 text-sm">
        Install App Now
      </button>
    </div>
  );
};

export default function App() {
  return (
    <Router>
      <OfflineStatusBanner />
      <Toaster position="top-center" reverseOrder={false} />
      <GlobalNotification />
      <PWAInstallPopup />
      <AppUpdatePopup />
      <Suspense fallback={<div className="h-screen bg-[#050505] flex items-center justify-center"><div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-purple-500"></div></div>}>
        <Routes>
          <Route path="/" element={<RootRoute><LandingPage /></RootRoute>} />
          <Route path="/home" element={<LandingPage />} /> {/* Extra route for logged in users to view landing page */}
          <Route path="/login" element={<PublicRoute><Login /></PublicRoute>} />
          <Route path="/register" element={<PublicRoute><Register /></PublicRoute>} />
          <Route path="/privacy-policy" element={<PrivacyPolicy />} />
          <Route path="/terms-and-conditions" element={<TermsAndConditions />} />
          <Route path="/pricing" element={<PricingPage />} />
          <Route path="/compare" element={<ComparePage />} />
          <Route path="/compare/:competitor" element={<ComparePage />} />
          <Route path="/industries" element={<IndustryPage />} />
          <Route path="/industries/:industryKey" element={<IndustryPage />} />
          <Route path="/about" element={<AboutUs />} />
          <Route path="/faq" element={<FAQ />} />
          <Route path="/help" element={<Help />} />
          
          <Route path="/instagram-oauth-callback" element={<InstagramOAuthCallback />} />
          <Route path="/delete-data" element={<DataDeletion />} />
          
          {/* Secondary Landing Page for AI Video Product */}
          <Route path="/ai-video" element={<AIVideoLanding />} />
          <Route path="/ai-video/dashboard" element={<AIVideoDashboard />} />
          
          {/* ScanIQ Public Shareable Results Page */}
          <Route path="/scan/:scanId" element={<ResultsPage />} />
          
          {/* Public Link Page & Digital Card (QR Code Destination) */}
          <Route path="/card/:userId" element={<DigitalCard />} />
          <Route path="/link-page/:userId" element={<DigitalCard />} />
          <Route path="/link-page" element={<DigitalCard />} />
          <Route path="/blog/:slug" element={<BlogPostPublic />} />
          <Route path="/blog/:userId/:slug" element={<BlogPostPublic />} />

          {/* 🌟 Customer Loyalty Digital Pass & Counter Standee Walk-in Routes */}
          <Route path="/pass/:phone" element={<CustomerPassView />} />
          <Route path="/loyalty/pass/:phone" element={<CustomerPassView />} />
          <Route path="/register-loyalty" element={<CustomerRegisterLoyalty />} />
          <Route path="/register-loyalty/:merchantId" element={<CustomerRegisterLoyalty />} />
          
          {/* Onboarding Page (Replaces Setup) */}
          <Route path="/onboarding" element={<Onboarding />} />
          <Route path="/discover" element={<SolutionRecommender />} />
          <Route path="/setup" element={<Onboarding />} /> {/* Supabase ke purane redirects handle karne ke liye */}
          
          {/* Standalone Mobile Business App Route */}
          <Route path="/mobile" element={<MobileDashboard />} />
          <Route path="/app" element={<MobileDashboard />} />
          
          {/* Dashboard Layout Routes */}
          <Route element={<ProtectedRoute />}>
            <Route path="/" element={<MainLayout />}>
              <Route path="dashboard" element={<Dashboard />} />
              <Route path="ai-agent" element={<AIAgent />} />
              <Route path="catalog" element={<Catalog />} />
              <Route path="dispatch" element={<OrderDispatch />} />
              <Route path="campaigns" element={<Campaigns />} />
              <Route path="flow-builder" element={<FlowBuilder />} />
              <Route path="monthly-report" element={<MonthlyReport />} />
              <Route path="chats" element={<Chats />} />
              <Route path="automations" element={<Automations />} />
              <Route path="tracking-analytics" element={<TrackingAnalytics />} />
              <Route path="templates" element={<WhatsAppTemplates />} />
              <Route path="contacts" element={<Contacts />} />
              <Route path="crm" element={<CrmPage />} />
              <Route path="calls" element={<Calls />} />
              <Route path="call-routing" element={<CallRouting />} />
              <Route path="wallet" element={<Wallet />} />
              <Route path="settings" element={<Settings />} />
              <Route path="change-password" element={<ChangePassword />} />
              <Route path="staff" element={<StaffManagement />} />
              <Route path="forms" element={<Forms />} />
              <Route path="instagram-automation" element={<InstagramAutomation />} />
              <Route path="whatsapp-rules" element={<WhatsAppRules />} />
              <Route path="scaniq" element={<ScanIQ />} />
              <Route path="super-admin" element={<SuperAdmin />} />
              <Route path="publish-post" element={<PublishPost />} />
              <Route path="publish" element={<PublishPost />} />
              <Route path="auto-marketer" element={<AutoMarketerDashboard />} />
              <Route path="publisher" element={<Publisher />} />
              <Route path="/admin/templates" element={<AdminTemplates />} />
              <Route path="product-studio" element={<ProductStudio />} />
              <Route path="meta-ads" element={<MetaAdsManager />} />
              <Route path="billing" element={<BillingPage />} />
              <Route path="loyalty-offers" element={<LoyaltyOffersHub />} />
              <Route path="billing-udhar" element={<BillingUdharHub />} />
              <Route path="credit-mandate" element={<BillingUdharHub />} />
              <Route path="udhar" element={<BillingUdharHub />} />
              <Route path="influencer-crm" element={<InfluencerCRM />} />
              <Route path="collabs" element={<InfluencerCRM />} />
              <Route path="google-business" element={<GoogleBusinessProfile />} />
            </Route>
          </Route>
        </Routes>
      </Suspense>
    </Router>
  );
}