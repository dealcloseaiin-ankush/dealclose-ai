import React, { useState, useEffect } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import {
  Sparkles,
  CheckCircle2,
  MapPin,
  Search,
  Star,
  Store,
  Brain,
  Share2,
  ArrowRight,
  ArrowLeft,
  QrCode,
  Loader2,
  ExternalLink,
  Check
} from 'lucide-react';
import api from '../services/api';
import { useAuth } from '../hooks/useAuth';
import MetaConnectButton from '../components/MetaConnectButton';
import BusinessTypeTilePicker from '../components/BusinessTypeTilePicker';
import { parseCategoryList } from '../utils/businessPresets';
import { isRealMobileDevice } from '../utils/deviceDetect';

const FacebookIcon = ({ size = 18, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" className={className}>
    <path d="M22 12c0-5.523-4.477-10-10-10S2 6.477 2 12c0 4.991 3.657 9.128 8.438 9.878v-6.987h-2.54V12h2.54V9.797c0-2.506 1.492-3.89 3.777-3.89 1.094 0 2.238.195 2.238.195v2.46h-1.26c-1.243 0-1.63.771-1.63 1.562V12h2.773l-.443 2.89h-2.33v6.988C18.343 21.128 22 16.991 22 12z" />
  </svg>
);

const InstagramIcon = ({ size = 18, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
    <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
    <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
  </svg>
);

const STEPS = [
  { n: 1, title: 'Shop Identity', sub: 'Owner, Phone & City', icon: Store },
  { n: 2, title: 'Business Brain', sub: 'Types, Products & Details', icon: Brain },
  { n: 3, title: 'Google Profile', sub: '1-Tap Maps & Reviews', icon: MapPin },
  { n: 4, title: 'FB, IG & Launch', sub: 'Social ID & AI Hub', icon: Share2 }
];

export default function Onboarding() {
  const { user, login, refreshUser } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const queryStep = Number(new URLSearchParams(location.search).get('step') || 0);
  const [step, setStep] = useState(() => {
    if (queryStep >= 1 && queryStep <= 4) return queryStep;
    if (user && user.businessName && (user.ownerPhone || user.phone)) return 2;
    return 1;
  });

  // Step 1: Account & Shop Identity
  const [ownerName, setOwnerName] = useState(user?.fullName || '');
  const [businessName, setBusinessName] = useState(user?.businessName || '');
  const [phone, setPhone] = useState(user?.ownerPhone || user?.phone || '');
  const [city, setCity] = useState(user?.city || '');
  const [area, setArea] = useState(user?.area || '');
  const [openingHours, setOpeningHours] = useState(user?.digitalCardConfig?.openingHours || '10:00 AM - 9:00 PM (Mon - Sun)');
  const [websiteUrl, setWebsiteUrl] = useState(user?.digitalCardConfig?.website || user?.brandKit?.website || user?.externalApiUrl || '');
  const [logoUrl, setLogoUrl] = useState(user?.brandKit?.logoUrl || user?.logo || user?.digitalCardConfig?.avatarUrl || '');
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [requireOtp, setRequireOtp] = useState(false);
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [submittingStep1, setSubmittingStep1] = useState(false);

  // Step 2: Multi-Select Business Type + Top-Selling Products + Extra Offerings
  const [businessType, setBusinessType] = useState(user?.category || 'Building Materials & Hardware');
  const [customBusinessType, setCustomBusinessType] = useState('');
  const [topProducts, setTopProducts] = useState(
    Array.isArray(user?.digitalCardConfig?.products) ? user.digitalCardConfig.products : []
  );
  const [detailedOfferings, setDetailedOfferings] = useState(user?.businessDescription || '');
  const [savingStep2, setSavingStep2] = useState(false);

  // Step 3: Google Business Profile (1-Tap Places Search + Live OAuth Connect)
  const [gbpQuery, setGbpQuery] = useState('');
  const [searchingPlaces, setSearchingPlaces] = useState(false);
  const [placeResults, setPlaceResults] = useState([]);
  const [selectedPlace, setSelectedPlace] = useState(() => {
    if (user?.digitalCardConfig?.googlePlaceId || user?.digitalCardConfig?.mapsUrl) {
      return {
        name: user.businessName,
        placeId: user.digitalCardConfig.googlePlaceId || '',
        address: user.digitalCardConfig.address || '',
        rating: user.digitalCardConfig.googleRating || 0,
        userRatingCount: user.digitalCardConfig.userRatingCount || 0,
        mapsUrl: user.digitalCardConfig.mapsUrl || '',
        googleReviewUrl: user.digitalCardConfig.googleReview || ''
      };
    }
    return null;
  });
  const [connectingGbpOAuth, setConnectingGbpOAuth] = useState(false);

  // Step 4: Facebook & Instagram Linked Account + Launch
  const [isIgConnected, setIsIgConnected] = useState(Boolean(user?.instagramConfig?.accessToken));
  const [igUsername, setIgUsername] = useState(user?.instagramConfig?.username || '');
  const [fbPageName, setFbPageName] = useState(user?.instagramConfig?.pageName || '');
  const [availableFbAccounts, setAvailableFbAccounts] = useState([]);
  const [pendingFbAuthCode, setPendingFbAuthCode] = useState('');
  const [bindingFbPage, setBindingFbPage] = useState(false);

  useEffect(() => {
    api.get('/users/onboarding-config').then((res) => {
      if (res.data?.requireWhatsappOtp) setRequireOtp(true);
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if (localStorage.getItem('token')) {
      api.post('/tracking/app-event', {
        event: `onboarding_step_${step}`,
        pageUrl: '/onboarding',
        metadata: { step }
      }).catch(() => {});
    }
  }, [step]);

  useEffect(() => {
    if (user) {
      setOwnerName((prev) => prev || user.fullName || '');
      setBusinessName((prev) => prev || user.businessName || '');
      setPhone((prev) => prev || user.ownerPhone || user.phone || '');
      setCity((prev) => prev || user.city || '');
      setArea((prev) => prev || user.area || '');
      setWebsiteUrl((prev) => prev || user.digitalCardConfig?.website || user.brandKit?.website || user.externalApiUrl || '');
      setLogoUrl((prev) => prev || user.brandKit?.logoUrl || user.logo || user.digitalCardConfig?.avatarUrl || '');
      if (user.category) setBusinessType(user.category);
      if (!detailedOfferings && user.businessDescription) setDetailedOfferings(user.businessDescription);
      setIsIgConnected(Boolean(user.instagramConfig?.accessToken));
      setIgUsername(user.instagramConfig?.username || '');
      setFbPageName(user.instagramConfig?.pageName || '');
    }
  }, [user]);

  useEffect(() => {
    if (step === 3 && !gbpQuery && businessName) {
      setGbpQuery([businessName, city].filter(Boolean).join(' '));
    }
  }, [step, businessName, city]);

  const homeDestination = isRealMobileDevice() ? '/mobile' : '/dashboard';

  const handleStep1Submit = async (e) => {
    e.preventDefault();
    const cleanPhone = phone.replace(/\D/g, '').slice(-10);
    if (!ownerName.trim() || !businessName.trim() || cleanPhone.length < 10) {
      return toast.error('Kripya Owner Name, Business Name aur 10-digit Mobile Number dalein!');
    }

    setSubmittingStep1(true);
    try {
      const fullAddress = [area.trim(), city.trim()].filter(Boolean).join(', ');
      const rawSite = websiteUrl.trim();
      const normalizedWebsite = rawSite ? (/^https?:\/\//i.test(rawSite) ? rawSite : `https://${rawSite}`) : '';
      const cleanLogo = logoUrl.trim();

      // Already logged in (e.g. via Google Login or Register) -> save Shop Identity cleanly
      if (user && localStorage.getItem('token')) {
        await api.put('/users/profile', {
          fullName: ownerName.trim(),
          businessName: businessName.trim(),
          ownerPhone: cleanPhone,
          phone: cleanPhone,
          city: city.trim(),
          area: area.trim(),
          address: fullAddress,
          openingHours: openingHours.trim(),
          ...(normalizedWebsite ? { externalApiUrl: normalizedWebsite } : {}),
          ...(cleanLogo ? { logo: cleanLogo } : {}),
          brandKit: {
            ...(user.brandKit || {}),
            businessName: businessName.trim(),
            ...(cleanLogo ? { logoUrl: cleanLogo } : {}),
            ...(normalizedWebsite ? { website: normalizedWebsite } : {}),
            phone: cleanPhone,
            whatsapp: cleanPhone,
            address: fullAddress
          },
          digitalCardConfig: {
            ...(user.digitalCardConfig || {}),
            businessName: businessName.trim(),
            ownerName: ownerName.trim(),
            ...(cleanLogo ? { avatarUrl: cleanLogo } : {}),
            ...(normalizedWebsite ? { website: normalizedWebsite } : {}),
            whatsapp: cleanPhone,
            address: fullAddress,
            openingHours: openingHours.trim()
          }
        });
        await refreshUser?.().catch(() => {});
        toast.success('Step 1 complete! Ab apna Business Brain set karein 🧠');
        setStep(2);
        return;
      }

      // Brand-new logged-out user -> Quick Onboard + optional WhatsApp OTP
      let otpProofToken = '';
      if (requireOtp && !otpSent) {
        await api.post('/auth/whatsapp/send-otp', { phoneNumber: `91${cleanPhone}` });
        setOtpSent(true);
        toast.success('WhatsApp par 4-digit OTP bhej diya gaya hai!');
        setSubmittingStep1(false);
        return;
      }
      if (requireOtp && otpSent) {
        if (otpCode.trim().length < 4) {
          toast.error('4-digit OTP dalein');
          setSubmittingStep1(false);
          return;
        }
        const verifyRes = await api.post('/auth/whatsapp/verify-otp', {
          phoneNumber: `91${cleanPhone}`,
          otp: otpCode.trim()
        });
        otpProofToken = verifyRes.data?.otpToken || '';
      }

      const finalType = businessType === 'Other'
        ? (customBusinessType.trim() || 'Retail & Local Store')
        : businessType;

      const { data } = await api.post('/users/quick-onboard', {
        fullName: ownerName.trim(),
        businessName: businessName.trim(),
        phone: cleanPhone,
        city: city.trim(),
        area: area.trim(),
        address: fullAddress,
        openingHours: openingHours.trim(),
        website: normalizedWebsite,
        logoUrl: cleanLogo,
        businessCategory: finalType,
        categories: parseCategoryList(finalType),
        topProducts,
        detailedOfferings: detailedOfferings.trim(),
        otpToken: otpProofToken,
        otpVerified: Boolean(otpProofToken)
      });

      if (data?.success && data?.token) {
        await login(data.token, data.user);
        toast.success(
          data.welcomeCreditInr
            ? `🎉 Account Ready! ₹${data.welcomeCreditInr} Free Trial + 100 AI Credits mile hain.`
            : '🎉 Business account setup ho gaya!'
        );
        setStep(2);
      } else {
        toast.error(data?.message || 'Account create nahi ho paya');
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Setup failed');
    } finally {
      setSubmittingStep1(false);
    }
  };

  const handleStep2Save = async () => {
    const parsedCats = parseCategoryList(businessType);
    if (parsedCats.length === 0 && !customBusinessType.trim()) {
      return toast.error('Kam se kam 1 Business Type select karein ya "Other" me likhein!');
    }
    const finalType = businessType === 'Other'
      ? (customBusinessType.trim() || 'Retail & Local Store')
      : parsedCats.join(' • ');

    setSavingStep2(true);
    try {
      const cleanPhone = phone.replace(/\D/g, '').slice(-10);
      const productNames = (topProducts || []).map((p) => (typeof p === 'string' ? p : p?.name)).filter(Boolean);
      const composedDescription = [
        detailedOfferings.trim(),
        !detailedOfferings.trim() ? `${businessName.trim() || 'Our Store'} specializes in ${finalType}.` : '',
        productNames.length ? `Top Products: ${productNames.join(', ')}` : '',
        [area.trim(), city.trim()].filter(Boolean).join(', ')
      ].filter(Boolean).join(' • ');

      await api.put('/users/profile', {
        category: finalType,
        productCategories: [...new Set([...parsedCats, ...productNames])].slice(0, 25),
        topProducts,
        businessDescription: composedDescription,
        digitalCardConfig: {
          ...(user?.digitalCardConfig || {}),
          businessName: businessName.trim() || user?.businessName,
          tagline: finalType,
          whatsapp: cleanPhone || user?.ownerPhone,
          products: topProducts
        }
      });
      await refreshUser?.().catch(() => {});
      toast.success('🧠 Business Brain aur Top Products save ho gaye!');
      setStep(3);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Save karne me error aaya');
    } finally {
      setSavingStep2(false);
    }
  };

  const handleSearchGooglePlaces = async (e) => {
    if (e) e.preventDefault();
    const q = (gbpQuery || `${businessName} ${city}`).trim();
    if (!q) return toast.error('Apni dukaan ka naam aur shahar likhein!');
    setSearchingPlaces(true);
    try {
      const res = await api.get('/settings/google-places/search', { params: { query: q } });
      const results = res.data?.data || res.data?.results || [];
      setPlaceResults(results);
      if (results.length === 0) {
        toast('Google Maps par match nahi mila. City ya landmark add karke try karein.', { icon: '🔍' });
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Google Places search fail hua.');
    } finally {
      setSearchingPlaces(false);
    }
  };

  const handleSelectPlace = async (place) => {
    const placeId = place.placeId || place.place_id || '';
    const reviewUrl = placeId
      ? `https://search.google.com/local/writereview?placeid=${placeId}`
      : (place.googleMapsUri || '');
    const mapsUrl = place.googleMapsUri
      || (placeId ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place.name || businessName)}&query_place_id=${placeId}` : '');
    const resolvedAddress = place.address || place.formattedAddress || [area, city].filter(Boolean).join(', ');

    try {
      await api.put('/users/profile', {
        address: resolvedAddress,
        mapsUrl,
        googleReviewLink: reviewUrl,
        googlePlaceId: placeId,
        googleRating: Number(place.rating || 0),
        userRatingCount: Number(place.userRatingCount || 0)
      });
      setSelectedPlace({
        name: place.name,
        placeId,
        address: resolvedAddress,
        rating: Number(place.rating || 0),
        userRatingCount: Number(place.userRatingCount || 0),
        mapsUrl,
        googleReviewUrl: reviewUrl
      });
      setPlaceResults([]);
      toast.success(`📍 "${place.name}" Google Maps & Review Shield se link ho gaya!`);
      api.post('/gbp/auto-pilot/run-now', { workspaceId: 'main' }).catch(() => {});
      await refreshUser?.().catch(() => {});
    } catch (err) {
      toast.error(err.response?.data?.message || 'Google Profile link save fail');
    }
  };

  const handleConnectLiveGbpOAuth = async () => {
    setConnectingGbpOAuth(true);
    try {
      const redirectUri = `${window.location.origin}/google-business`;
      const res = await api.get('/gbp/auth-url', { params: { redirectUri, workspaceId: 'main' } });
      if (res.data?.url) {
        window.location.href = res.data.url;
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Google OAuth URL nahi ban paya');
      setConnectingGbpOAuth(false);
    }
  };

  const handleBindFacebookPage = async (account) => {
    setBindingFbPage(true);
    try {
      const res = await api.post('/users/settings/instagram-connect', {
        authCode: pendingFbAuthCode,
        workspaceId: 'main',
        selectedPageId: account.facebookPageId
      });
      if (res.data?.success) {
        setAvailableFbAccounts([]);
        setPendingFbAuthCode('');
        setIsIgConnected(true);
        setIgUsername(res.data?.username || account.username || '');
        setFbPageName(account.pageName || '');
        toast.success(`🎉 ${account.pageName || 'Facebook'} + @${res.data?.username || account.username || 'Instagram'} connect ho gaya!`);
        await refreshUser?.().catch(() => {});
      } else {
        toast.error(res.data?.message || 'Page connect fail');
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to bind Facebook Page');
    } finally {
      setBindingFbPage(false);
    }
  };

  const cardUrl = `/card/${user?._id || user?.id || 'me'}`;
  const selectedCatsList = parseCategoryList(businessType);

  return (
    <div className="min-h-screen bg-gradient-to-br from-[#06070d] via-[#0a0c18] to-[#050508] text-gray-100 flex flex-col items-center justify-center p-3 sm:p-6 md:p-8 font-sans relative overflow-hidden">
      {/* Subtle Ambient Glows */}
      <div className="pointer-events-none absolute -top-24 -left-24 w-80 h-80 rounded-full bg-purple-600/15 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-24 -right-24 w-80 h-80 rounded-full bg-emerald-600/15 blur-3xl" />

      <div className="w-full max-w-3xl bg-[#0e1018]/95 backdrop-blur-xl border border-gray-800/90 rounded-3xl p-5 sm:p-7 md:p-8 shadow-2xl space-y-6 relative z-10">
        {/* Top Hero Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-tr from-emerald-500/20 via-purple-600/20 to-amber-500/20 border border-emerald-500/40 p-1.5 flex items-center justify-center shrink-0">
              <img src="/logo.png" alt="DealClose AI" className="w-full h-full object-contain rounded-lg" />
            </div>
            <div>
              <span className="text-[10px] font-black uppercase tracking-wider text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 px-2.5 py-0.5 rounded-full">
                ✨ DealClose AI • 4-Step Business Launch
              </span>
              <h1 className="text-xl sm:text-2xl font-black text-white mt-1 leading-tight">
                {businessName ? `Setup: ${businessName}` : 'Apna Smart AI Business Hub Banayein'}
              </h1>
            </div>
          </div>
          <Link
            to={homeDestination}
            className="text-xs font-bold text-gray-300 hover:text-white bg-white/5 hover:bg-white/10 border border-gray-700 px-3.5 py-2 rounded-xl text-center shrink-0 transition-all"
          >
            Skip to Dashboard →
          </Link>
        </div>

        {/* Attractive 4-Step Progress Stepper */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {STEPS.map((s) => {
            const Icon = s.icon;
            const isActive = step === s.n;
            const isDone = step > s.n;
            const canClick = s.n <= step || (user && (user.ownerPhone || user.phone));
            return (
              <button
                key={s.n}
                type="button"
                disabled={!canClick}
                onClick={() => canClick && setStep(s.n)}
                className={`p-2.5 rounded-2xl border text-left transition-all flex items-center gap-2.5 ${
                  isActive
                    ? 'bg-gradient-to-br from-emerald-500/20 to-cyan-500/10 border-emerald-400 text-white shadow-lg shadow-emerald-950/50'
                    : isDone
                    ? 'bg-emerald-950/40 border-emerald-700/60 text-emerald-300 hover:border-emerald-500/60 cursor-pointer'
                    : 'bg-[#090b10] border-gray-800 text-gray-500 opacity-75'
                }`}
              >
                <div className={`w-7 h-7 rounded-xl flex items-center justify-center shrink-0 font-black text-xs ${
                  isActive ? 'bg-emerald-500 text-black' : isDone ? 'bg-emerald-500/25 text-emerald-300' : 'bg-gray-800 text-gray-400'
                }`}>
                  {isDone ? <Check size={14} strokeWidth={3} /> : <Icon size={14} />}
                </div>
                <div className="min-w-0">
                  <div className="text-[11px] font-black leading-tight truncate">{s.n}. {s.title}</div>
                  <div className="text-[9px] text-gray-400 truncate">{s.sub}</div>
                </div>
              </button>
            );
          })}
        </div>

        {/* STEP 1: SHOP & OWNER IDENTITY */}
        {step === 1 && (
          <form onSubmit={handleStep1Submit} className="space-y-4">
            {user?.email && !user.email.includes('@mobile.dealcloseai.in') && (
              <div className="p-3 rounded-2xl bg-emerald-950/30 border border-emerald-500/30 text-xs text-emerald-200 flex items-center justify-between gap-2">
                <span>✅ Signed in as <strong>{user.email}</strong> — bas apni shop ki details complete karein!</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="text-xs font-bold text-gray-300 block mb-1">Aapka Naam (Owner) *</label>
                <input
                  type="text"
                  required
                  value={ownerName}
                  onChange={(e) => setOwnerName(e.target.value)}
                  placeholder="Jaise: Ankush Agrawal"
                  className="w-full bg-[#090b10] border border-gray-800 focus:border-emerald-500 rounded-xl px-3.5 py-2.5 text-sm text-white outline-none"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-gray-300 block mb-1">Business / Dukaan Ka Naam *</label>
                <input
                  type="text"
                  required
                  value={businessName}
                  onChange={(e) => setBusinessName(e.target.value)}
                  placeholder="Jaise: Ganesh Traders Sarangarh"
                  className="w-full bg-[#090b10] border border-gray-800 focus:border-emerald-500 rounded-xl px-3.5 py-2.5 text-sm text-white outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div>
                <label className="text-xs font-bold text-gray-300 block mb-1">WhatsApp / Mobile Number *</label>
                <input
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="10-digit WhatsApp no."
                  className="w-full bg-[#090b10] border border-gray-800 focus:border-emerald-500 rounded-xl px-3.5 py-2.5 text-sm text-white outline-none"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-gray-300 block mb-1">City (Shahar) *</label>
                <input
                  type="text"
                  required
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="Jaise: Sarangarh"
                  className="w-full bg-[#090b10] border border-gray-800 focus:border-emerald-500 rounded-xl px-3.5 py-2.5 text-sm text-white outline-none"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-gray-300 block mb-1">Area / Main Market</label>
                <input
                  type="text"
                  value={area}
                  onChange={(e) => setArea(e.target.value)}
                  placeholder="Jaise: Main Road"
                  className="w-full bg-[#090b10] border border-gray-800 focus:border-emerald-500 rounded-xl px-3.5 py-2.5 text-sm text-white outline-none"
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-bold text-gray-300 block mb-1">Shop Opening Hours</label>
              <input
                type="text"
                value={openingHours}
                onChange={(e) => setOpeningHours(e.target.value)}
                placeholder="10:00 AM - 9:00 PM (Mon - Sun)"
                className="w-full bg-[#090b10] border border-gray-800 focus:border-emerald-500 rounded-xl px-3.5 py-2.5 text-sm text-white outline-none"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              <div>
                <label className="text-xs font-bold text-gray-300 block mb-1">Own Website / Catalog Link (Optional)</label>
                <input
                  type="text"
                  value={websiteUrl}
                  onChange={(e) => setWebsiteUrl(e.target.value)}
                  placeholder="https://yourshop.com"
                  className="w-full bg-[#090b10] border border-gray-800 focus:border-emerald-500 rounded-xl px-3.5 py-2.5 text-sm text-white outline-none"
                />
                <p className="text-[10px] text-gray-500 mt-1">Agar website nahi hai toh khali chhodein — DealClose aapka Free Mini Website + Digital Card khud bana dega!</p>
              </div>
              <div>
                <label className="text-xs font-bold text-gray-300 block mb-1">Shop Logo (Digital Card ke liye, Optional)</label>
                <div className="flex items-center gap-2.5">
                  {logoUrl ? (
                    <img src={logoUrl} alt="Shop Logo" className="w-10 h-10 rounded-xl object-contain bg-white p-0.5 border border-gray-700 shrink-0" />
                  ) : (
                    <div className="w-10 h-10 rounded-xl bg-[#090b10] border border-dashed border-gray-700 flex items-center justify-center text-[10px] text-gray-500 shrink-0">Logo</div>
                  )}
                  <label className="flex-1 cursor-pointer bg-[#090b10] hover:bg-[#131822] border border-gray-800 hover:border-emerald-500/50 rounded-xl px-3 py-2.5 text-xs font-bold text-emerald-300 text-center transition-colors">
                    {uploadingLogo ? 'Uploading Logo...' : (logoUrl ? '✓ Change Shop Logo' : '📤 Upload Shop Logo')}
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      disabled={uploadingLogo}
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        if (file.size > 5 * 1024 * 1024) {
                          return toast.error('Logo 5MB se chhota hona chahiye');
                        }
                        setUploadingLogo(true);
                        try {
                          const fd = new FormData();
                          fd.append('file', file);
                          const upRes = await api.post('/upload', fd, {
                            headers: { 'Content-Type': 'multipart/form-data' }
                          });
                          if (upRes.data?.url) {
                            setLogoUrl(upRes.data.url);
                            toast.success('Logo upload ho gaya! Digital Card par dikhega ✨');
                          }
                        } catch (err) {
                          toast.error('Logo upload nahi ho paya — baad me Settings se bhi daal sakte hain');
                        } finally {
                          setUploadingLogo(false);
                        }
                      }}
                    />
                  </label>
                </div>
              </div>
            </div>

            {requireOtp && otpSent && !user && (
              <div className="p-3.5 rounded-2xl bg-emerald-950/30 border border-emerald-500/40 space-y-2">
                <label className="text-xs font-bold text-emerald-300 block">WhatsApp par aaya 4-digit OTP dalein:</label>
                <input
                  type="text"
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value)}
                  placeholder="Enter OTP"
                  className="w-full bg-black border border-emerald-500/50 rounded-xl px-3.5 py-2.5 text-center font-mono text-lg tracking-widest text-white"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={submittingStep1}
              className="w-full py-3.5 bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-black font-black rounded-2xl shadow-lg flex items-center justify-center gap-2 transition-all cursor-pointer"
            >
              {submittingStep1 ? <Loader2 size={18} className="animate-spin" /> : null}
              <span>
                {submittingStep1
                  ? 'Saving Shop Details...'
                  : requireOtp && !otpSent && !user
                  ? 'Verify WhatsApp & Continue'
                  : 'Next: Select Business Types & Top Products'}
              </span>
              <ArrowRight size={18} />
            </button>
          </form>
        )}

        {/* STEP 2: BUSINESS BRAIN — MULTI-SELECT TYPES + TOP PRODUCTS + OTHER DETAILED TEXT */}
        {step === 2 && (
          <div className="space-y-4">
            <div className="bg-gradient-to-r from-amber-500/10 via-purple-500/10 to-emerald-500/10 border border-amber-500/25 rounded-2xl p-3 text-xs text-gray-200 flex items-start gap-2.5">
              <Sparkles size={16} className="text-amber-400 shrink-0 mt-0.5" />
              <div>
                <strong>1-Time Business Brain Setup:</strong> Aap ek se zyada Business Types click kar sakte hain. Jitne zyada top-selling products aur details aap yahan bharoge, poora platform (WhatsApp, IG Reels, Digital Card &amp; GBP) khud uske hisaab se chalega!
              </div>
            </div>

            <BusinessTypeTilePicker
              selectedCategory={businessType}
              customCategory={customBusinessType}
              onCategoryChange={setBusinessType}
              onCustomCategoryChange={setCustomBusinessType}
              products={topProducts}
              onProductsChange={setTopProducts}
              extraDetails={detailedOfferings}
              onExtraDetailsChange={setDetailedOfferings}
            />

            <div className="flex flex-col sm:flex-row gap-3 pt-1">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="sm:w-36 py-3 rounded-2xl border border-gray-700 text-gray-300 hover:text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <ArrowLeft size={15} /> Back
              </button>
              <button
                type="button"
                disabled={savingStep2}
                onClick={handleStep2Save}
                className="flex-1 py-3.5 bg-gradient-to-r from-amber-500 via-orange-500 to-pink-500 hover:opacity-95 text-black font-black rounded-2xl shadow-lg flex items-center justify-center gap-2 transition-all cursor-pointer"
              >
                {savingStep2 && <Loader2 size={18} className="animate-spin" />}
                <span>{savingStep2 ? 'Saving Business Brain...' : 'Save & Continue to Google Business Profile'}</span>
                <ArrowRight size={18} />
              </button>
            </div>
          </div>
        )}

        {/* STEP 3: GOOGLE BUSINESS PROFILE (1-TAP MAPS SEARCH + OAUTH) */}
        {step === 3 && (
          <div className="space-y-4">
            <div className="bg-[#0b0d14] border border-gray-800 rounded-2xl p-4 sm:p-5 space-y-4">
              <div className="flex items-start gap-3">
                <div className="w-11 h-11 rounded-2xl bg-blue-500/15 border border-blue-500/40 flex items-center justify-center text-blue-400 shrink-0">
                  <MapPin size={22} />
                </div>
                <div>
                  <h2 className="text-base font-black text-white">Apni Dukaan ko Google Maps &amp; Reviews se Jodein</h2>
                  <p className="text-xs text-gray-400 mt-0.5">
                    Naam search karein — Google Rating sync, Review Shield QR, Maps Pin aur 22-Point SEO Audit turant start ho jayega!
                  </p>
                </div>
              </div>

              <form onSubmit={handleSearchGooglePlaces} className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={gbpQuery}
                  onChange={(e) => setGbpQuery(e.target.value)}
                  placeholder="Jaise: Ganesh Traders Sarangarh"
                  className="flex-1 bg-[#06070b] border border-gray-700 focus:border-blue-500 rounded-xl px-3.5 py-2.5 text-sm text-white outline-none"
                />
                <button
                  type="submit"
                  disabled={searchingPlaces}
                  className="px-4 py-2.5 bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs rounded-xl flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
                >
                  {searchingPlaces ? <Loader2 size={15} className="animate-spin" /> : <Search size={15} />}
                  <span>Search on Google Maps</span>
                </button>
              </form>

              {placeResults.length > 0 && (
                <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                  {placeResults.map((place, idx) => (
                    <div
                      key={place.placeId || idx}
                      className="p-3 rounded-xl bg-[#121624] border border-gray-700/80 hover:border-blue-400 flex items-center justify-between gap-3 transition-all"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-sm text-white truncate">{place.name}</div>
                        <div className="text-[11px] text-gray-400 truncate">{place.address || place.formattedAddress}</div>
                        <div className="flex items-center gap-2 mt-1 text-[11px] text-amber-300 font-bold">
                          <span className="flex items-center gap-1"><Star size={12} fill="currentColor" /> {place.rating || 'New'}</span>
                          <span className="text-gray-400">({place.userRatingCount || 0} reviews)</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleSelectPlace(place)}
                        className="px-3 py-2 bg-emerald-500 hover:bg-emerald-400 text-black font-black text-xs rounded-xl shrink-0 cursor-pointer"
                      >
                        Select Shop ✓
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {selectedPlace && (
                <div className="p-3.5 rounded-2xl bg-emerald-950/35 border border-emerald-500/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-black text-emerald-300 flex items-center gap-1.5">
                      <CheckCircle2 size={15} /> Google Maps Linked!
                    </div>
                    <div className="text-sm font-bold text-white mt-0.5">{selectedPlace.name || businessName}</div>
                    <div className="text-[11px] text-gray-300">{selectedPlace.address}</div>
                    {selectedPlace.rating > 0 && (
                      <div className="text-xs text-amber-300 font-bold mt-1">
                        ⭐ {selectedPlace.rating} Rating • {selectedPlace.userRatingCount || 0} Google Reviews
                      </div>
                    )}
                  </div>
                  <Link
                    to="/google-business"
                    className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold text-white flex items-center gap-1.5 shrink-0"
                  >
                    <ExternalLink size={13} /> Review Shield Preview
                  </Link>
                </div>
              )}

              {/* Optional Live Google OAuth Connect */}
              <div className="pt-3 border-t border-gray-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="text-[11px] text-gray-400">
                  <strong className="text-gray-200">Optional:</strong> Google Account link karke AI direct GBP Posts aur Review Replies bhi bhej sakta hai.
                </div>
                <button
                  type="button"
                  disabled={connectingGbpOAuth}
                  onClick={handleConnectLiveGbpOAuth}
                  className="px-3.5 py-2 rounded-xl bg-gray-800 hover:bg-gray-700 border border-gray-600 text-xs font-bold text-white flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
                >
                  {connectingGbpOAuth && <Loader2 size={13} className="animate-spin" />}
                  <span>Connect Google Business Account</span>
                </button>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-3">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="sm:w-36 py-3 rounded-2xl border border-gray-700 text-gray-300 hover:text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <ArrowLeft size={15} /> Back
              </button>
              <button
                type="button"
                onClick={() => setStep(4)}
                className="flex-1 py-3.5 bg-gradient-to-r from-blue-500 to-indigo-500 hover:opacity-95 text-white font-black rounded-2xl shadow-lg flex items-center justify-center gap-2 transition-all cursor-pointer"
              >
                <span>{selectedPlace ? 'Next: Connect Facebook & Instagram' : 'Skip for Now & Continue'}</span>
                <ArrowRight size={18} />
              </button>
            </div>
          </div>
        )}

        {/* STEP 4: FACEBOOK & INSTAGRAM LINKED ID + LAUNCH */}
        {step === 4 && (
          <div className="space-y-4">
            <div className="bg-[#0b0d14] border border-gray-800 rounded-2xl p-4 sm:p-5 space-y-4">
              <div className="text-center space-y-1">
                <h2 className="text-lg font-black text-white">Facebook &amp; Instagram Linked ID Connect Karein</h2>
                <p className="text-xs text-gray-400">
                  Ek baar Facebook ya Instagram link hone par Auto Comment-to-DM, AI Reels Publish &amp; Lead Capture chalu ho jayega!
                </p>
              </div>

              {isIgConnected && (
                <div className="p-3.5 rounded-2xl bg-emerald-950/35 border border-emerald-500/50 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="text-xs text-emerald-200">
                    <div className="font-black text-emerald-300 flex items-center gap-1.5">
                      <CheckCircle2 size={15} /> Meta Social Connected!
                    </div>
                    <div className="mt-0.5">
                      {fbPageName ? `Facebook Page: ${fbPageName} • ` : ''}
                      Instagram: @{igUsername || 'linked'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate(homeDestination)}
                    className="px-4 py-2 bg-emerald-500 text-black font-black text-xs rounded-xl cursor-pointer shrink-0"
                  >
                    Open Workspace →
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-4 rounded-2xl bg-[#121624] border border-blue-500/30 space-y-2.5 flex flex-col justify-between">
                  <div>
                    <div className="flex items-center gap-2 text-blue-300 font-black text-sm">
                      <FacebookIcon size={18} />
                      <span>Facebook + Linked IG</span>
                    </div>
                    <p className="text-[11px] text-gray-400 mt-1">
                      Recommended: Facebook Page aur usse link Instagram Business dono ek sath connect karein (Page Picker ke sath).
                    </p>
                  </div>
                  <MetaConnectButton
                    platform="instagram"
                    variant="facebook"
                    reselectPages
                    buttonText={fbPageName ? `Switch Page (${fbPageName})` : 'Connect Facebook & IG'}
                    onSuccess={(res) => {
                      if (res?.availableAccounts?.length > 0) {
                        setAvailableFbAccounts(res.availableAccounts);
                        setPendingFbAuthCode(res.authCode || '');
                        toast.success('Apna Facebook Page & Instagram choose karein!');
                      } else {
                        setIsIgConnected(true);
                        refreshUser?.().catch(() => {});
                      }
                    }}
                  />
                </div>

                <div className="p-4 rounded-2xl bg-[#121624] border border-pink-500/30 space-y-2.5 flex flex-col justify-between">
                  <div>
                    <div className="flex items-center gap-2 text-pink-300 font-black text-sm">
                      <InstagramIcon size={18} />
                      <span>Direct Instagram Login</span>
                    </div>
                    <p className="text-[11px] text-gray-400 mt-1">
                      Agar Facebook Page link nahi hai to seedha Instagram username/password se Business Login karein.
                    </p>
                  </div>
                  <MetaConnectButton
                    platform="instagram"
                    variant="instagram"
                    returnTo="/onboarding?step=4"
                    buttonText={igUsername ? `Connected (@${igUsername})` : 'Connect with Instagram'}
                    onSuccess={() => {
                      setIsIgConnected(true);
                      refreshUser?.().catch(() => {});
                    }}
                  />
                </div>
              </div>

              {/* Multi-Page Picker when Facebook returns 1+ Pages */}
              {availableFbAccounts.length > 0 && (
                <div className="p-4 rounded-2xl bg-blue-950/30 border border-blue-500/50 space-y-2.5">
                  <div className="text-xs font-black text-blue-200">
                    👇 Apna Facebook Page / Linked Instagram Select Karein:
                  </div>
                  <div className="space-y-2 max-h-52 overflow-y-auto">
                    {availableFbAccounts.map((acc) => (
                      <button
                        key={acc.facebookPageId || acc.instagramBusinessAccountId}
                        type="button"
                        disabled={bindingFbPage}
                        onClick={() => handleBindFacebookPage(acc)}
                        className="w-full p-2.5 rounded-xl bg-[#0b0d14] hover:bg-blue-950/50 border border-gray-700 hover:border-blue-400 flex items-center justify-between gap-3 text-left transition-all cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-white truncate">{acc.pageName || 'Facebook Page'}</div>
                          <div className="text-[11px] text-pink-300 truncate">
                            {acc.username ? `@${acc.username}` : `IG ID: ${acc.instagramBusinessAccountId}`}
                          </div>
                        </div>
                        <span className="px-2.5 py-1 rounded-lg bg-blue-600 text-white text-[11px] font-bold shrink-0">
                          {bindingFbPage ? 'Linking...' : 'Select ✓'}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Ready Summary Pill */}
              <div className="p-3.5 rounded-2xl bg-[#07090f] border border-gray-800 space-y-2 text-xs">
                <div className="font-bold text-gray-300">✅ Aapka Setup Summary:</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px] text-gray-400">
                  <div>🏪 <strong>Shop:</strong> {businessName || 'Not set'} ({city || 'City pending'})</div>
                  <div>🧠 <strong>Categories:</strong> {selectedCatsList.join(', ') || businessType}</div>
                  <div>📦 <strong>Top Products:</strong> {topProducts.length} added</div>
                  <div>📍 <strong>Google Maps:</strong> {selectedPlace ? 'Linked ✓' : 'Can link later'}</div>
                </div>
                <div className="pt-1 flex flex-wrap items-center gap-2">
                  <Link
                    to={cardUrl}
                    target="_blank"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-purple-600/20 border border-purple-500/40 text-purple-200 font-bold text-[11px]"
                  >
                    <QrCode size={13} /> Preview Digital Visiting Card
                  </Link>
                  <Link
                    to="/ai-video"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500/20 border border-amber-500/40 text-amber-200 font-bold text-[11px]"
                  >
                    <Sparkles size={13} /> Create First AI Reel Video
                  </Link>
                </div>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-3">
              <button
                type="button"
                onClick={() => setStep(3)}
                className="sm:w-36 py-3 rounded-2xl border border-gray-700 text-gray-300 hover:text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <ArrowLeft size={15} /> Back
              </button>
              <button
                type="button"
                onClick={() => navigate(homeDestination)}
                className="flex-1 py-3.5 bg-gradient-to-r from-emerald-500 via-teal-500 to-cyan-500 hover:opacity-95 text-black font-black rounded-2xl shadow-lg flex items-center justify-center gap-2 transition-all cursor-pointer"
              >
                <span>Launch My DealClose AI Workspace 🚀</span>
                <ArrowRight size={18} />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
