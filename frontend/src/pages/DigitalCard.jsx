import React, { useState, useEffect, useRef } from 'react';
import { useParams, useLocation } from 'react-router-dom';
import api from '../services/api';
import { 
  Globe, MessageSquare, Clock,
  MapPin, Phone, CreditCard, ShoppingBag, ExternalLink, 
  ShieldAlert, Star, Share2, Copy,
  Download, Mail, Navigation, Play, Tag, Zap, QrCode, X, UserPlus, CheckCircle2
} from 'lucide-react';
import { normalizeSocialUrl, resolveMapsDirectionsUrl, openExternalLink } from '../utils/socialLinks';

const InstagramIcon = ({ className = 'w-5 h-5' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="2" y="2" width="20" height="20" rx="5" ry="5"></rect>
    <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"></path>
    <line x1="17.5" y1="6.5" x2="17.51" y2="6.5"></line>
  </svg>
);

const YoutubeIcon = ({ className = 'w-5 h-5' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M22.54 6.42a2.78 2.78 0 0 0-1.94-2C18.88 4 12 4 12 4s-6.88 0-8.6.46a2.78 2.78 0 0 0-1.94 2A29 29 0 0 0 1 11.75a29 29 0 0 0 .46 5.33A2.78 2.78 0 0 0 3.4 19c1.72.46 8.6.46 8.6.46s6.88 0 8.6-.46a2.78 2.78 0 0 0 1.94-2 29 29 0 0 0 .46-5.25 29 29 0 0 0-.46-5.33z"></path>
    <polygon points="9.75 15.02 15.5 11.75 9.75 8.48 9.75 15.02" fill="currentColor"></polygon>
  </svg>
);

const FacebookIcon = ({ className = 'w-5 h-5' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z"></path>
  </svg>
);

export default function DigitalCard() {
  const { userId } = useParams();
  const location = useLocation();

  // Form State for Customer Details (Name, Phone, City)
  const [formData, setFormData] = useState({ name: '', phoneNumber: '', city: '', notes: '' });
  const [submitted, setSubmitted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [cardLoading, setCardLoading] = useState(true);
  const [resolvedOwnerId, setResolvedOwnerId] = useState(userId || '');

  // Business Profile & Workspace Config
  const [cardLinks, setCardLinks] = useState(null);
  const [customLinks, setCustomLinks] = useState([]);
  const [businessName, setBusinessName] = useState('Our Business');
  const [ownerName, setOwnerName] = useState('');
  const [designation, setDesignation] = useState('');
  const [businessPhone, setBusinessPhone] = useState('');
  const [businessEmail, setBusinessEmail] = useState('');
  const [businessAddress, setBusinessAddress] = useState('');
  const [businessOpeningHours, setBusinessOpeningHours] = useState('');
  const [businessTypeBadge, setBusinessTypeBadge] = useState('');
  const [businessMapsUrl, setBusinessMapsUrl] = useState('');
  const [logoUrl, setLogoUrl] = useState('');
  const [businessTagline, setBusinessTagline] = useState('');
  const [products, setProducts] = useState([]);
  const [recentMedia, setRecentMedia] = useState([]);
  const [recentYoutubeVideos, setRecentYoutubeVideos] = useState([]);
  const [showEmbeddedMap, setShowEmbeddedMap] = useState(false);
  const [activeMiniSection, setActiveMiniSection] = useState('all');
  const [featuredVideo, setFeaturedVideo] = useState('');
  const [isPremium, setIsPremium] = useState(false);
  const [activeWsId, setActiveWsId] = useState(null);
  const [vCardSaved, setVCardSaved] = useState(false);
  const [logoError, setLogoError] = useState(false);
  const [failedMediaIds, setFailedMediaIds] = useState({});
  const [activeYtVideo, setActiveYtVideo] = useState(null);
  const [showQrModal, setShowQrModal] = useState(false);
  const leadFormRef = useRef(null);
  const reviewShieldRef = useRef(null);
  const isPreviewMode = new URLSearchParams(location.search).get('preview') === '1';
  
  // Smart Review Shield State (1-3 Stars vs 4-5 Stars)
  const [selectedRating, setSelectedRating] = useState(0);
  const [hoverRating, setHoverRating] = useState(0);
  const [feedbackMode, setFeedbackMode] = useState(null); // 'negative' (1-3) or 'positive' (4-5)
  const [complaintData, setComplaintData] = useState({ name: '', phoneNumber: '', city: '', complaint: '' });
  const [complaintSubmitted, setComplaintSubmitted] = useState(false);
  const [complaintLoading, setComplaintLoading] = useState(false);
  const [copiedMsg, setCopiedMsg] = useState('');
  const [reviewCompleted, setReviewCompleted] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);

  const formatWaDigits = (raw) => {
    const digits = String(raw || '').replace(/[^0-9]/g, '');
    if (!digits) return '';
    return digits.length === 10 ? `91${digits}` : digits;
  };

  const aiReviewTemplates = [
    { text: "Outstanding experience at [Business]! Super friendly staff, genuine pricing, and top quality. Highly recommended! ⭐⭐⭐⭐⭐" },
    { text: "Best customer service and very quick response. 100% satisfied with the quality and hospitality at [Business]. 👍" },
    { text: "Visited [Business] for the first time. Truly professional, best rates in town, and seamless service. Will visit again! 🌟" }
  ];

  // Fetch Public Visiting Card & Config + Record Page View
  useEffect(() => {
    const getCardProfile = async () => {
      setCardLoading(true);
      try {
        const queryParams = new URLSearchParams(location.search);
        const wsParam = queryParams.get('workspaceId') || queryParams.get('ws');
        setActiveWsId(wsParam);
        
        const targetLookupId = userId || 'me';
        let cardData = null;

        // 1. Try public card endpoint first (works for stranger customers tapping NFC with zero login)
        try {
          const res = await api.get(`/users/public-card/${targetLookupId}`, {
            params: { ws: wsParam }
          });
          if (res.data?.success && res.data?.card) {
            cardData = res.data.card;
          }
        } catch (pubErr) {
          console.debug("Public card lookup falling back to auth profile:", pubErr.message);
        }

        // 2. Fallback to /users/profile if public lookup returned 404 or empty
        if (!cardData) {
          try {
            const { data } = await api.get('/users/profile');
            const savedData = data.user || data.data || data;
            
            let targetWs = null;
            if (wsParam && savedData.workspaces && Array.isArray(savedData.workspaces)) {
              targetWs = savedData.workspaces.find(
                w => String(w._id) === String(wsParam) || 
                     String(w.id) === String(wsParam) || 
                     String(w.name).toLowerCase() === String(wsParam).toLowerCase()
              ) || (savedData.workspaces[parseInt(wsParam, 10)] || null);
            }

            const cleanName = targetWs ? targetWs.name.toLowerCase().replace(/\s+/g, '') : (savedData.businessName || 'business').toLowerCase().replace(/\s+/g, '');
            const cardCfg = savedData.digitalCardConfig || {};

            cardData = {
              userId: savedData._id,
              businessName: targetWs?.name || savedData.businessName || 'Our Business',
              ownerName: cardCfg.ownerName || savedData.name || '',
              designation: cardCfg.designation || (targetWs ? 'Branch Manager' : 'Business Owner'),
              tagline: cardCfg.tagline || savedData.brandKit?.category || savedData.businessDescription || 'Welcome to our official digital hub',
              phone: targetWs?.whatsappConfig?.displayPhoneNumber || targetWs?.phone || targetWs?.ownerPhone || savedData.whatsappConfig?.displayPhoneNumber || savedData.phone || savedData.ownerPhone || '',
              whatsappNumber: targetWs?.whatsappConfig?.displayPhoneNumber || targetWs?.phone || savedData.whatsappConfig?.displayPhoneNumber || savedData.phone || savedData.ownerPhone || '',
              email: targetWs?.email || savedData.email || '',
              logoUrl: targetWs?.logoUrl || targetWs?.logo || savedData.brandKit?.logoUrl || savedData.logo || cardCfg.avatarUrl || savedData.instagramConfig?.profilePictureUrl || '',
              address: targetWs?.address || cardCfg.address || savedData.brandKit?.address || '',
              mapsUrl: targetWs?.mapsUrl || cardCfg.mapsUrl || '',
              googlePlaceId: targetWs?.googlePlaceId || cardCfg.googlePlaceId || '',
              openingHours: targetWs?.openingHours || cardCfg.openingHours || '',
              upiId: targetWs?.upiId || cardCfg.upiId || '',
              socialLinks: {
                instagram: targetWs?.instagramLink || targetWs?.instagram || cardCfg.instagram || (savedData.instagramConfig?.username ? `https://instagram.com/${savedData.instagramConfig.username}` : ''),
                youtube: targetWs?.youtubeLink || cardCfg.youtube || '',
                facebook: targetWs?.facebookLink || targetWs?.facebook || cardCfg.facebook || '',
                googleReview: targetWs?.googleBusinessLink || cardCfg.googleReview || '',
                website: targetWs?.website || targetWs?.externalApiUrl || cardCfg.website || savedData.externalApiUrl || '',
                upiId: targetWs?.upiId || cardCfg.upiId || '',
                hasWaCatalog: Boolean(cardCfg.hasWaCatalog || targetWs?.hasWaCatalog)
              },
              products: Array.isArray(cardCfg.products) ? cardCfg.products : [],
              customLinks: targetWs?.customLinks || cardCfg.customLinks || [],
              recentMedia: [],
              featuredVideo: cardCfg.featuredVideo || '',
              isPremium: savedData.isPremium === true || savedData.role === 'owner' || savedData.role === 'superadmin'
            };
          } catch (profileErr) {
            console.debug("Failed profile fallback:", profileErr.message);
          }
        }

        if (cardData) {
          setResolvedOwnerId(cardData.userId || userId || '');
          setBusinessName(cardData.businessName || 'Our Business');
          setOwnerName(cardData.ownerName || '');
          setDesignation(cardData.designation || '');
          setBusinessTagline(cardData.tagline || 'Welcome to our official digital profile');
          setBusinessPhone(cardData.whatsappNumber || cardData.phone || '');
          setBusinessEmail(cardData.email || '');
          setBusinessAddress(cardData.address || '');
          setBusinessOpeningHours(cardData.openingHours || '');
          setBusinessTypeBadge(cardData.businessType || '');
          const rawLinks = cardData.socialLinks || {};
          const normalizedLinks = {
            ...rawLinks,
            instagram: normalizeSocialUrl(rawLinks.instagram, 'instagram'),
            youtube: normalizeSocialUrl(rawLinks.youtube, 'youtube'),
            facebook: normalizeSocialUrl(rawLinks.facebook, 'facebook'),
            website: rawLinks.website ? normalizeSocialUrl(rawLinks.website, 'website') : '',
            upiId: rawLinks.upiId || cardData.upiId || ''
          };
          setBusinessMapsUrl(resolveMapsDirectionsUrl({
            mapsUrl: cardData.mapsUrl,
            googlePlaceId: cardData.googlePlaceId,
            businessName: cardData.businessName,
            address: cardData.address
          }));
          setLogoUrl(cardData.logoUrl || '');
          setLogoError(false);
          setCardLinks(normalizedLinks);
          setCustomLinks(cardData.customLinks || []);
          setProducts(cardData.products || []);
          setRecentMedia(cardData.recentMedia || []);
          setRecentYoutubeVideos(cardData.recentYoutubeVideos || []);
          setFeaturedVideo(cardData.featuredVideo || '');
          setIsPremium(cardData.isPremium === true);

          // 🚀 Real-Time Hub View Tracking (skip owner preview mode)
          const trackingTargetId = cardData.userId || userId;
          if (trackingTargetId && !isPreviewMode) {
            api.post('/tracking/view-card', {
              userId: trackingTargetId,
              workspaceId: wsParam || 'main',
              referrer: document.referrer || ''
            }).catch(() => {});
          }
        }

      } catch (err) { 
        console.error("Error loading digital card profile:", err); 
      } finally {
        setCardLoading(false);
      }
    };
    getCardProfile();
  }, [location.search, userId]);

  // 🚀 1-Tap Save Contact to Phonebook (Native Android Intent in APK, Direct iOS Data URI, or .vcf Download on Web)
  const handleSaveContactToPhone = () => {
    try {
      const formattedName = ownerName ? `${ownerName} (${businessName})` : businessName;
      const cleanPhone = (businessPhone || '').replace(/[^0-9+]/g, '');
      const websiteUrl = cardLinks?.website || '';
      const miniSiteUrl = window.location.href;

      // 1. Inside DealClose Android APK -> directly opens Phone's Native "Save Contact" screen!
      if (typeof window !== 'undefined' && typeof window.AndroidBridge?.saveContactToPhone === 'function') {
        window.AndroidBridge.saveContactToPhone(
          formattedName,
          cleanPhone,
          businessEmail || '',
          businessName || '',
          businessTagline || '',
          miniSiteUrl
        );
        setVCardSaved(true);
        setTimeout(() => setVCardSaved(false), 6000);
        return;
      }

      const vCardLines = [
        'BEGIN:VCARD',
        'VERSION:3.0',
        `FN:${formattedName}`,
        `ORG:${businessName}`,
        designation ? `TITLE:${designation}` : '',
        cleanPhone ? `TEL;TYPE=CELL,VOICE:${cleanPhone}` : '',
        cleanPhone ? `TEL;TYPE=WORK,VOICE:${cleanPhone}` : '',
        businessEmail ? `EMAIL;TYPE=WORK,INTERNET:${businessEmail}` : '',
        businessAddress ? `ADR;TYPE=WORK:;;${businessAddress.replace(/,/g, ';')};;;;` : '',
        `URL;TYPE=MiniWebsite:${miniSiteUrl}`,
        websiteUrl && websiteUrl !== miniSiteUrl ? `URL;TYPE=Website:${websiteUrl}` : '',
        cardLinks?.instagram ? `URL;TYPE=Instagram:${cardLinks.instagram}` : '',
        cardLinks?.youtube ? `URL;TYPE=YouTube:${cardLinks.youtube}` : '',
        cardLinks?.facebook ? `URL;TYPE=Facebook:${cardLinks.facebook}` : '',
        businessMapsUrl ? `URL;TYPE=Location:${businessMapsUrl}` : '',
        `NOTE:Mini Website: ${miniSiteUrl} | ${businessTagline}`,
        'END:VCARD'
      ].filter(Boolean).join('\r\n');

      // 2. iOS Safari opens Contact card directly from data:text/vcard URI
      const isIOS = typeof navigator !== 'undefined' && /iPad|iPhone|iPod/i.test(navigator.userAgent || '');
      if (isIOS) {
        window.location.href = `data:text/vcard;charset=utf-8,${encodeURIComponent(vCardLines)}`;
        setVCardSaved(true);
        setTimeout(() => setVCardSaved(false), 6000);
        return;
      }

      const targetId = resolvedOwnerId || (userId && userId !== 'me' ? userId : '');
      if (targetId) {
        const baseApi = (api.defaults?.baseURL || '/api').replace(/\/$/, '');
        const params = new URLSearchParams();
        if (activeWsId) params.set('ws', activeWsId);
        params.set('cardUrl', miniSiteUrl);
        const downloadHref = `${baseApi}/users/public-card/${encodeURIComponent(targetId)}/vcard?${params.toString()}`;
        const a = document.createElement('a');
        a.href = downloadHref;
        a.rel = 'noopener noreferrer';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);

        setVCardSaved(true);
        setTimeout(() => setVCardSaved(false), 6000);
        return;
      }

      const blob = new Blob([vCardLines], { type: 'text/vcard;charset=utf-8;' });
      const downloadUrl = window.URL.createObjectURL(blob);
      const tempLink = document.createElement('a');
      tempLink.href = downloadUrl;
      const fileSafeName = (businessName || 'Business_Card').replace(/[^a-zA-Z0-9]/g, '_');
      tempLink.setAttribute('download', `${fileSafeName}.vcf`);
      document.body.appendChild(tempLink);
      tempLink.click();
      document.body.removeChild(tempLink);
      window.URL.revokeObjectURL(downloadUrl);

      setVCardSaved(true);
      setTimeout(() => setVCardSaved(false), 6000);
    } catch (err) {
      console.error("vCard Save Error:", err);
      alert('Could not download contact file. Please save manually.');
    }
  };

  // 🚀 Track Link Click on Server & CRM Lead Capture + route external apps cleanly inside APK
  const handleLinkClick = async (link, e) => {
    try {
      api.post('/tracking/click-link', {
        userId: userId || 'active-user',
        workspaceId: activeWsId || 'main',
        linkId: link.id || link._id,
        linkTitle: link.title,
        linkUrl: link.url
      }).catch(err => console.debug('Click track skipped:', err));
    } catch (err) {}
    if (e && link?.url && /^https?:\/\//i.test(link.url)) {
      openExternalLink(link.url, e);
    }
  };

  // Helper to render icon by name
  const renderLinkIcon = (iconName) => {
    const icon = (iconName || '').toLowerCase();
    switch (icon) {
      case 'whatsapp': return <MessageSquare className="w-5 h-5 text-emerald-400" />;
      case 'instagram': return <InstagramIcon className="w-5 h-5 text-pink-400" />;
      case 'youtube': return <YoutubeIcon className="w-5 h-5 text-red-500" />;
      case 'facebook': return <FacebookIcon className="w-5 h-5 text-blue-500" />;
      case 'upi':
      case 'payment': return <CreditCard className="w-5 h-5 text-teal-400" />;
      case 'catalog':
      case 'shop': return <ShoppingBag className="w-5 h-5 text-amber-400" />;
      case 'review':
      case 'google': return <Star className="w-5 h-5 text-yellow-400 fill-yellow-400" />;
      case 'location':
      case 'map': return <MapPin className="w-5 h-5 text-red-400" />;
      case 'phone':
      case 'call': return <Phone className="w-5 h-5 text-green-400" />;
      default: return <Globe className="w-5 h-5 text-blue-400" />;
    }
  };

  // Enforce Free Tier (Max 3 links) vs Paid Tier (Unlimited)
  const visibleCustomLinks = React.useMemo(() => {
    const active = (customLinks || []).filter(l => l.isActive !== false);
    if (!isPremium) {
      return active.slice(0, 3);
    }
    return active;
  }, [customLinks, isPremium]);

  // Handle Star Click (Review Gating Filter Logic)
  const handleSelectRating = (stars) => {
    setSelectedRating(stars);
    setReviewCompleted(false);
    setCopiedMsg('');
    if (stars <= 3) {
      setFeedbackMode('negative');
    } else {
      setFeedbackMode('positive');
    }
  };

  // 1-Tap Copy AI Template & Synchronous Google Maps Open (Avoids mobile popup block)
  const handleCopyAndRedirect = (text) => {
    try {
      if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(text).catch(() => {});
      }
    } catch (_) {}

    const rawReviewUrl = (cardLinks?.googleReview || '').trim();
    const hasValidReviewUrl = rawReviewUrl && !rawReviewUrl.endsWith('-review');

    if (hasValidReviewUrl) {
      openExternalLink(rawReviewUrl);
      setCopiedMsg('✅ Review text copy ho gaya! Nayi tab me Google Review box me long-press karke Paste & Post karein.');
      setReviewCompleted(true);
    } else {
      setCopiedMsg('✅ Review text copy ho gaya! (Note: Business ne abhi apna Google Review link add nahi kiya hai — Settings → Google Review Link add karne par seedha Google Maps khul jayega.)');
      setReviewCompleted(true);
    }
  };

  // Submit Private Complaint (Negative Feedback Shield -> Public Card Lead Capture)
  const handleComplaintSubmit = async (e) => {
    e.preventDefault();
    setComplaintLoading(true);
    try {
      const targetId = resolvedOwnerId || userId || 'me';
      await api.post(`/users/public-card/${encodeURIComponent(targetId)}/lead`, {
        name: complaintData.name || 'Anonymous Guest',
        phoneNumber: complaintData.phoneNumber,
        city: complaintData.city || '',
        notes: `[⚠️ RATING: ${selectedRating}/5 STARS] Complaint / Feedback: ${complaintData.complaint}`,
        source: 'QR Review Shield (Private Complaint)',
        status: 'complaint_shield',
        workspaceId: activeWsId || 'main'
      });
      setComplaintSubmitted(true);
      setReviewCompleted(true);
    } catch (err) {
      console.error("Complaint Submit Error:", err);
      alert(err?.response?.data?.message || 'Complaint save nahi ho paayi. Please valid 10-digit WhatsApp number daalein.');
    } finally {
      setComplaintLoading(false);
    }
  };

  // Submit Customer Details (Public Lead Capture — No Login Required)
  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      const targetId = resolvedOwnerId || userId || 'me';
      await api.post(`/users/public-card/${encodeURIComponent(targetId)}/lead`, {
        name: formData.name,
        phoneNumber: formData.phoneNumber,
        city: formData.city,
        notes: formData.notes,
        source: 'NFC Tap / Smart Visiting Card',
        status: 'new',
        workspaceId: activeWsId || 'main'
      });
      setSubmitted(true);
    } catch (error) {
      console.error("Form Submit Error:", error);
      alert(error?.response?.data?.message || 'Something went wrong. Please valid Name aur Phone Number check karein.');
    } finally {
      setLoading(false);
    }
  };

  // Share Card on WhatsApp
  const handleShareOnWhatsApp = () => {
    const currentUrl = window.location.href;
    const shareText = `Connect with *${businessName}*! Check our Smart NFC Visiting Card, 5-Star Reviews, & Location here:\n👉 ${currentUrl}`;
    openExternalLink(`https://api.whatsapp.com/send?text=${encodeURIComponent(shareText)}`);
  };

  // Copy Card Link
  const handleCopyCardLink = () => {
    navigator.clipboard.writeText(window.location.href);
    setShareCopied(true);
    setTimeout(() => setShareCopied(false), 2500);
  };

  const businessInitials = (businessName || 'DC')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('') || 'DC';

  const quickActions = [
    businessPhone && {
      key: 'call',
      label: 'Call',
      href: `tel:${businessPhone.replace(/[^0-9+]/g, '')}`,
      icon: <Phone className="w-4 h-4" />,
      tone: 'text-emerald-400 bg-emerald-500/15 border-emerald-500/25 hover:border-emerald-400/60',
    },
    businessPhone && {
      key: 'whatsapp',
      label: `WhatsApp (${String(businessPhone).slice(-10)})`,
      href: `https://wa.me/${formatWaDigits(businessPhone)}?text=${encodeURIComponent(`Hello ${businessName}! I visited your smart digital card and would like to connect.`)}`,
      external: true,
      icon: <MessageSquare className="w-4 h-4" />,
      tone: 'text-green-400 bg-green-500/15 border-green-500/25 hover:border-green-400/60',
    },
    businessMapsUrl && {
      key: 'map',
      label: 'Location',
      href: businessMapsUrl,
      external: true,
      icon: <Navigation className="w-4 h-4" />,
      tone: 'text-sky-400 bg-sky-500/15 border-sky-500/25 hover:border-sky-400/60',
    },
    businessEmail && {
      key: 'email',
      label: 'Email',
      href: `mailto:${businessEmail}`,
      icon: <Mail className="w-4 h-4" />,
      tone: 'text-purple-400 bg-purple-500/15 border-purple-500/25 hover:border-purple-400/60',
    },
  ].filter(Boolean);

  if (cardLoading) {
    return (
      <div className="min-h-screen bg-[#05060a] text-white flex flex-col items-center py-4 sm:py-8 px-3 sm:px-4 font-sans">
        <div className="w-full max-w-md bg-[#0c0d13] border border-white/10 rounded-[32px] overflow-hidden shadow-2xl animate-pulse">
          <div className="h-32 bg-gradient-to-br from-emerald-900/40 via-[#101827] to-amber-900/30 border-b border-white/10" />
          <div className="px-6 pb-8 flex flex-col items-center">
            <div className="-mt-12 w-24 h-24 rounded-3xl bg-[#181b26] border-2 border-white/15" />
            <div className="h-6 w-44 bg-white/10 rounded-lg mt-4" />
            <div className="h-3 w-56 bg-white/5 rounded mt-2" />
            <div className="grid grid-cols-5 gap-2 w-full mt-6">
              <div className="col-span-3 h-11 bg-white/15 rounded-2xl" />
              <div className="col-span-2 h-11 bg-white/10 rounded-2xl" />
            </div>
            <div className="grid grid-cols-4 gap-2 w-full mt-3">
              {[1, 2, 3, 4].map((i) => <div key={i} className="h-14 bg-white/5 rounded-2xl" />)}
            </div>
            <div className="h-28 w-full bg-white/5 rounded-2xl mt-5" />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#05060a] text-white flex flex-col items-center py-4 sm:py-8 px-3 sm:px-4 font-sans selection:bg-emerald-500/30">
      {isPreviewMode && (
        <div className="w-full max-w-md mb-3 px-4 py-2 rounded-2xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-[11px] font-bold text-center">
          👁️ Customer Live Preview — Aapka Digital Visiting Card / Mini Website customer ko aisa dikhega
        </div>
      )}
      <div className="w-full max-w-md bg-[#0c0d13] border border-white/10 rounded-[32px] shadow-[0_25px_70px_rgba(0,0,0,0.85)] relative overflow-hidden">

        {/* ─────────────────────────────────────────────────────────────
            MODERN NFC COVER BANNER + FLOATING LOGO HERO (Popl / Blinq Style)
        ───────────────────────────────────────────────────────────── */}
        <div className="relative h-32 bg-gradient-to-br from-emerald-900/70 via-[#101827] to-amber-900/50 border-b border-white/10 overflow-hidden">
          <div className="absolute -top-12 -right-10 w-44 h-44 bg-emerald-400/20 rounded-full blur-3xl pointer-events-none" />
          <div className="absolute -bottom-10 -left-8 w-40 h-40 bg-amber-400/20 rounded-full blur-3xl pointer-events-none" />
          <div className="relative z-10 flex items-center justify-between px-4 pt-3.5">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/50 backdrop-blur-md border border-white/15 text-emerald-300 text-[10px] font-bold tracking-wide">
              <Zap className="w-3 h-3 text-amber-400" />
              <span>NFC Mini Website</span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowQrModal(true)}
                className="w-8 h-8 rounded-full bg-black/50 backdrop-blur-md border border-white/15 text-white flex items-center justify-center hover:bg-white/15 transition-colors cursor-pointer"
                title="Show QR Code"
              >
                <QrCode className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleCopyCardLink}
                className="w-8 h-8 rounded-full bg-black/50 backdrop-blur-md border border-white/15 text-white flex items-center justify-center hover:bg-white/15 transition-colors cursor-pointer"
                title="Copy Mini Website Link"
              >
                {shareCopied ? <CheckCircle2 className="w-4 h-4 text-emerald-400" /> : <Share2 className="w-4 h-4" />}
              </button>
            </div>
          </div>
        </div>

        <div className="px-5 sm:px-6 pb-7 space-y-5">
          {/* Overlapping Crisp Logo Avatar */}
          <div className="relative -mt-12 flex flex-col items-center text-center">
            <div className="relative w-24 h-24 rounded-3xl bg-gradient-to-tr from-emerald-400 via-teal-400 to-amber-400 p-[2.5px] shadow-2xl">
              <div className="w-full h-full rounded-[22px] bg-white flex items-center justify-center overflow-hidden">
                {logoUrl && !logoError ? (
                  <img
                    src={logoUrl}
                    alt={businessName}
                    onError={() => setLogoError(true)}
                    className="w-full h-full object-contain p-1"
                  />
                ) : (
                  <div className="w-full h-full bg-gradient-to-br from-[#131722] to-[#1e2638] flex items-center justify-center text-2xl font-black text-emerald-400 tracking-wider">
                    {businessInitials}
                  </div>
                )}
              </div>
              <div className="absolute -bottom-1 -right-1 w-6 h-6 bg-emerald-500 text-black rounded-full border-2 border-[#0c0d13] flex items-center justify-center text-[11px] font-black shadow" title="Verified Business">
                ✓
              </div>
            </div>

            <h1 className="text-2xl font-black tracking-tight text-white mt-3">{businessName}</h1>
            {ownerName && (
              <p className="text-xs font-semibold text-gray-300 mt-0.5">
                {ownerName} {designation && <span className="text-emerald-400">• {designation}</span>}
              </p>
            )}
            <p className="text-xs text-gray-400 mt-1.5 max-w-xs leading-relaxed">
              {businessTagline}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-1.5 mt-2.5">
              {businessTypeBadge && (
                <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-white/5 border border-white/10 text-gray-300">
                  {businessTypeBadge}
                </span>
              )}
              {businessOpeningHours && (
                <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-emerald-300">
                  <Clock className="w-3 h-3" /> {businessOpeningHours}
                </span>
              )}
            </div>
          </div>

          {/* ─────────────────────────────────────────────────────────────
              PRIMARY CONVERSION ZONE: SAVE CONTACT + EXCHANGE INFO + QUICK ACTIONS
          ───────────────────────────────────────────────────────────── */}
          <div className="space-y-2.5">
            <div className="grid grid-cols-5 gap-2">
              <button
                type="button"
                onClick={handleSaveContactToPhone}
                className="col-span-3 py-3.5 px-3 bg-white hover:bg-gray-100 text-black font-black text-xs sm:text-sm rounded-2xl flex items-center justify-center gap-2 shadow-xl transition-all active:scale-98 cursor-pointer"
              >
                <Download className="w-4 h-4 stroke-[2.5]" />
                <span>Save Contact</span>
              </button>
              <button
                type="button"
                onClick={() => leadFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
                className="col-span-2 py-3.5 px-3 bg-[#171923] hover:bg-[#1f2230] border border-white/15 text-white font-bold text-xs rounded-2xl flex items-center justify-center gap-1.5 transition-all active:scale-98 cursor-pointer"
              >
                <UserPlus className="w-4 h-4 text-emerald-400" />
                <span>Connect</span>
              </button>
            </div>
            {vCardSaved && (
              <div className="p-2.5 rounded-xl bg-emerald-950/70 border border-emerald-500/40 text-[11px] text-center text-emerald-300 font-bold leading-relaxed">
                ✓ Contact file (.vcf) downloaded — Phone, Mini Website, Instagram, YouTube &amp; Maps links include ho gaye hain! Notification / Downloads se tap karke Contacts me Save karein.
              </div>
            )}

            {quickActions.length > 0 && (
              <div className={`grid gap-2 pt-1 ${quickActions.length === 4 ? 'grid-cols-4' : quickActions.length === 3 ? 'grid-cols-3' : 'grid-cols-2'}`}>
                {quickActions.map((act) => (
                  <a
                    key={act.key}
                    href={act.href}
                    target={act.external ? '_blank' : undefined}
                    rel={act.external ? 'noreferrer' : undefined}
                    onClick={(e) => {
                      if (window.AndroidBridge?.openInExternalBrowser && (act.key === 'whatsapp' || act.key === 'map')) {
                        e.preventDefault();
                        window.AndroidBridge.openInExternalBrowser(act.href);
                      }
                    }}
                    className={`flex flex-col items-center justify-center py-2.5 px-2 bg-[#14161f] border rounded-2xl transition-all active:scale-95 ${act.tone}`}
                  >
                    <div className="mb-1">{act.icon}</div>
                    <span className="text-[10px] font-bold text-gray-200 text-center leading-tight">{act.label}</span>
                  </a>
                ))}
              </div>
            )}
          </div>

          {/* Mini Website Section Navigation Pills */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar text-[11px] font-bold">
            {[
              { id: 'all', label: '✨ Full Mini Site' },
              { id: 'media', label: '📸 IG & YouTube' },
              { id: 'location', label: '📍 Shop & Google' },
              { id: 'catalog', label: '🛍️ Catalog' }
            ].map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveMiniSection(tab.id)}
                className={`px-3 py-1.5 rounded-full whitespace-nowrap transition-all border cursor-pointer ${
                  activeMiniSection === tab.id
                    ? 'bg-emerald-500 text-black border-emerald-400 shadow'
                    : 'bg-[#14161f] text-gray-300 border-white/10 hover:border-white/25'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

        {/* ─────────────────────────────────────────────────────────────
            🛍️ WHAT WE SELL / FEATURED PRODUCTS & WHATSAPP CATALOG
        ───────────────────────────────────────────────────────────── */}
        {(activeMiniSection === 'all' || activeMiniSection === 'catalog') && (products && products.length > 0 ? (
          <div className="space-y-3 pt-1">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-extrabold text-amber-400 uppercase tracking-wider flex items-center gap-1.5">
                <ShoppingBag className="w-3.5 h-3.5" /> What We Sell / Services
              </span>
              <span className="text-[10px] text-gray-400">{products.length} Products</span>
            </div>

            <div className="grid grid-cols-1 gap-2.5">
              {products.map((item, idx) => (
                <div 
                  key={idx}
                  className="p-3 bg-gradient-to-r from-[#12121a] to-[#171722] border border-gray-800/80 hover:border-amber-500/40 rounded-2xl flex items-center justify-between gap-3 shadow-md group transition-all"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-12 h-12 rounded-xl bg-black/60 border border-gray-800 overflow-hidden flex items-center justify-center shrink-0">
                      {item.image ? (
                        <img src={item.image} alt={item.name} className="w-full h-full object-cover" />
                      ) : (
                        <Tag className="w-5 h-5 text-amber-400" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white group-hover:text-amber-300 transition-colors truncate">
                        {item.name || item.title}
                      </div>
                      {item.description && (
                        <p className="text-[10px] text-gray-400 line-clamp-1 mt-0.5">
                          {item.description}
                        </p>
                      )}
                      {item.price && (
                        <span className="inline-block text-[11px] font-black text-emerald-400 mt-0.5">
                          {item.price}
                        </span>
                      )}
                    </div>
                  </div>

                  {businessPhone && (
                    <a
                      href={`https://wa.me/${formatWaDigits(businessPhone)}?text=${encodeURIComponent(`Hi ${businessName}! I am interested in "${item.name || item.title}" (${item.price || ''}) from your digital card.`)}`}
                      target="_blank"
                      rel="noreferrer"
                      onClick={(e) => openExternalLink(`https://wa.me/${formatWaDigits(businessPhone)}?text=${encodeURIComponent(`Hi ${businessName}! I am interested in "${item.name || item.title}" (${item.price || ''}) from your digital card.`)}`, e)}
                      className="px-3 py-1.5 bg-emerald-600/20 hover:bg-emerald-600 text-emerald-400 hover:text-white border border-emerald-500/30 rounded-xl text-[10px] font-bold flex items-center gap-1 shrink-0 transition-all active:scale-95"
                    >
                      <span>Inquire 💬</span>
                    </a>
                  )}
                </div>
              ))}
            </div>

            {businessPhone && (() => {
              const catalogUrl = cardLinks?.hasWaCatalog
                ? `https://wa.me/c/${formatWaDigits(businessPhone)}`
                : `https://wa.me/${formatWaDigits(businessPhone)}?text=${encodeURIComponent(`Namaste ${businessName}! Mujhe aapka product catalog aur price list WhatsApp par chahiye.`)}`;
              return (
                <a
                  href={catalogUrl}
                  target="_blank"
                  rel="noreferrer"
                  onClick={(e) => openExternalLink(catalogUrl, e)}
                  className="w-full py-2.5 px-3 bg-[#122e1b]/80 hover:bg-[#163821] border border-emerald-500/40 text-emerald-300 rounded-xl text-xs font-bold flex items-center justify-center gap-2 shadow-sm transition-all"
                >
                  <ShoppingBag className="w-4 h-4 text-emerald-400" />
                  <span>{cardLinks?.hasWaCatalog ? 'Open Full Catalog on WhatsApp ↗' : 'Ask Full Price List on WhatsApp ↗'}</span>
                </a>
              );
            })()}
          </div>
        ) : businessPhone ? (() => {
          const waCatalogFallbackUrl = cardLinks?.hasWaCatalog
            ? `https://wa.me/c/${formatWaDigits(businessPhone)}`
            : `https://wa.me/${formatWaDigits(businessPhone)}?text=${encodeURIComponent(`Namaste ${businessName}! Please apna product catalog aur price list WhatsApp par bhejein.`)}`;
          return (
            <div className="pt-1">
              <a
                href={waCatalogFallbackUrl}
                target="_blank"
                rel="noreferrer"
                onClick={(e) => openExternalLink(waCatalogFallbackUrl, e)}
                className="w-full p-3.5 bg-gradient-to-r from-emerald-950/40 to-[#122e1b] hover:from-emerald-950/70 hover:to-[#163821] border border-emerald-500/40 rounded-2xl flex items-center justify-between group transition-all shadow-md"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center">
                    <ShoppingBag className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="text-xs font-bold text-white group-hover:text-emerald-300">
                      {cardLinks?.hasWaCatalog ? 'Browse WhatsApp Business Catalog' : 'Get Catalog & Price List on WhatsApp'}
                    </div>
                    <span className="text-[10px] text-gray-400">
                      {cardLinks?.hasWaCatalog ? 'View all items & pricing directly on WhatsApp' : 'Chat directly on WhatsApp for products & pricing'}
                    </span>
                  </div>
                </div>
                <ExternalLink className="w-4 h-4 text-emerald-400" />
              </a>
            </div>
          );
        })() : null)}

        {/* ─────────────────────────────────────────────────────────────
            🎥 SCROLLABLE INSTAGRAM REELS & YOUTUBE VIDEOS SHOWCASE
        ───────────────────────────────────────────────────────────── */}
        {(activeMiniSection === 'all' || activeMiniSection === 'media') && (
          <div className="space-y-4 pt-1">
            {(recentMedia && recentMedia.length > 0) || cardLinks?.instagram ? (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-extrabold text-pink-400 uppercase tracking-wider flex items-center gap-1.5">
                    <InstagramIcon className="w-3.5 h-3.5" /> Latest Instagram Posts &amp; Reels
                  </span>
                  {cardLinks?.instagram && (
                    <a
                      href={cardLinks.instagram}
                      target="_blank"
                      rel="noreferrer"
                      onClick={(e) => openExternalLink(cardLinks.instagram, e)}
                      className="text-[10px] text-pink-400 hover:underline font-bold"
                    >
                      Open IG ↗
                    </a>
                  )}
                </div>

                {recentMedia && recentMedia.length > 0 ? (
                  <div className="flex gap-2.5 overflow-x-auto snap-x snap-mandatory pb-2">
                    {recentMedia.slice(0, 8).map((post, idx) => (
                      <a
                        key={post.id || idx}
                        href={post.permalink || cardLinks?.instagram || '#'}
                        target="_blank"
                        rel="noreferrer"
                        onClick={(e) => openExternalLink(post.permalink || cardLinks?.instagram, e)}
                        className="w-36 shrink-0 snap-start rounded-2xl overflow-hidden bg-[#12121a] border border-gray-800 hover:border-pink-500/60 group shadow-md flex flex-col"
                      >
                        <div className="relative h-40 w-full bg-gray-900 overflow-hidden">
                          {post.mediaUrl && !failedMediaIds[post.id || idx] ? (
                            <img
                              src={post.mediaUrl}
                              alt={post.caption || 'Instagram post'}
                              onError={() => setFailedMediaIds(prev => ({ ...prev, [post.id || idx]: true }))}
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                            />
                          ) : (
                            <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-pink-950/60 to-purple-950/60 text-pink-300 text-xs font-bold gap-1 p-2 text-center">
                              <InstagramIcon className="w-6 h-6" />
                              <span>View on IG</span>
                            </div>
                          )}
                          {post.mediaType === 'video' && (
                            <div className="absolute top-2 right-2 w-6 h-6 rounded-full bg-black/75 flex items-center justify-center text-white">
                              <Play className="w-3 h-3 fill-white text-white ml-0.5" />
                            </div>
                          )}
                        </div>
                        <div className="p-2 text-[10px] text-gray-300 line-clamp-2 leading-snug">
                          {post.caption || 'View post on Instagram ↗'}
                        </div>
                      </a>
                    ))}
                  </div>
                ) : (
                  <a
                    href={cardLinks?.instagram}
                    target="_blank"
                    rel="noreferrer"
                    onClick={(e) => openExternalLink(cardLinks?.instagram, e)}
                    className="p-3 bg-gradient-to-r from-pink-950/30 to-purple-950/30 border border-pink-500/30 rounded-2xl flex items-center justify-between text-xs hover:border-pink-400"
                  >
                    <span className="text-pink-200 font-bold">📸 View Latest Reels &amp; Updates on Instagram</span>
                    <ExternalLink className="w-4 h-4 text-pink-400" />
                  </a>
                )}
              </div>
            ) : null}

            {(recentYoutubeVideos && recentYoutubeVideos.length > 0) || cardLinks?.youtube ? (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-extrabold text-red-400 uppercase tracking-wider flex items-center gap-1.5">
                    <YoutubeIcon className="w-3.5 h-3.5" /> Latest YouTube Videos
                  </span>
                  {cardLinks?.youtube && (
                    <a
                      href={cardLinks.youtube}
                      target="_blank"
                      rel="noreferrer"
                      onClick={(e) => openExternalLink(cardLinks.youtube, e)}
                      className="text-[10px] text-red-400 hover:underline font-bold"
                    >
                      Channel ↗
                    </a>
                  )}
                </div>

                {recentYoutubeVideos && recentYoutubeVideos.length > 0 ? (
                  <div className="flex gap-2.5 overflow-x-auto snap-x snap-mandatory pb-2">
                    {recentYoutubeVideos.slice(0, 8).map((vid, idx) => (
                      <button
                        key={vid.id || idx}
                        type="button"
                        onClick={() => setActiveYtVideo(vid)}
                        className="w-52 shrink-0 snap-start rounded-2xl overflow-hidden bg-[#12121a] border border-gray-800 hover:border-red-500/60 group shadow-md flex flex-col text-left cursor-pointer"
                      >
                        <div className="relative h-28 w-full bg-gray-900 overflow-hidden">
                          <img
                            src={vid.thumbnailUrl}
                            alt={vid.title || 'YouTube Video'}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                          />
                          <div className="absolute inset-0 bg-black/25 flex items-center justify-center">
                            <div className="w-9 h-9 rounded-full bg-red-600/95 flex items-center justify-center text-white shadow-lg group-hover:scale-110 transition-transform">
                              <Play className="w-4 h-4 fill-white text-white ml-0.5" />
                            </div>
                          </div>
                        </div>
                        <div className="p-2 text-[10px] font-bold text-gray-200 line-clamp-2 leading-snug">
                          {vid.title || 'Watch Video'}
                        </div>
                      </button>
                    ))}
                  </div>
                ) : (
                  <a
                    href={cardLinks?.youtube}
                    target="_blank"
                    rel="noreferrer"
                    onClick={(e) => openExternalLink(cardLinks?.youtube, e)}
                    className="p-3 bg-gradient-to-r from-red-950/30 to-gray-900 border border-red-500/30 rounded-2xl flex items-center justify-between text-xs hover:border-red-400"
                  >
                    <span className="text-red-200 font-bold">▶️ Watch Our Latest Videos on YouTube</span>
                    <ExternalLink className="w-4 h-4 text-red-400" />
                  </a>
                )}
              </div>
            ) : null}
          </div>
        )}

        {/* ─────────────────────────────────────────────────────────────
            📍 SHOP LOCATION, MAP & GOOGLE BUSINESS PROFILE
        ───────────────────────────────────────────────────────────── */}
        {(activeMiniSection === 'all' || activeMiniSection === 'location') && (businessAddress || businessOpeningHours || businessMapsUrl || cardLinks?.googleReview) && (
          <div className="p-4 bg-gradient-to-r from-blue-950/30 to-purple-950/20 border border-blue-500/30 rounded-2xl space-y-2.5 shadow-md">
            {businessAddress && (
              <div className="flex items-start gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-blue-500/20 text-blue-400 flex items-center justify-center shrink-0 mt-0.5">
                  <MapPin className="w-4 h-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-blue-400 block">
                    Shop / Office Location
                  </span>
                  <p className="text-xs text-gray-200 font-medium leading-relaxed mt-0.5">
                    {businessAddress}
                  </p>
                </div>
              </div>
            )}

            {businessOpeningHours && (
              <div className="flex items-start gap-2.5 pt-1 border-t border-blue-500/15">
                <div className="w-8 h-8 rounded-xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center shrink-0 mt-0.5">
                  <Clock className="w-4 h-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-400 block">
                    Opening Hours / Timings
                  </span>
                  <p className="text-xs text-gray-200 font-medium leading-relaxed mt-0.5">
                    {businessOpeningHours}
                  </p>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-2 pt-1">
              {businessMapsUrl && (
                <a
                  href={businessMapsUrl}
                  target="_blank"
                  rel="noreferrer"
                  onClick={(e) => {
                    handleLinkClick({ title: 'Google Maps Directions', url: businessMapsUrl });
                    openExternalLink(businessMapsUrl, e);
                  }}
                  className="w-full py-2.5 bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs rounded-xl flex items-center justify-center gap-1.5 shadow-md transition-all active:scale-98"
                >
                  <Navigation className="w-3.5 h-3.5" />
                  <span>📍 Reach Shop (Google Maps Directions) ↗</span>
                </a>
              )}

              {cardLinks?.googleReview && (
                <button
                  type="button"
                  onClick={() => reviewShieldRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
                  className="w-full py-2 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 font-bold text-xs rounded-xl flex items-center justify-center gap-1.5 transition-all"
                >
                  <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                  <span>⭐ Rate Us &amp; Leave Google Review ↓</span>
                </button>
              )}

              {businessAddress && (
                <button
                  type="button"
                  onClick={() => setShowEmbeddedMap((prev) => !prev)}
                  className="w-full py-1.5 bg-black/50 border border-gray-800 text-gray-300 hover:text-white text-[11px] font-bold rounded-xl"
                >
                  {showEmbeddedMap ? '▲ Hide Shop Map' : '🗺️ Show Interactive Shop Map Here'}
                </button>
              )}

              {showEmbeddedMap && businessAddress && (
                <div className="rounded-xl overflow-hidden border border-blue-500/30 h-44 bg-black">
                  <iframe
                    title="Shop Location Map"
                    src={`https://maps.google.com/maps?q=${encodeURIComponent(businessAddress)}&t=&z=15&ie=UTF8&iwloc=&output=embed`}
                    className="w-full h-full border-0"
                    loading="lazy"
                  />
                </div>
              )}
            </div>
          </div>
        )}

        {/* ─────────────────────────────────────────────────────────────
            CUSTOM LINKS (WEBSITE, CATALOG, MENUS)
        ───────────────────────────────────────────────────────────── */}
        {visibleCustomLinks && visibleCustomLinks.length > 0 && (
          <div className="space-y-2.5">
            <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block text-center">
              Important Links
            </span>
            <div className="space-y-2">
              {visibleCustomLinks.map((link, idx) => (
                <a
                  key={link.id || idx}
                  href={link.url}
                  target="_blank"
                  rel="noreferrer"
                  onClick={(e) => handleLinkClick(link, e)}
                  className="w-full p-3.5 bg-gradient-to-r from-gray-900/90 to-[#15151c] hover:from-purple-950/40 hover:to-blue-950/40 border border-gray-800 hover:border-purple-500/50 rounded-2xl flex items-center justify-between group transition-all duration-200 active:scale-98 shadow-md"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-black/60 border border-gray-800 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                      {renderLinkIcon(link.icon)}
                    </div>
                    <div className="text-left min-w-0">
                      <div className="text-xs font-bold text-white group-hover:text-purple-300 transition-colors truncate">
                        {link.title}
                      </div>
                      {link.category && (
                        <span className="text-[10px] text-gray-400 block truncate">
                          {link.category}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="w-7 h-7 rounded-lg bg-gray-800/80 group-hover:bg-purple-600 group-hover:text-white flex items-center justify-center text-gray-400 transition-all shrink-0">
                    <ExternalLink className="w-3.5 h-3.5" />
                  </div>
                </a>
              ))}
            </div>
          </div>
        )}

        {/* ─────────────────────────────────────────────────────────────
            ⭐ SMART GOOGLE REVIEW SHIELD (1-3 STARS VS 4-5 STARS)
        ───────────────────────────────────────────────────────────── */}
        <div ref={reviewShieldRef} className="bg-black/60 border border-amber-500/30 rounded-3xl p-4.5 space-y-3 relative shadow-lg">
          <div className="text-center space-y-1">
            <span className="text-[10px] font-black uppercase tracking-wider text-amber-400 bg-amber-950/60 px-2.5 py-0.5 rounded-full border border-amber-500/30">
              Smart Review Shield 🛡️
            </span>
            <h2 className="text-sm font-extrabold text-white">How was your experience today?</h2>
            <p className="text-[11px] text-gray-400">Tap stars below to rate our service:</p>
          </div>

          {/* Interactive Glowing Star Buttons */}
          <div className="flex justify-center items-center gap-2 pt-1 pb-1">
            {[1, 2, 3, 4, 5].map((star) => {
              const isFilled = (hoverRating || selectedRating) >= star;
              return (
                <button
                  key={star}
                  type="button"
                  onMouseEnter={() => setHoverRating(star)}
                  onMouseLeave={() => setHoverRating(0)}
                  onClick={() => handleSelectRating(star)}
                  className={`text-3xl transition-transform active:scale-90 hover:scale-110 cursor-pointer ${
                    isFilled ? 'text-amber-400 drop-shadow-[0_0_10px_rgba(245,158,11,0.6)]' : 'text-gray-700 hover:text-gray-500'
                  }`}
                  aria-label={`Rate ${star} Stars`}
                >
                  ★
                </button>
              );
            })}
          </div>

          {/* COMPLETED / COLLAPSED REVIEW STATE */}
          {reviewCompleted && (
            <div className="space-y-2.5 pt-2 border-t border-gray-800 animate-fade-in">
              <div className="p-3.5 bg-emerald-950/60 border border-emerald-500/40 rounded-2xl text-emerald-300 text-center text-xs font-bold space-y-1.5">
                <div>{copiedMsg || '✓ Thank you for your valuable feedback!'}</div>
                {cardLinks?.googleReview && feedbackMode === 'positive' && !cardLinks.googleReview.endsWith('-review') && (
                  <a
                    href={cardLinks.googleReview}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-block text-[11px] text-amber-400 hover:underline font-bold"
                  >
                    Google Review Page dubara kholein (Paste here) ↗
                  </a>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  setReviewCompleted(false);
                  setSelectedRating(0);
                  setFeedbackMode(null);
                  setCopiedMsg('');
                }}
                className="w-full text-[11px] text-gray-400 hover:text-white underline cursor-pointer"
              >
                Rating change karein / dubara review dekhein
              </button>
            </div>
          )}

          {/* NEGATIVE FEEDBACK GATING (1-3 STARS) -> PRIVATE COMPLAINT */}
          {feedbackMode === 'negative' && !reviewCompleted && (
            <div className="space-y-3 pt-2 border-t border-gray-800 animate-fade-in">
              <div className="flex items-center gap-2 p-2.5 bg-rose-950/40 border border-rose-500/30 rounded-2xl text-rose-300 text-xs">
                <ShieldAlert className="w-5 h-5 shrink-0 text-rose-400" />
                <p className="leading-tight">
                  We are deeply sorry for your experience. Please share your complaint privately with the management:
                </p>
              </div>

              {complaintSubmitted ? (
                <div className="p-4 bg-emerald-950/60 border border-emerald-500/40 rounded-2xl text-emerald-300 text-center text-xs font-bold space-y-1">
                  <div>✓ Complaint Received Privately!</div>
                  <p className="text-[10px] text-gray-400 font-normal">Our manager will personally contact you to resolve this.</p>
                </div>
              ) : (
                <form onSubmit={handleComplaintSubmit} className="space-y-2 text-xs">
                  <input
                    type="text"
                    placeholder="Your Name (Optional)"
                    value={complaintData.name}
                    onChange={(e) => setComplaintData({ ...complaintData, name: e.target.value })}
                    className="w-full bg-black/80 border border-gray-800 rounded-xl p-2.5 text-white placeholder-gray-500 focus:outline-none focus:border-rose-500"
                  />
                  <input
                    type="tel"
                    required
                    placeholder="WhatsApp Number *"
                    value={complaintData.phoneNumber}
                    onChange={(e) => setComplaintData({ ...complaintData, phoneNumber: e.target.value })}
                    className="w-full bg-black/80 border border-gray-800 rounded-xl p-2.5 text-white placeholder-gray-500 focus:outline-none focus:border-rose-500"
                  />
                  <textarea
                    required
                    rows="3"
                    placeholder="What went wrong? Tell us what happened..."
                    value={complaintData.complaint}
                    onChange={(e) => setComplaintData({ ...complaintData, complaint: e.target.value })}
                    className="w-full bg-black/80 border border-gray-800 rounded-xl p-2.5 text-white placeholder-gray-500 focus:outline-none focus:border-rose-500"
                  />
                  <button
                    type="submit"
                    disabled={complaintLoading}
                    className="w-full py-2.5 bg-rose-600 hover:bg-rose-500 text-white font-bold rounded-xl text-xs shadow-lg transition-all active:scale-98 disabled:opacity-50"
                  >
                    {complaintLoading ? 'Sending Complaint...' : 'Send Direct to Management 🛡️'}
                  </button>
                </form>
              )}
            </div>
          )}

          {/* POSITIVE FEEDBACK (4-5 STARS) -> 1-TAP AI REVIEW BOOSTER */}
          {feedbackMode === 'positive' && !reviewCompleted && (
            <div className="space-y-3 pt-2 border-t border-gray-800 animate-fade-in">
              <div className="text-center">
                <span className="text-xs font-bold text-emerald-400">
                  🎉 Thank you! Choose a 1-tap review to post on Google:
                </span>
              </div>

              <div className="space-y-2">
                {aiReviewTemplates.map((template, idx) => {
                  const formattedText = template.text.replace(/\[Business\]/g, businessName);
                  return (
                    <div
                      key={idx}
                      className="p-3 bg-[#13131c] border border-gray-800 hover:border-amber-500/50 rounded-2xl space-y-2 text-xs transition-all shadow-sm"
                    >
                      <p className="text-gray-300 italic text-[11px] leading-relaxed">
                        "{formattedText}"
                      </p>
                      <button
                        type="button"
                        onClick={() => handleCopyAndRedirect(formattedText)}
                        className="w-full py-2 bg-amber-500 hover:bg-amber-400 text-black font-black text-xs rounded-lg flex items-center justify-center gap-1.5 shadow-md transition-all active:scale-98 cursor-pointer"
                      >
                        <span>📋 1-Tap Copy & Post on Google 🚀</span>
                      </button>
                    </div>
                  );
                })}
              </div>

              {cardLinks?.googleReview && !cardLinks.googleReview.endsWith('-review') && (
                <a
                  href={cardLinks.googleReview}
                  target="_blank"
                  rel="noreferrer"
                  className="block text-center text-[11px] text-amber-400 hover:underline font-bold pt-1"
                >
                  Or write your own custom review on Google Maps ↗
                </a>
              )}

              {copiedMsg && (
                <div className="p-2 bg-emerald-950/90 border border-emerald-500 text-emerald-300 rounded-xl text-center text-xs font-bold animate-bounce">
                  {copiedMsg}
                </div>
              )}
            </div>
          )}
        </div>

        {/* ─────────────────────────────────────────────────────────────
            SOCIAL CONNECT & INSTANT PAYMENT ACTIONS
        ───────────────────────────────────────────────────────────── */}
        <div className="space-y-2.5">
          <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block text-center">
            Quick Connect & Payments
          </span>
          
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs font-bold">
            {cardLinks?.upiId && (
              <a
                href={`upi://pay?pa=${cardLinks.upiId}&pn=${encodeURIComponent(businessName)}&cu=INR`}
                onClick={() => handleLinkClick({ title: 'UPI Payment', url: cardLinks.upiId })}
                className="col-span-full py-3 bg-gradient-to-r from-emerald-600 to-teal-600 text-white rounded-2xl flex items-center justify-center gap-2 shadow-lg shadow-emerald-950/50 hover:opacity-95 transition-all active:scale-98"
              >
                <span>💸 Pay Directly via UPI ({cardLinks.upiId})</span>
              </a>
            )}

            {cardLinks?.instagram && (
              <a
                href={cardLinks.instagram}
                target="_blank"
                rel="noreferrer"
                onClick={(e) => {
                  handleLinkClick({ title: 'Instagram Profile', url: cardLinks.instagram });
                  openExternalLink(cardLinks.instagram, e);
                }}
                className="py-2.5 px-3 bg-gradient-to-r from-pink-600 to-purple-600 text-white rounded-xl flex items-center justify-center gap-1.5 shadow-md hover:opacity-90 transition-all active:scale-98"
              >
                <InstagramIcon className="w-4 h-4" />
                <span>Follow on Instagram</span>
              </a>
            )}

            {cardLinks?.youtube && (
              <a
                href={cardLinks.youtube}
                target="_blank"
                rel="noreferrer"
                onClick={(e) => {
                  handleLinkClick({ title: 'YouTube Channel', url: cardLinks.youtube });
                  openExternalLink(cardLinks.youtube, e);
                }}
                className="py-2.5 px-3 bg-red-600 text-white rounded-xl flex items-center justify-center gap-1.5 shadow-md hover:bg-red-500 transition-all active:scale-98"
              >
                <YoutubeIcon className="w-4 h-4" />
                <span>Watch on YouTube</span>
              </a>
            )}

            {cardLinks?.facebook && (
              <a
                href={cardLinks.facebook}
                target="_blank"
                rel="noreferrer"
                onClick={(e) => {
                  handleLinkClick({ title: 'Facebook Page', url: cardLinks.facebook });
                  openExternalLink(cardLinks.facebook, e);
                }}
                className="py-2.5 px-3 bg-blue-600 text-white rounded-xl flex items-center justify-center gap-1.5 shadow-md hover:bg-blue-500 transition-all active:scale-98"
              >
                <FacebookIcon className="w-4 h-4" />
                <span>Connect on Facebook</span>
              </a>
            )}

            {cardLinks?.website && (
              <a
                href={cardLinks.website}
                target="_blank"
                rel="noreferrer"
                onClick={(e) => {
                  handleLinkClick({ title: 'Official Website', url: cardLinks.website });
                  openExternalLink(cardLinks.website, e);
                }}
                className="py-2.5 px-3 bg-gray-900 border border-gray-700 text-gray-200 rounded-xl flex items-center justify-center gap-1.5 hover:text-white transition-all active:scale-98"
              >
                <Globe className="w-4 h-4" />
                <span>Visit Website</span>
              </a>
            )}
          </div>
        </div>

        {/* ─────────────────────────────────────────────────────────────
            CUSTOMER LEAD CAPTURE FORM (NAME, WHATSAPP NO, CITY)
        ───────────────────────────────────────────────────────────── */}
        <div ref={leadFormRef} className="border-t border-gray-800/80 pt-5 space-y-3">
          <div className="text-center">
            <h3 className="text-sm font-bold text-white">Save My Contact & Get Special Offers</h3>
            <p className="text-[10px] text-gray-400">Enter your details to receive discount coupons & updates</p>
          </div>

          {submitted ? (
            <div className="bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 p-4 rounded-2xl text-center font-bold text-xs space-y-1">
              <div>🎉 Details Shared Successfully!</div>
              <p className="text-[10px] text-gray-400">Thank you for connecting with {businessName}.</p>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-2.5 text-xs">
              <div>
                <label className="block text-[10px] font-bold text-gray-400 mb-1">Your Full Name *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Rahul Sharma"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  className="w-full bg-black border border-gray-800 rounded-xl p-2.5 text-white placeholder-gray-600 focus:outline-none focus:border-amber-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] font-bold text-gray-400 mb-1">WhatsApp Number *</label>
                  <input
                    type="tel"
                    required
                    placeholder="+91 98765 43210"
                    value={formData.phoneNumber}
                    onChange={(e) => setFormData({ ...formData, phoneNumber: e.target.value })}
                    className="w-full bg-black border border-gray-800 rounded-xl p-2.5 text-white placeholder-gray-600 focus:outline-none focus:border-amber-500"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-gray-400 mb-1">City / Location</label>
                  <input
                    type="text"
                    placeholder="e.g. Mumbai, Surat"
                    value={formData.city}
                    onChange={(e) => setFormData({ ...formData, city: e.target.value })}
                    className="w-full bg-black border border-gray-800 rounded-xl p-2.5 text-white placeholder-gray-600 focus:outline-none focus:border-amber-500"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 bg-gradient-to-r from-amber-500 to-orange-500 text-black font-black text-xs rounded-xl shadow-lg hover:opacity-95 transition-all active:scale-98 disabled:opacity-50"
              >
                {loading ? 'Submitting Details...' : 'Save My Details & Connect 🚀'}
              </button>
            </form>
          )}
        </div>

        {/* ─────────────────────────────────────────────────────────────
            SHARE DIGITAL CARD HUB (WHATSAPP SHARE & COPY LINK)
        ───────────────────────────────────────────────────────────── */}
        <div className="border-t border-gray-800/80 pt-4 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleShareOnWhatsApp}
            className="flex-1 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-xl flex items-center justify-center gap-1.5 shadow-md transition-all active:scale-98"
          >
            <Share2 className="w-4 h-4" />
            <span>Share on WhatsApp</span>
          </button>
          <button
            type="button"
            onClick={handleCopyCardLink}
            className="py-2.5 px-3 bg-gray-900 border border-gray-700 text-gray-300 hover:text-white font-bold text-xs rounded-xl flex items-center justify-center gap-1 transition-all active:scale-98"
          >
            <Copy className="w-3.5 h-3.5" />
            <span>{shareCopied ? '✓ Copied!' : 'Copy Link'}</span>
          </button>
        </div>

        </div>
      </div>

      {/* Inline YouTube Player Modal (Linq Style) */}
      {activeYtVideo && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setActiveYtVideo(null)}>
          <div className="w-full max-w-md bg-[#11131b] border border-white/15 rounded-3xl overflow-hidden shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
              <span className="text-xs font-bold text-white truncate pr-3">{activeYtVideo.title || 'YouTube Video'}</span>
              <button type="button" onClick={() => setActiveYtVideo(null)} className="text-gray-400 hover:text-white p-1">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="aspect-video w-full bg-black">
              <iframe
                title={activeYtVideo.title || 'YouTube Video'}
                src={`https://www.youtube.com/embed/${activeYtVideo.videoId || activeYtVideo.id}?autoplay=1`}
                allow="autoplay; encrypted-media"
                allowFullScreen
                className="w-full h-full border-0"
              />
            </div>
            <div className="p-3 flex justify-end">
              <a
                href={activeYtVideo.url}
                target="_blank"
                rel="noreferrer"
                onClick={(e) => openExternalLink(activeYtVideo.url, e)}
                className="text-xs font-bold text-red-400 hover:underline flex items-center gap-1"
              >
                Open in YouTube App <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>
        </div>
      )}

      {/* Scannable QR Code Modal (Popl / Blinq Style) */}
      {showQrModal && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setShowQrModal(false)}>
          <div className="w-full max-w-xs bg-[#11131b] border border-emerald-500/40 rounded-3xl p-5 text-center space-y-3 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-emerald-300">Scan NFC / Mini Website QR</span>
              <button type="button" onClick={() => setShowQrModal(false)} className="text-gray-400 hover:text-white p-1">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="bg-white p-3 rounded-2xl inline-block">
              <img
                src={`https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(window.location.href)}`}
                alt="Digital Card QR"
                className="w-44 h-44"
              />
            </div>
            <p className="text-xs font-bold text-white">{businessName}</p>
            <p className="text-[10px] text-gray-400">Any smartphone camera can scan this to open &amp; save your contact.</p>
          </div>
        </div>
      )}
    </div>
  );
}