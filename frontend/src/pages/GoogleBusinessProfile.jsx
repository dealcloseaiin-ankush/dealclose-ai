import { useState, useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import api from '../services/api';
import toast from 'react-hot-toast';
import { useAuth } from '../hooks/useAuth';
import useWorkspaceStore from '../store/workspaceStore';
import {
  MapPin, Star, Search, RefreshCw, ExternalLink, Copy, CheckCircle2,
  ShieldCheck, QrCode, ArrowLeft, Building2, Clock, Save, Sparkles, Printer, Share2,
  Send, MessageSquare, Wand2, AlertTriangle, Check, Link2, Megaphone, Unlink, Globe, Phone,
  Camera, X, Upload, Maximize2
} from 'lucide-react';
import { openExternalLink, resolveMapsDirectionsUrl } from '../utils/socialLinks';

export default function GoogleBusinessProfile() {
  const { user, refreshUser } = useAuth() || {};
  const { activeWorkspaceId, setActiveWorkspaceId } = useWorkspaceStore();

  const [dbUser, setDbUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [syncingRating, setSyncingRating] = useState(false);

  // Search state
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState([]);

  // Form state for active workspace (main or branch)
  const [form, setForm] = useState({
    businessName: '',
    googleReviewUrl: '',
    mapsUrl: '',
    googlePlaceId: '',
    address: '',
    openingHours: '',
    googleRating: 0,
    userRatingCount: 0,
    lastRatingSyncedAt: null
  });

  const [copiedKey, setCopiedKey] = useState('');
  const [qrMode, setQrMode] = useState('shield'); // 'shield' (/card/:id) | 'direct' (direct google write review)

  // Tabs & Live GBP OAuth + AI Audit + Reviews + Posts state
  const [activeTab, setActiveTab] = useState('overview'); // 'overview' | 'audit' | 'reviews' | 'posts'
  const [gbpStatus, setGbpStatus] = useState({
    connected: false,
    connectedEmail: '',
    accountName: '',
    locationName: '',
    locationTitle: '',
    recentSocialPosts: []
  });
  const [gbpLocations, setGbpLocations] = useState([]);
  const [connectingGbp, setConnectingGbp] = useState(false);
  const [gbpWarning, setGbpWarning] = useState(null);

  // AI Profile Audit
  const [auditing, setAuditing] = useState(false);
  const [auditData, setAuditData] = useState(null);
  const [hudData, setHudData] = useState(null);
  const [loadingHud, setLoadingHud] = useState(false);
  const [phase2Data, setPhase2Data] = useState(null);
  const [compSearchQuery, setCompSearchQuery] = useState('');
  const [loadingPhase2, setLoadingPhase2] = useState(false);
  const [savingCitations, setSavingCitations] = useState(false);
  const [photoModalOpen, setPhotoModalOpen] = useState(false);
  const [uploadingPhotoType, setUploadingPhotoType] = useState('');
  const [expandModal, setExpandModal] = useState(null);
  const [applyingAuditFix, setApplyingAuditFix] = useState(false);
  const [auditDraft, setAuditDraft] = useState({
    description: '',
    openingHours: '',
    category: '',
    websiteUri: '',
    primaryPhone: '',
    secondaryCategories: [],
    seoKeywords: [],
    suggestedServices: [],
    suggestedQaPairs: []
  });

  // Live Google Reviews & AI Reply
  const [loadingReviews, setLoadingReviews] = useState(false);
  const [reviewsList, setReviewsList] = useState([]);
  const [reviewDrafts, setReviewDrafts] = useState({});
  const [replyLanguage, setReplyLanguage] = useState('Hinglish');
  const [generatingReplyId, setGeneratingReplyId] = useState('');
  const [postingReplyId, setPostingReplyId] = useState('');
  const [manualReview, setManualReview] = useState({ reviewerName: '', starRating: '5', comment: '', aiReply: '' });

  // GBP Posts & Cross-Post from IG
  const [loadingPosts, setLoadingPosts] = useState(false);
  const [liveLocalPosts, setLiveLocalPosts] = useState([]);
  const [savedGbpPosts, setSavedGbpPosts] = useState([]);
  const [generatingPoster, setGeneratingPoster] = useState(false);
  const [postDraft, setPostDraft] = useState({
    topicType: 'STANDARD',
    topic: '',
    summary: '',
    mediaUrl: '',
    ctaType: 'LEARN_MORE',
    ctaUrl: ''
  });
  const [generatingPostDraft, setGeneratingPostDraft] = useState(false);
  const [publishingPost, setPublishingPost] = useState(false);

  const workspaces = useMemo(() => {
    const src = dbUser || user || {};
    const mainName =
      src?.businessName && src.businessName !== 'Main Business'
        ? src.businessName
        : 'DealClose AI (Main)';
    const others = (src?.workspaces || []).map((w) => ({
      _id: String(w._id),
      name: w.name || 'Branch'
    }));
    return [{ _id: 'main', name: mainName }, ...others];
  }, [dbUser, user]);

  const loadUserProfile = async () => {
    setLoading(true);
    try {
      const res = await api.get('/users/profile');
      const u = res.data?.user || res.data?.data || res.data;
      setDbUser(u);
    } catch (err) {
      toast.error('Profile load karne me samasya aayi.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadUserProfile();
  }, []);

  const loadGbpStatus = async (wsId = activeWorkspaceId || 'main') => {
    try {
      const res = await api.get('/gbp/status', { params: { workspaceId: wsId || 'main' } });
      if (res.data?.success && res.data?.data) {
        setGbpStatus(res.data.data);
      }
    } catch (_) {}
  };

  const loadOverviewHud = async (wsId = activeWorkspaceId || 'main') => {
    setLoadingHud(true);
    try {
      const res = await api.get('/gbp/overview-hud', { params: { workspaceId: wsId || 'main' } });
      if (res.data?.success && res.data?.data) {
        setHudData(res.data.data);
      }
    } catch (_) {
    } finally {
      setLoadingHud(false);
    }
  };

  const loadPhase2Insights = async (wsId = activeWorkspaceId || 'main', customQuery = '') => {
    setLoadingPhase2(true);
    try {
      const params = { workspaceId: wsId || 'main' };
      if (String(customQuery || '').trim()) params.query = String(customQuery).trim();
      const res = await api.get('/gbp/phase2-insights', { params });
      if (res.data?.success && res.data?.data) {
        setPhase2Data({
          ...res.data.data,
          queryUsed: res.data.queryUsed || '',
          competitorSource: res.data.competitorSource || ''
        });
        if (!customQuery && res.data.queryUsed) setCompSearchQuery(res.data.queryUsed);
      }
    } catch (err) {
      toast.error('Competitors & Rank insights load karne me error aaya.');
    } finally {
      setLoadingPhase2(false);
    }
  };

  const handleSaveCitations = async (updatedList) => {
    setSavingCitations(true);
    try {
      await api.post('/gbp/citations', {
        workspaceId: activeWorkspaceId || 'main',
        citations: updatedList
      });
      setPhase2Data((prev) => (prev ? { ...prev, citations: updatedList } : prev));
      toast.success('Directory Citations saved! ✅');
    } catch (_) {
      toast.error('Citations save nahi ho paayi.');
    } finally {
      setSavingCitations(false);
    }
  };

  const activeMediaSnapshot = useMemo(() => {
    const src = dbUser || {};
    const isMain = !activeWorkspaceId || activeWorkspaceId === 'main';
    const ws = !isMain ? (src.workspaces || []).find((w) => String(w._id) === String(activeWorkspaceId)) : null;
    const card = ws?.digitalCardConfig || src.digitalCardConfig || {};
    return {
      logo: card.logo || card.avatarUrl || ws?.logoUrl || ws?.logo || src.brandKit?.logoUrl || src.brandKit?.logo || '',
      coverPhoto: card.banner || card.coverPhoto || card.coverUrl || '',
      gbpPhotos: Array.isArray(card.gbpPhotos) ? card.gbpPhotos : []
    };
  }, [dbUser, activeWorkspaceId]);

  const handleUploadGbpPhoto = async (photoType, filesInput, category = '') => {
    const fileList = filesInput instanceof FileList || Array.isArray(filesInput)
      ? Array.from(filesInput).filter(Boolean)
      : (filesInput ? [filesInput] : []);
    if (fileList.length === 0) return;

    setUploadingPhotoType(photoType);
    try {
      const fd = new FormData();
      if (fileList.length === 1 && photoType !== 'gallery') {
        fd.append('image', fileList[0]);
      } else {
        fileList.forEach((f) => fd.append('images', f));
      }
      fd.append('workspaceId', activeWorkspaceId || 'main');
      fd.append('photoType', photoType);
      if (category) fd.append('category', category);

      const res = await api.post('/gbp/upload-photo', fd, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      toast.success(res.data?.message || 'Photo upload ho gaya! ✅');
      if (res.data?.googlePushWarning) setGbpWarning(res.data.googlePushWarning);
      await Promise.all([loadUserProfile(), loadOverviewHud(activeWorkspaceId || 'main')]);
      if (activeTab === 'audit' || auditData) {
        handleRunAiAudit();
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Photo upload fail hua (file 15MB se kam rakhein).');
    } finally {
      setUploadingPhotoType('');
    }
  };

  const handleDeleteGbpPhoto = async (url) => {
    if (!url) return;
    try {
      await api.delete('/gbp/photo', {
        data: { workspaceId: activeWorkspaceId || 'main', url }
      });
      toast.success('Store photo hata diya gaya.');
      await Promise.all([loadUserProfile(), loadOverviewHud(activeWorkspaceId || 'main')]);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Photo delete fail hua.');
    }
  };

  // Handle Google OAuth redirect callback (?code=...&state=...)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    const state = params.get('state') || '';
    if (!code) return;

    const finishConnect = async () => {
      setConnectingGbp(true);
      try {
        const redirectUri = `${window.location.origin}/google-business`;
        const res = await api.post('/gbp/connect', {
          code,
          state,
          redirectUri,
          workspaceId: activeWorkspaceId || 'main'
        });
        if (res.data?.locations?.length) {
          setGbpLocations(res.data.locations);
        }
        if (res.data?.apiWarning) {
          setGbpWarning(res.data.apiWarning);
        }
        toast.success(res.data?.message || 'Google account linked!');
        await loadGbpStatus();
      } catch (err) {
        toast.error(err.response?.data?.message || 'Google OAuth connect failed.');
      } finally {
        setConnectingGbp(false);
        window.history.replaceState({}, document.title, '/google-business');
      }
    };
    finishConnect();
  }, []);

  useEffect(() => {
    loadGbpStatus(activeWorkspaceId || 'main');
    loadOverviewHud(activeWorkspaceId || 'main');
    setAuditData(null);
    setPhase2Data(null);
    setReviewsList([]);
    setLiveLocalPosts([]);
    setGbpWarning(null);
  }, [activeWorkspaceId]);

  const handleConnectGbpOAuth = async () => {
    setConnectingGbp(true);
    try {
      const redirectUri = `${window.location.origin}/google-business`;
      const res = await api.get('/gbp/auth-url', {
        params: { redirectUri, workspaceId: activeWorkspaceId || 'main' }
      });
      if (res.data?.url) {
        window.location.href = res.data.url;
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Google OAuth URL generate nahi ho paya.');
      setConnectingGbp(false);
    }
  };

  const handleDisconnectGbp = async () => {
    try {
      await api.post('/gbp/disconnect', { workspaceId: activeWorkspaceId || 'main' });
      setGbpStatus((prev) => ({ ...prev, connected: false, connectedEmail: '', locationName: '', locationTitle: '' }));
      setGbpLocations([]);
      toast.success('Google Business Profile disconnected.');
    } catch (err) {
      toast.error('Disconnect fail hua.');
    }
  };

  const handleFetchLocations = async () => {
    try {
      const res = await api.get('/gbp/locations', { params: { workspaceId: activeWorkspaceId || 'main' } });
      setGbpLocations(res.data?.locations || []);
      setGbpWarning(null);
      if ((res.data?.locations || []).length === 0) {
        toast('Is Google account me koi GBP location nahi mili.', { icon: 'ℹ️' });
      }
    } catch (err) {
      const data = err.response?.data;
      if (data?.needsGbpApproval || data?.needsGbpReconnect) {
        setGbpWarning({
          needsGbpApproval: Boolean(data.needsGbpApproval),
          helpText: data.helpText || data.message,
          message: data.message
        });
      }
      toast.error(data?.message || 'Locations fetch nahi ho paayi.');
    }
  };

  const handleSelectLocation = async (loc) => {
    try {
      await api.post('/gbp/select-location', {
        workspaceId: activeWorkspaceId || 'main',
        accountName: loc.accountName,
        accountDisplayName: loc.accountDisplayName,
        locationName: loc.locationName,
        locationTitle: loc.title
      });
      toast.success(`Location "${loc.title}" active ho gayi!`);
      await loadGbpStatus();
    } catch (err) {
      toast.error('Location select karne me error aaya.');
    }
  };

  const handleRunAiAudit = async () => {
    setAuditing(true);
    try {
      const res = await api.post('/gbp/audit', { workspaceId: activeWorkspaceId || 'main' }, { timeout: 60000 });
      const data = res.data?.data;
      setAuditData(data);
      if (data?.liveWarning) setGbpWarning(data.liveWarning);
      if (data?.aiSuggestions) {
        setAuditDraft({
          description: data.aiSuggestions.aiDescription || '',
          openingHours: data.aiSuggestions.suggestedHours || form.openingHours || '',
          category: data.aiSuggestions.suggestedCategory || '',
          websiteUri: digitalCardUrl,
          primaryPhone: form.activeWhatsappPhone || '',
          secondaryCategories: data.aiSuggestions.secondaryCategories || [],
          seoKeywords: data.aiSuggestions.seoKeywords || [],
          suggestedServices: data.aiSuggestions.suggestedServices || [],
          suggestedQaPairs: data.aiSuggestions.suggestedQaPairs || []
        });
      }
      toast.success(`AI Audit complete: ${data?.score || 0}% Profile Score!`);
    } catch (err) {
      toast.error(err.response?.data?.message || 'AI Audit fail hua.');
    } finally {
      setAuditing(false);
    }
  };

  const handleApplyAuditFixes = async () => {
    setApplyingAuditFix(true);
    try {
      const res = await api.post('/gbp/apply-profile-fix', {
        workspaceId: activeWorkspaceId || 'main',
        ...auditDraft,
        pushToGoogle: true
      });
      if (res.data?.googlePushWarning) setGbpWarning(res.data.googlePushWarning);
      toast.success(res.data?.message || 'Profile updates saved!');
      await loadUserProfile();
      await handleRunAiAudit();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Fixes apply karne me error aaya.');
    } finally {
      setApplyingAuditFix(false);
    }
  };

  const handleLoadReviews = async () => {
    setLoadingReviews(true);
    try {
      const res = await api.get('/gbp/reviews', { params: { workspaceId: activeWorkspaceId || 'main' } });
      setReviewsList(res.data?.reviews || []);
      if (res.data?.apiWarning) setGbpWarning(res.data.apiWarning);
    } catch (err) {
      toast.error('Reviews load karne me error aaya.');
    } finally {
      setLoadingReviews(false);
    }
  };

  const handleGenerateAiReply = async (reviewKey, payload) => {
    setGeneratingReplyId(reviewKey);
    try {
      const res = await api.post('/gbp/reviews/ai-reply', {
        workspaceId: activeWorkspaceId || 'main',
        language: replyLanguage,
        ...payload
      });
      const text = res.data?.replyText || '';
      if (reviewKey === 'manual') {
        setManualReview((prev) => ({ ...prev, aiReply: text }));
      } else {
        setReviewDrafts((prev) => ({ ...prev, [reviewKey]: text }));
      }
      toast.success('AI Reply draft taiyar hai! ✨');
    } catch (err) {
      toast.error(err.response?.data?.message || 'AI reply generate nahi ho paya.');
    } finally {
      setGeneratingReplyId('');
    }
  };

  const handlePostLiveReviewReply = async (review) => {
    const rid = review.reviewId || review.name?.split('/').pop();
    const comment = (reviewDrafts[rid] || '').trim();
    if (!comment) return toast.error('Reply text likhein ya AI se generate karein.');
    setPostingReplyId(rid);
    try {
      const res = await api.post('/gbp/reviews/reply', {
        workspaceId: activeWorkspaceId || 'main',
        reviewId: rid,
        comment
      });
      toast.success(res.data?.message || 'Reply posted to Google!');
      await handleLoadReviews();
    } catch (err) {
      const data = err.response?.data;
      if (data?.needsGbpApproval) {
        setGbpWarning({ needsGbpApproval: true, helpText: data.helpText || data.message, message: data.message });
      }
      toast.error(data?.message || 'Google par reply post nahi ho paya.');
    } finally {
      setPostingReplyId('');
    }
  };

  const handleLoadLocalPosts = async () => {
    setLoadingPosts(true);
    try {
      const res = await api.get('/gbp/posts', { params: { workspaceId: activeWorkspaceId || 'main' } });
      setLiveLocalPosts(res.data?.localPosts || []);
      setSavedGbpPosts(res.data?.savedPosts || []);
      if (res.data?.apiWarning) setGbpWarning(res.data.apiWarning);
    } catch (_) {}
    finally {
      setLoadingPosts(false);
    }
  };

  const handleGeneratePosterBackground = async (theme) => {
    setGeneratingPoster(true);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 1080;
      canvas.height = 1080;
      const ctx2d = canvas.getContext('2d');

      const grad = ctx2d.createLinearGradient(0, 0, 1080, 1080);
      grad.addColorStop(0, theme.bg1);
      grad.addColorStop(1, theme.bg2);
      ctx2d.fillStyle = grad;
      ctx2d.fillRect(0, 0, 1080, 1080);

      // Decorative border & subtle circles
      ctx2d.strokeStyle = theme.accent;
      ctx2d.lineWidth = 12;
      ctx2d.strokeRect(42, 42, 996, 996);

      ctx2d.fillStyle = 'rgba(255,255,255,0.06)';
      ctx2d.beginPath();
      ctx2d.arc(920, 160, 190, 0, Math.PI * 2);
      ctx2d.fill();

      // Badge
      ctx2d.fillStyle = theme.accent;
      ctx2d.fillRect(96, 110, 320, 56);
      ctx2d.fillStyle = '#09090b';
      ctx2d.font = 'bold 26px sans-serif';
      ctx2d.fillText(theme.badge.toUpperCase(), 120, 148);

      // Business Name
      ctx2d.fillStyle = theme.text;
      ctx2d.font = 'bold 58px sans-serif';
      const bizLine = String(form.businessName || 'Our Store').slice(0, 30);
      ctx2d.fillText(bizLine, 96, 280);

      // Main Offer / Topic Headline wrapped nicely
      const headline = String(postDraft.topic || postDraft.summary || 'Special Offer & Fresh Stock Available!').trim();
      const words = headline.split(/\s+/);
      const lines = [];
      let cur = '';
      for (const w of words) {
        if ((cur + ' ' + w).trim().length > 26) {
          if (cur) lines.push(cur);
          cur = w;
          if (lines.length >= 4) break;
        } else {
          cur = (cur + ' ' + w).trim();
        }
      }
      if (cur && lines.length < 4) lines.push(cur);

      ctx2d.fillStyle = theme.accent;
      ctx2d.font = 'bold 52px sans-serif';
      lines.forEach((ln, idx) => {
        ctx2d.fillText(ln, 96, 430 + idx * 72);
      });

      // Footer Address + Phone
      ctx2d.fillStyle = 'rgba(0,0,0,0.45)';
      ctx2d.fillRect(96, 830, 888, 140);
      ctx2d.fillStyle = '#ffffff';
      ctx2d.font = 'bold 28px sans-serif';
      ctx2d.fillText(`📍 ${String(form.address || 'Visit Our Store').slice(0, 48)}`, 124, 886);
      ctx2d.fillStyle = theme.accent;
      ctx2d.fillText(`📞 ${form.activeWhatsappPhone || 'Call / WhatsApp for Quote'}`, 124, 938);

      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('Canvas export failed');

      const fd = new FormData();
      fd.append('image', blob, `gbp-poster-${Date.now()}.png`);
      fd.append('workspaceId', activeWorkspaceId || 'main');
      fd.append('photoType', 'post_asset');

      const res = await api.post('/gbp/upload-photo', fd, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      if (res.data?.url) {
        setPostDraft((prev) => ({ ...prev, mediaUrl: res.data.url }));
        toast.success(`${theme.label} poster background ban gaya aur attach ho gaya! 🎨`);
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Poster background generate fail hua.');
    } finally {
      setGeneratingPoster(false);
    }
  };

  const handleDraftGbpPostFromAi = async ({ topic = '', sourceCaption = '', mediaUrl = '' } = {}) => {
    setGeneratingPostDraft(true);
    try {
      const res = await api.post('/gbp/posts/ai-draft', {
        workspaceId: activeWorkspaceId || 'main',
        topic: topic || postDraft.topic,
        sourceCaption,
        language: replyLanguage
      });
      setPostDraft((prev) => ({
        ...prev,
        summary: res.data?.summary || prev.summary,
        mediaUrl: mediaUrl || prev.mediaUrl,
        ctaUrl: prev.ctaUrl || res.data?.suggestedCtaUrl || digitalCardUrl
      }));
      toast.success('Google Post AI draft ready hai! ✨');
    } catch (err) {
      toast.error(err.response?.data?.message || 'AI post draft fail hua.');
    } finally {
      setGeneratingPostDraft(false);
    }
  };

  const handlePublishGbpPost = async (e) => {
    e.preventDefault();
    if (!postDraft.summary.trim()) return toast.error('Post caption/summary likhein.');
    setPublishingPost(true);
    try {
      const res = await api.post('/gbp/posts/publish', {
        workspaceId: activeWorkspaceId || 'main',
        ...postDraft,
        ctaUrl: postDraft.ctaUrl || digitalCardUrl
      });
      if (res.data?.livePublished) {
        toast.success(res.data?.message || 'Google Business Profile par post live ho gaya! 🎉', { duration: 7000 });
      } else {
        toast(res.data?.message || 'Post DealClose Queue me save ho gaya ✅', { icon: '📌', duration: 8000 });
      }
      if (res.data?.googlePushWarning) setGbpWarning(res.data.googlePushWarning);
      if (Array.isArray(res.data?.sanitizedWarnings) && res.data.sanitizedWarnings.length > 0) {
        toast(`🛡️ Anti-Ban Clean: ${res.data.sanitizedWarnings[0]}`, { icon: '🛡️', duration: 6000 });
      }
      await handleLoadLocalPosts();
    } catch (err) {
      const data = err.response?.data;
      if (data?.needsGbpApproval || data?.needsGbpReconnect) {
        setGbpWarning({ needsGbpApproval: Boolean(data.needsGbpApproval), helpText: data.helpText || data.message, message: data.message });
      }
      if (data?.blockedBySafetyGuard) {
        toast.error(data.message || 'GBP Anti-Ban Guard ne unsafe post block kiya!', { duration: 8000 });
      } else {
        toast.error(data?.message || 'Google Post publish fail hua.', { duration: 7000 });
      }
    } finally {
      setPublishingPost(false);
    }
  };

  const handleToggleAutoPilot = async (field, nextVal) => {
    try {
      setGbpStatus((prev) => ({ ...prev, [field]: nextVal }));
      await api.post('/gbp/auto-pilot', {
        workspaceId: activeWorkspaceId || 'main',
        [field]: nextVal
      });
      toast.success('GBP Auto-Pilot setting update ho gayi! ⚡');
    } catch (err) {
      toast.error('Auto-Pilot setting save nahi ho paayi.');
      await loadGbpStatus(activeWorkspaceId || 'main');
    }
  };

  const handleRunAutoPilotNow = async () => {
    setSyncingRating(true);
    try {
      const res = await api.post('/gbp/auto-pilot/run-now', {
        workspaceId: activeWorkspaceId || 'main'
      });
      toast.success(res.data?.message || 'GBP Auto-Pilot sync complete! ⚡');
      await Promise.all([loadUserProfile(), loadGbpStatus(activeWorkspaceId || 'main'), loadOverviewHud(activeWorkspaceId || 'main')]);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Auto-Pilot run fail hua.');
    } finally {
      setSyncingRating(false);
    }
  };

  // Populate form when dbUser or activeWorkspaceId changes
  useEffect(() => {
    if (!dbUser) return;
    const isMain = !activeWorkspaceId || activeWorkspaceId === 'main';
    if (isMain) {
      const card = dbUser.digitalCardConfig || {};
      const bizName = dbUser.businessName || 'My Business';
      setForm({
        businessName: bizName,
        googleReviewUrl: card.googleReview || card.googleBusiness || '',
        mapsUrl: card.mapsUrl || '',
        googlePlaceId: card.googlePlaceId || '',
        address: card.address || [dbUser.area, dbUser.city].filter(Boolean).join(', '),
        openingHours: card.openingHours || '',
        googleRating: Number(card.googleRating || 0),
        userRatingCount: Number(card.userRatingCount || card.googleReviewCount || 0),
        lastRatingSyncedAt: card.lastRatingSyncedAt || null,
        activeWhatsappPhone: dbUser.whatsappConfig?.displayPhoneNumber || dbUser.ownerPhone || dbUser.phone || ''
      });
      const rawCity = dbUser.city && !/^local\s*city$/i.test(String(dbUser.city).trim()) ? String(dbUser.city).trim() : '';
      const qCity = rawCity && !bizName.toLowerCase().includes(rawCity.toLowerCase()) ? rawCity : '';
      setSearchQuery([bizName, qCity].filter(Boolean).join(' ').trim());
    } else {
      const ws = (dbUser.workspaces || []).find(
        (w) => String(w._id) === String(activeWorkspaceId)
      );
      const card = ws?.digitalCardConfig || {};
      const bizName = ws?.name || dbUser.businessName || 'Branch';
      setForm({
        businessName: bizName,
        googleReviewUrl:
          card.googleReview || card.googleBusiness || ws?.googleBusinessLink || '',
        mapsUrl: card.mapsUrl || ws?.mapsUrl || '',
        googlePlaceId: card.googlePlaceId || ws?.googlePlaceId || '',
        address: card.address || ws?.address || '',
        openingHours: card.openingHours || ws?.openingHours || '',
        googleRating: Number(card.googleRating || 0),
        userRatingCount: Number(card.userRatingCount || card.googleReviewCount || 0),
        lastRatingSyncedAt: card.lastRatingSyncedAt || null,
        activeWhatsappPhone: ws?.whatsappConfig?.displayPhoneNumber || ws?.ownerPhone || ws?.phone || dbUser.whatsappConfig?.displayPhoneNumber || dbUser.ownerPhone || ''
      });
      const wsCityRaw = ws?.city || dbUser.city || '';
      const cleanWsCity = wsCityRaw && !/^local\s*city$/i.test(String(wsCityRaw).trim()) ? String(wsCityRaw).trim() : '';
      const qCity = cleanWsCity && !bizName.toLowerCase().includes(cleanWsCity.toLowerCase()) ? cleanWsCity : '';
      setSearchQuery([bizName, qCity].filter(Boolean).join(' ').trim());
    }
    setSearchResults([]);
  }, [dbUser, activeWorkspaceId]);

  const handleSearchGoogle = async (e) => {
    if (e) e.preventDefault();
    const q = (searchQuery || form.businessName || '').trim();
    if (!q) return toast.error('Apne store ka naam ya shahar likhein.');
    setSearching(true);
    try {
      const res = await api.get('/settings/google-places/search', { params: { query: q } });
      const results = res.data?.data || res.data?.results || [];
      setSearchResults(results);
      if (results.length === 0) {
        toast('Google Maps par koi exact match nahi mila. City ya landmark add karke try karein.', {
          icon: '🔍'
        });
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Google Places search fail hua.');
    } finally {
      setSearching(false);
    }
  };

  const persistGbpFields = async (nextValues) => {
    const isMain = !activeWorkspaceId || activeWorkspaceId === 'main';
    if (isMain) {
      const existingCard = dbUser?.digitalCardConfig || {};
      const existingBrand = dbUser?.brandKit || {};
      await api.put('/users/profile', {
        brandKit: {
          ...existingBrand,
          address: nextValues.address || existingBrand.address || ''
        },
        digitalCardConfig: {
          ...existingCard,
          googleReview: nextValues.googleReviewUrl,
          googleBusiness: nextValues.googleReviewUrl,
          mapsUrl: nextValues.mapsUrl,
          googlePlaceId: nextValues.googlePlaceId,
          address: nextValues.address,
          openingHours: nextValues.openingHours,
          googleRating: nextValues.googleRating,
          userRatingCount: nextValues.userRatingCount,
          googleReviewCount: nextValues.userRatingCount
        }
      });
    } else {
      const updatedWorkspaces = (dbUser?.workspaces || []).map((w) => {
        if (String(w._id) !== String(activeWorkspaceId)) return w;
        return {
          ...w,
          address: nextValues.address,
          mapsUrl: nextValues.mapsUrl,
          googlePlaceId: nextValues.googlePlaceId,
          googleBusinessLink: nextValues.googleReviewUrl,
          digitalCardConfig: {
            ...(w.digitalCardConfig || {}),
            googleReview: nextValues.googleReviewUrl,
            googleBusiness: nextValues.googleReviewUrl,
            mapsUrl: nextValues.mapsUrl,
            googlePlaceId: nextValues.googlePlaceId,
            address: nextValues.address,
            openingHours: nextValues.openingHours,
            googleRating: nextValues.googleRating,
            userRatingCount: nextValues.userRatingCount,
            googleReviewCount: nextValues.userRatingCount
          }
        };
      });
      await api.put('/users/profile', { workspaces: updatedWorkspaces });
    }
    await loadUserProfile();
    if (refreshUser) refreshUser().catch(() => {});
  };

  const handleSelectPlace = async (place) => {
    const placeId = place.placeId || place.place_id || '';
    const reviewUrl = placeId
      ? `https://search.google.com/local/writereview?placeid=${placeId}`
      : place.googleMapsUri || '';
    const resolvedAddress = place.address || place.formattedAddress || form.address;
    const resolvedMapsUrl = resolveMapsDirectionsUrl({
      mapsUrl: place.googleMapsUri || place.google_maps_url || '',
      googlePlaceId: placeId,
      businessName: place.name || form.businessName,
      address: resolvedAddress
    }) || form.mapsUrl;
    const nextValues = {
      ...form,
      googleReviewUrl: reviewUrl,
      mapsUrl: resolvedMapsUrl,
      googlePlaceId: placeId,
      address: resolvedAddress,
      googleRating: Number(place.rating || 0),
      userRatingCount: Number(place.userRatingCount || 0)
    };
    setForm(nextValues);
    setSaving(true);
    try {
      await persistGbpFields(nextValues);
      toast.success(`"${place.name}" Google Business connect ho gaya! Keywords & Audit sync ho raha hai...`);
      setSearchResults([]);
      api.post('/gbp/auto-pilot/run-now', { workspaceId: activeWorkspaceId || 'main' }).catch(() => {});
    } catch (err) {
      toast.error(err.response?.data?.message || 'Save karne me error aaya.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveManual = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await persistGbpFields(form);
      toast.success('Google Business Profile details save ho gayi!');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Save fail hua.');
    } finally {
      setSaving(false);
    }
  };

  const handleSyncRating = async () => {
    setSyncingRating(true);
    try {
      const res = await api.post('/settings/google-places/sync-rating', {
        workspaceId: activeWorkspaceId || 'main'
      });
      const synced = res.data?.data;
      if (synced) {
        toast.success(`Rating synced: ${synced.rating || 0}★ (${synced.userRatingCount || 0} reviews)`);
      } else {
        toast.success('Google rating refresh ho gayi!');
      }
      await loadUserProfile();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Rating sync nahi ho paya. Pehle store search karke link karein.');
    } finally {
      setSyncingRating(false);
    }
  };

  const userId = dbUser?._id || user?._id || 'me';
  const wsQuery = activeWorkspaceId && activeWorkspaceId !== 'main' ? `?ws=${activeWorkspaceId}` : '';
  const digitalCardUrl = `${window.location.origin}/card/${userId}${wsQuery}`;
  const activeQrTarget = qrMode === 'direct' && form.googleReviewUrl ? form.googleReviewUrl : digitalCardUrl;
  const qrImageUrl = `https://api.qrserver.com/v1/create-qr-code/?size=280x280&data=${encodeURIComponent(activeQrTarget)}`;

  const handleCopy = (label, text) => {
    if (!text) return toast.error('Copy karne ke liye link khali hai.');
    navigator.clipboard.writeText(text);
    setCopiedKey(label);
    toast.success(`${label} copy ho gaya!`);
    setTimeout(() => setCopiedKey(''), 2000);
  };

  const resolvedDisplayCity = (() => {
    const raw = String(dbUser?.city || '').trim();
    if (raw && !/^local\s*city$/i.test(raw)) return raw;
    const addrParts = String(form.address || '')
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s && !/india|\d{6}/i.test(s));
    if (addrParts.length >= 2) return addrParts[addrParts.length - 2];
    return addrParts[0] || 'town';
  })();

  const sampleReviewTemplates = [
    `Outstanding experience at ${form.businessName}! Very helpful team, genuine pricing, and great quality. Highly recommended! ⭐⭐⭐⭐⭐`,
    `Best service in ${resolvedDisplayCity}! Quick response and awesome support at ${form.businessName}. 👍`,
    `Visited ${form.businessName} — super transparent dealing and timely delivery. 5 Stars! 🌟`
  ];

  return (
    <div className="min-h-screen bg-[#07070b] text-gray-200 p-4 md:p-6 pb-20">
      <div className="max-w-5xl mx-auto space-y-5">
        {/* Top Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#101018] border border-gray-800 rounded-2xl p-4">
          <div className="flex items-center gap-3">
            <Link
              to="/mobile"
              className="p-2 rounded-xl bg-black border border-gray-800 text-gray-300 hover:text-white"
              title="Back to Mobile App"
            >
              <ArrowLeft size={16} />
            </Link>
            <div>
              <h1 className="text-lg font-black text-white flex items-center gap-2">
                <MapPin className="text-amber-400" size={20} />
                Google Business Profile &amp; Reviews
              </h1>
              <p className="text-xs text-gray-400">
                1-Tap Google Maps linking, live star rating sync &amp; 5-Star Review Booster QR
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Building2 size={15} className="text-purple-400 shrink-0" />
            <select
              value={activeWorkspaceId || 'main'}
              onChange={(e) => setActiveWorkspaceId(e.target.value)}
              className="bg-black border border-gray-700 rounded-xl px-3 py-2 text-xs font-bold text-white focus:outline-none focus:border-amber-500"
            >
              {workspaces.map((ws) => (
                <option key={ws._id} value={ws._id}>
                  {ws.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Status Summary Banner */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="bg-gradient-to-br from-amber-950/50 to-[#111118] border border-amber-500/30 rounded-2xl p-4 flex items-center justify-between">
            <div>
              <div className="text-[11px] text-amber-300/80 font-bold uppercase">Live Google Rating</div>
              <div className="text-2xl font-black text-white mt-1 flex items-center gap-1.5">
                <span>{form.googleRating ? form.googleRating.toFixed(1) : '—'}</span>
                <Star size={18} className="text-amber-400 fill-amber-400" />
                <span className="text-xs font-medium text-gray-400">({form.userRatingCount || 0} reviews)</span>
              </div>
              {form.lastRatingSyncedAt && (
                <div className="text-[10px] text-gray-500 mt-1">
                  Synced: {new Date(form.lastRatingSyncedAt).toLocaleDateString()}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={handleSyncRating}
              disabled={syncingRating || loading}
              className="px-3 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500 hover:text-black border border-amber-500/40 text-amber-300 text-xs font-bold flex items-center gap-1.5 transition-all disabled:opacity-50"
            >
              <RefreshCw size={13} className={syncingRating ? 'animate-spin' : ''} />
              {syncingRating ? 'Syncing...' : 'Sync Rating'}
            </button>
          </div>

          <div className="bg-[#101018] border border-gray-800 rounded-2xl p-4 flex flex-col justify-between">
            <div className="text-[11px] text-gray-400 font-bold uppercase">Profile Connection</div>
            <div className="mt-1 flex items-center gap-2">
              {form.googleReviewUrl ? (
                <span className="text-emerald-400 font-black text-sm flex items-center gap-1.5">
                  <CheckCircle2 size={16} /> Linked &amp; Ready
                </span>
              ) : (
                <span className="text-amber-400 font-bold text-sm">Not Linked Yet — Search Below</span>
              )}
            </div>
            <div className="flex items-center gap-2 mt-2">
              {form.googleReviewUrl && (
                <a
                  href={form.googleReviewUrl}
                  target="_blank"
                  rel="noreferrer"
                  onClick={(e) => openExternalLink(form.googleReviewUrl, e)}
                  className="text-[11px] text-amber-300 hover:underline flex items-center gap-1 font-bold"
                >
                  Write Review Link <ExternalLink size={11} />
                </a>
              )}
              {form.mapsUrl && (
                <a
                  href={form.mapsUrl}
                  target="_blank"
                  rel="noreferrer"
                  onClick={(e) => openExternalLink(form.mapsUrl, e)}
                  className="text-[11px] text-blue-400 hover:underline flex items-center gap-1 font-bold"
                >
                  Maps Pin <ExternalLink size={11} />
                </a>
              )}
            </div>
          </div>

          <div className="bg-gradient-to-br from-emerald-950/40 to-[#101018] border border-emerald-500/30 rounded-2xl p-4 flex flex-col justify-between">
            <div className="text-[11px] text-emerald-300 font-bold uppercase flex items-center gap-1">
              <ShieldCheck size={13} /> Smart Review Shield
            </div>
            <p className="text-[11px] text-gray-300 mt-1">
              1-3★ angry reviews stay private on WhatsApp/CRM; 4-5★ happy customers go directly to Google!
            </p>
            <Link
              to={`/card/${userId}${wsQuery}`}
              className="mt-2 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold"
            >
              Preview Digital Card &amp; Shield <ExternalLink size={12} />
            </Link>
          </div>
        </div>

        {/* Live Google Business Account OAuth Bar */}
        <div className="bg-[#101018] border border-blue-500/30 rounded-2xl p-4 space-y-3 overflow-hidden">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="text-xs font-black text-white flex flex-wrap items-center gap-1.5">
                <Link2 size={14} className="text-blue-400 shrink-0" />
                <span className="break-words">Live Google Business Account (Posts, Review Replies &amp; AI Auto-Fill)</span>
                {hudData?.liveApiStatus && (
                  <button
                    type="button"
                    onClick={() => {
                      const placesWarn = (hudData.liveApiStatus.warnings || []).find((w) => /places/i.test(w));
                      setExpandModal({
                        title: hudData.liveApiStatus.placesApiActive ? 'Google Places API Status: LIVE ✅' : 'Google Places API Key Diagnostic',
                        subtitle: 'Render server par active key aur Google ka exact response',
                        value: hudData.liveApiStatus.placesApiActive
                          ? 'Google Places API (New) bilkul sahi kaam kar raha hai!'
                          : (placesWarn || 'Google Places API key abhi permission error de rahi hai; tab tak SerpAPI backup active hai.'),
                        editable: false
                      });
                    }}
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                      hudData.liveApiStatus.placesApiActive
                        ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-300'
                        : 'bg-amber-950/60 border-amber-500/40 text-amber-300 hover:border-amber-300'
                    }`}
                  >
                    {hudData.liveApiStatus.placesApiActive ? '✅ Google Places Key Live' : '⚠️ Places Key Pending (Tap for Reason)'}
                  </button>
                )}
              </div>
              <p className="text-[11px] text-gray-400 mt-0.5 break-words">
                {gbpStatus.connected
                  ? (gbpStatus.locationTitle
                      ? `Connected: ${gbpStatus.connectedEmail || 'Google Account'} • ✅ Live Store: ${gbpStatus.locationTitle}`
                      : `Connected: ${gbpStatus.connectedEmail || 'Google Account'} • ⏳ Store Location pending (Google API Quota Case 0-5320000042515 approval ke baad "Sync Locations" me dikhegi)`)
                  : 'Apna Google account link karein taaki AI seedhe Google Reviews par reply aur GBP Posts publish kar sake.'}
              </p>
              {!gbpStatus.connected && (
                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[10px] text-gray-400">
                  <span className="break-all">
                    Redirect URI: <code className="text-blue-300 break-all">{`${window.location.origin}/google-business`}</code>
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopy('Redirect URI', `${window.location.origin}/google-business`)}
                    className="px-1.5 py-0.5 rounded bg-gray-900 border border-gray-700 text-gray-200 hover:border-blue-500 shrink-0"
                  >
                    Copy URI
                  </button>
                  {gbpStatus.oauthClientHint && (
                    <span className="text-amber-300/90 break-all">
                      Active OAuth Client: <code className="break-all">{gbpStatus.oauthClientHint}</code>
                    </span>
                  )}
                </div>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => loadOverviewHud(activeWorkspaceId || 'main')}
                disabled={loadingHud}
                className="px-3 py-2 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-300 text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
              >
                <RefreshCw size={12} className={loadingHud ? 'animate-spin' : ''} />
                {loadingHud ? 'Checking...' : 'Check Live APIs & Refresh HUD'}
              </button>
              {gbpStatus.connected ? (
                <>
                  <button
                    type="button"
                    onClick={handleFetchLocations}
                    className="px-3 py-2 rounded-xl bg-blue-600/20 hover:bg-blue-600/30 border border-blue-500/40 text-blue-300 text-xs font-bold flex items-center gap-1.5"
                  >
                    <RefreshCw size={12} /> Sync Locations
                  </button>
                  <button
                    type="button"
                    onClick={handleDisconnectGbp}
                    className="px-3 py-2 rounded-xl bg-red-950/60 hover:bg-red-900/60 border border-red-500/40 text-red-300 text-xs font-bold flex items-center gap-1"
                  >
                    <Unlink size={12} /> Disconnect
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={handleConnectGbpOAuth}
                  disabled={connectingGbp}
                  className="px-4 py-2 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white font-black text-xs flex items-center gap-1.5 shadow-md disabled:opacity-50"
                >
                  <Link2 size={13} />
                  {connectingGbp ? 'Connecting Google...' : 'Connect Google Business Account'}
                </button>
              )}
            </div>
          </div>

          {gbpLocations.length > 0 && (
            <div className="flex flex-wrap gap-2 pt-2 border-t border-gray-800">
              {gbpLocations.map((loc) => {
                const isSelected = gbpStatus.locationName === loc.locationName;
                return (
                  <button
                    key={loc.locationName}
                    type="button"
                    onClick={() => handleSelectLocation(loc)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all ${
                      isSelected
                        ? 'bg-emerald-600/25 border-emerald-500 text-emerald-300'
                        : 'bg-black border-gray-700 text-gray-300 hover:border-blue-500'
                    }`}
                  >
                    {isSelected ? '✓ ' : ''}{loc.title || loc.locationName}
                  </button>
                );
              })}
            </div>
          )}

          {/* ⚡ GBP Auto-Pilot Bar */}
          <div className="pt-2.5 border-t border-gray-800 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-black text-emerald-400">⚡ Auto-Pilot:</span>
              <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-black/60 border border-gray-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={gbpStatus.autoSyncEnabled !== false}
                  onChange={(e) => handleToggleAutoPilot('autoSyncEnabled', e.target.checked)}
                  className="accent-emerald-500"
                />
                <span>6-Hr Star Rating &amp; Keywords</span>
              </label>
              <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-black/60 border border-gray-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(gbpStatus.autoReplyEnabled)}
                  onChange={(e) => handleToggleAutoPilot('autoReplyEnabled', e.target.checked)}
                  className="accent-purple-500"
                />
                <span>Auto-Reply Reviews</span>
              </label>
              <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-black/60 border border-gray-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(gbpStatus.autoPostEnabled)}
                  onChange={(e) => handleToggleAutoPilot('autoPostEnabled', e.target.checked)}
                  className="accent-blue-500"
                />
                <span>Policy-Safe Weekly Auto-Post</span>
              </label>
            </div>
            <button
              type="button"
              onClick={handleRunAutoPilotNow}
              disabled={syncingRating}
              className="px-3 py-1 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-300 font-bold disabled:opacity-50"
            >
              {syncingRating ? 'Syncing...' : 'Run Rating + Keywords Now 🔄'}
            </button>
          </div>

          {gbpWarning?.needsGbpApproval && (
            <div className="bg-amber-950/40 border border-amber-500/40 rounded-xl p-3.5 text-[11px] text-amber-200 flex items-start gap-2.5 overflow-hidden">
              <AlertTriangle size={16} className="text-amber-400 shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="font-bold text-amber-300">Google Cloud GBP API Quota / Approval Check</div>
                <p className="break-words leading-relaxed">{gbpWarning.helpText}</p>
                {gbpWarning.message && (
                  <p className="text-[10px] text-amber-200/80 font-mono break-all bg-black/40 border border-amber-500/20 rounded-lg p-2 leading-relaxed">
                    API Response: {gbpWarning.message}
                  </p>
                )}
                <p className="text-[10px] text-gray-300 break-words leading-relaxed">
                  Tip: Tab tak neeche <strong>AI Profile Audit</strong>, <strong>AI Review Reply Generator</strong>, aur <strong>AI Google Post Writer</strong> poori tarah kaam karte hain — aur jaise hi Google Cloud par GBP API quota approve hoga, 1-Click live publish &amp; reply bhi turant chal jayega!
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Navigation Tabs */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {[
            { id: 'overview', label: '📍 Setup, Places & QR' },
            { id: 'audit', label: '🩺 AI Profile Audit & Auto-Fill' },
            { id: 'reviews', label: '⭐ Reviews & AI Reply' },
            { id: 'posts', label: '📢 Google Posts & IG Cross-Post' },
            { id: 'rank_phase2', label: '🏆 Competitors, Map Rank & Citations' }
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setActiveTab(tab.id);
                if (tab.id === 'audit' && !auditData) handleRunAiAudit();
                if (tab.id === 'reviews' && gbpStatus.connected) handleLoadReviews();
                if (tab.id === 'posts') handleLoadLocalPosts();
                if (tab.id === 'rank_phase2' && !phase2Data) loadPhase2Insights(activeWorkspaceId || 'main');
              }}
              className={`px-4 py-2 rounded-xl text-xs font-black whitespace-nowrap border transition-all ${
                activeTab === tab.id
                  ? 'bg-amber-500 text-black border-amber-400 shadow'
                  : 'bg-[#101018] text-gray-300 border-gray-800 hover:border-gray-700'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {activeTab === 'overview' && (
        <>

        {/* Phase 1: Google Business Live Customer Mirror & Rank Command HUD */}
        <div className="bg-[#101018] border border-gray-800 rounded-2xl p-4 md:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-black text-white flex items-center gap-1.5">
                <Globe size={15} className="text-blue-400" />
                Google Profile Live Mirror &amp; Rank Command HUD
              </h2>
              <p className="text-[11px] text-gray-400">
                Customer ko Google Search / Maps par aapka business kaisa dikhta hai + live API &amp; rank signals
              </p>
            </div>
            <button
              type="button"
              onClick={() => loadOverviewHud(activeWorkspaceId || 'main')}
              disabled={loadingHud}
              className="px-3 py-1.5 rounded-xl bg-blue-600/20 hover:bg-blue-600/30 border border-blue-500/40 text-blue-300 text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
            >
              <RefreshCw size={12} className={loadingHud ? 'animate-spin' : ''} />
              {loadingHud ? 'Checking APIs...' : 'Check Live APIs & Refresh HUD'}
            </button>
          </div>

          {hudData ? (
            <div className="space-y-4">
              {/* Live Google APIs Activation Checker */}
              <div className="bg-black/60 border border-gray-800 rounded-xl p-3 space-y-2 text-[10px]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-black text-gray-300 uppercase tracking-wider">🔑 Google APIs Live Check:</span>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { label: 'Places API (Search/Rating)', ok: hudData.liveApiStatus?.placesApiActive },
                      { label: 'GBP Business Info API', ok: hudData.liveApiStatus?.gbpInfoApiActive },
                      { label: 'GBP Performance API', ok: hudData.liveApiStatus?.gbpPerformanceApiActive },
                      { label: 'GBP Reviews/Posts/Media API', ok: hudData.liveApiStatus?.gbpReviewsPostsActive }
                    ].map((item) => (
                      <span
                        key={item.label}
                        className={`px-2 py-0.5 rounded-full font-bold border ${
                          item.ok
                            ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-300'
                            : 'bg-amber-950/50 border-amber-500/40 text-amber-300'
                        }`}
                      >
                        {item.ok ? '✅ Active' : '⏳ Pending/Link'}: {item.label}
                      </span>
                    ))}
                  </div>
                </div>
                {!hudData.liveApiStatus?.placesApiActive && (hudData.liveApiStatus?.warnings || []).length > 0 && (
                  <div className="bg-amber-950/40 border border-amber-500/30 rounded-lg p-2.5 text-amber-200 font-mono text-[10px] break-all leading-relaxed">
                    <span className="font-bold text-amber-300 font-sans">Exact Google Reason: </span>
                    {(hudData.liveApiStatus.warnings || []).find((w) => /places/i.test(w)) || hudData.liveApiStatus.warnings[0]}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {/* Left: Google Customer View Mirror Card */}
                <div className="bg-gradient-to-br from-[#0e111a] to-[#0b0b12] border border-blue-500/30 rounded-2xl p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[10px] font-bold text-blue-400 uppercase tracking-wider">Google Maps Customer Preview</div>
                      <h3 className="text-base font-black text-white truncate">{hudData.profileMirror?.title || form.businessName}</h3>
                      <p className="text-[11px] text-gray-400 truncate">{hudData.profileMirror?.category}</p>
                    </div>
                    <div className="px-2.5 py-1 rounded-xl bg-amber-500/15 border border-amber-500/40 text-right shrink-0">
                      <div className="text-sm font-black text-amber-300">
                        {hudData.profileMirror?.rating ? `${hudData.profileMirror.rating}★` : '—★'}
                      </div>
                      <div className="text-[10px] text-amber-200/80">
                        {hudData.profileMirror?.reviewCount || 0} Reviews
                      </div>
                    </div>
                  </div>

                  <div className="space-y-1 text-[11px] text-gray-300">
                    {hudData.profileMirror?.address && (
                      <div className="flex items-start gap-1.5">
                        <MapPin size={13} className="text-rose-400 shrink-0 mt-0.5" />
                        <span>{hudData.profileMirror.address}</span>
                      </div>
                    )}
                    {hudData.profileMirror?.openingHours && (
                      <div className="flex items-center gap-1.5 text-emerald-300">
                        <Clock size={13} className="shrink-0" />
                        <span>{hudData.profileMirror.openingHours}</span>
                      </div>
                    )}
                    {hudData.profileMirror?.phone && (
                      <div className="flex items-center gap-1.5 text-blue-300">
                        <Phone size={13} className="shrink-0" />
                        <span>{hudData.profileMirror.phone}</span>
                      </div>
                    )}
                  </div>

                  {/* Photo Recency, Post Recency, Unreplied Reviews Badges */}
                  <div className="grid grid-cols-3 gap-2 pt-2 border-t border-gray-800/80 text-center text-[10px]">
                    <button
                      type="button"
                      onClick={() => setPhotoModalOpen(true)}
                      className="bg-black/60 hover:bg-black/90 border border-gray-800 hover:border-amber-500/50 rounded-xl p-2 text-center transition-colors"
                    >
                      <div className="font-black text-white text-xs">
                        {hudData.profileMirror?.totalPhotos || 0} Google Photos
                      </div>
                      <div className={`mt-0.5 font-bold ${
                        hudData.profileMirror?.daysSinceLastPhoto !== null && hudData.profileMirror.daysSinceLastPhoto > 30
                          ? 'text-rose-400'
                          : 'text-amber-300'
                      }`}>
                        {hudData.profileMirror?.daysSinceLastPhoto !== null
                          ? `${hudData.profileMirror.daysSinceLastPhoto}d ago · Upload`
                          : hudData.profileMirror?.localSavedPhotos > 0
                            ? `${hudData.profileMirror.localSavedPhotos} in DealClose · +`
                            : 'Upload fresh +'}
                      </div>
                    </button>
                    <div className="bg-black/60 border border-gray-800 rounded-xl p-2">
                      <div className="font-black text-white text-xs">{hudData.profileMirror?.localPostsCount || 0} Posts</div>
                      <div className={`mt-0.5 font-bold ${
                        hudData.profileMirror?.daysSinceLastPost !== null && hudData.profileMirror.daysSinceLastPost <= 7
                          ? 'text-emerald-400'
                          : 'text-amber-400'
                      }`}>
                        {hudData.profileMirror?.daysSinceLastPost !== null
                          ? `${hudData.profileMirror.daysSinceLastPost}d ago`
                          : 'No live post'}
                      </div>
                    </div>
                    <div className="bg-black/60 border border-gray-800 rounded-xl p-2">
                      <div className="font-black text-white text-xs">{hudData.profileMirror?.unrepliedReviewsCount || 0} Unreplied</div>
                      <div className="mt-0.5 text-purple-300 font-bold">
                        Audit {hudData.profileMirror?.auditScore || 0}%
                      </div>
                    </div>
                  </div>
                </div>

                {/* Right: 30-Day Rank Signals (Views, Calls, Directions, Website Clicks) */}
                <div className="bg-black/60 border border-gray-800 rounded-2xl p-4 flex flex-col justify-between space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="text-xs font-black text-emerald-300">📊 30-Day Customer Actions &amp; Rank Signals</div>
                    <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                      hudData.rankSignals?.metricsAvailable
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-gray-800 text-gray-400'
                    }`}>
                      {hudData.rankSignals?.metricsAvailable ? 'Live Performance Data' : 'Performance Quota Pending'}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                    <div className="bg-[#0b0b12] border border-gray-800 rounded-xl p-2.5">
                      <div className="text-base font-black text-white">{hudData.rankSignals?.views30d || 0}</div>
                      <div className="text-[10px] text-gray-400">Profile Views</div>
                    </div>
                    <div className="bg-[#0b0b12] border border-gray-800 rounded-xl p-2.5">
                      <div className="text-base font-black text-emerald-400">{hudData.rankSignals?.calls30d || 0}</div>
                      <div className="text-[10px] text-gray-400">Phone Calls</div>
                    </div>
                    <div className="bg-[#0b0b12] border border-gray-800 rounded-xl p-2.5">
                      <div className="text-base font-black text-amber-400">{hudData.rankSignals?.directions30d || 0}</div>
                      <div className="text-[10px] text-gray-400">Direction Clicks</div>
                    </div>
                    <div className="bg-[#0b0b12] border border-gray-800 rounded-xl p-2.5">
                      <div className="text-base font-black text-blue-400">{hudData.rankSignals?.websiteClicks30d || 0}</div>
                      <div className="text-[10px] text-gray-400">Website Clicks</div>
                    </div>
                  </div>

                  <p className="text-[10px] text-gray-400 leading-relaxed">
                    Google Local Rank 3 cheezon par badhta hai: <strong>Fresh Photos (har 15-30 din)</strong>, <strong>Weekly GBP Posts</strong>, aur <strong>Fast Review Replies</strong>.
                  </p>
                </div>
              </div>

              {/* Smart Tasks: Owner Action vs AI Can Auto-Fill */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="bg-purple-950/20 border border-purple-500/30 rounded-xl p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black text-purple-300">🤖 AI Khud Fill Kar Sakta Hai ({hudData.smartTasks?.aiAutoTasks?.length || 0})</span>
                    <button
                      type="button"
                      onClick={() => { setActiveTab('audit'); if (!auditData) handleRunAiAudit(); }}
                      className="text-[10px] px-2.5 py-1 rounded-lg bg-purple-600 text-white font-bold"
                    >
                      Open AI Auto-Fill ➔
                    </button>
                  </div>
                  {hudData.smartTasks?.aiAutoTasks?.length > 0 ? (
                    <div className="space-y-1.5">
                      {hudData.smartTasks.aiAutoTasks.map((t) => (
                        <button
                          key={t.key}
                          type="button"
                          onClick={() => {
                            const targetTab = t.tab || 'audit';
                            setActiveTab(targetTab);
                            if (targetTab === 'audit' && !auditData) handleRunAiAudit();
                            if (targetTab === 'posts') handleLoadLocalPosts();
                            if (targetTab === 'reviews' && gbpStatus.connected) handleLoadReviews();
                          }}
                          className="w-full text-left bg-black/50 hover:bg-black/80 border border-purple-500/20 rounded-lg p-2 text-[11px] flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="font-bold text-white truncate">{t.title}</div>
                            <div className="text-[10px] text-gray-400 truncate">{t.detail}</div>
                          </div>
                          <span className="text-purple-300 font-bold shrink-0">Fix →</span>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="text-[11px] text-emerald-300">✅ Saare AI-fillable fields complete hain!</div>
                  )}
                </div>

                <div className="bg-amber-950/20 border border-amber-500/30 rounded-xl p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-black text-amber-300">📸 Abhi Owner Ko Karna Hai ({hudData.smartTasks?.ownerActionTasks?.length || 0})</div>
                    <button
                      type="button"
                      onClick={() => setPhotoModalOpen(true)}
                      className="text-[10px] px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-black font-black flex items-center gap-1"
                    >
                      <Camera size={11} /> Upload Photos
                    </button>
                  </div>
                  {hudData.smartTasks?.ownerActionTasks?.length > 0 ? (
                    <div className="space-y-1.5">
                      {hudData.smartTasks.ownerActionTasks.map((t) => {
                        const isPhotoTask = ['photo_freshness', 'logo_photo', 'cover_photo'].includes(t.key);
                        const isReviewTask = t.key === 'review_velocity';
                        return (
                          <button
                            key={t.key}
                            type="button"
                            onClick={() => {
                              if (isPhotoTask) {
                                setPhotoModalOpen(true);
                              } else if (isReviewTask) {
                                document.getElementById('gbp-review-qr-section')?.scrollIntoView({ behavior: 'smooth' });
                              } else {
                                setActiveTab('audit');
                              }
                            }}
                            className="w-full text-left bg-black/50 hover:bg-black/80 border border-amber-500/20 hover:border-amber-400/50 rounded-lg p-2 text-[11px] flex items-center justify-between gap-2 transition-colors"
                          >
                            <div className="min-w-0">
                              <div className="font-bold text-white">{t.title}</div>
                              <div className="text-[10px] text-gray-400 mt-0.5">{t.detail}</div>
                            </div>
                            <span className="text-amber-300 font-bold shrink-0">
                              {isPhotoTask ? 'Upload →' : isReviewTask ? 'QR / Share →' : 'Fix →'}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="text-[11px] text-emerald-300">✅ Photos, Name, Address aur Reviews goal strong hai!</div>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="text-xs text-gray-400 py-3">
              {loadingHud ? 'Loading live Google Profile HUD...' : 'Click "Check Live APIs & Refresh HUD" to inspect Google status.'}
            </div>
          )}
        </div>

        {/* Step 1: 1-Tap Google Places Search */}
        <div className="bg-[#101018] border border-gray-800 rounded-2xl p-4 md:p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-black text-white flex items-center gap-1.5">
                <Search size={15} className="text-amber-400" />
                Step 1: Search &amp; Connect Your Google Business Profile
              </h2>
              <p className="text-[11px] text-gray-400">
                Shop name + City likhkar search karein, ek click me Place ID, Review link &amp; Maps URL auto-fill ho jayega.
              </p>
            </div>
          </div>

          <form onSubmit={handleSearchGoogle} className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="e.g. Ganesh Traders Sarangarh"
              className="flex-1 bg-black border border-gray-700 rounded-xl px-3.5 py-2.5 text-xs text-white focus:outline-none focus:border-amber-500"
            />
            <button
              type="submit"
              disabled={searching}
              className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-black text-xs flex items-center justify-center gap-1.5 disabled:opacity-50"
            >
              <Search size={14} />
              {searching ? 'Searching Google...' : 'Find My Shop on Google'}
            </button>
          </form>

          {searchResults.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 pt-2">
              {searchResults.map((place, idx) => (
                <div
                  key={place.placeId || idx}
                  className="bg-black/70 border border-amber-500/30 rounded-xl p-3 flex flex-col justify-between gap-2"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-bold text-xs text-white">{place.name}</span>
                      {place.rating ? (
                        <span className="text-[11px] font-black text-amber-300 bg-amber-950/60 px-2 py-0.5 rounded-full shrink-0">
                          {place.rating}★ ({place.userRatingCount || 0})
                        </span>
                      ) : null}
                    </div>
                    <p className="text-[11px] text-gray-400 mt-1">{place.address}</p>
                    {place.phoneNumber && (
                      <p className="text-[10px] text-gray-500 font-mono mt-0.5">{place.phoneNumber}</p>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleSelectPlace(place)}
                    className="w-full py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs"
                  >
                    Connect This Profile ✅
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Main Grid: Manual Edit Form + Counter QR Standee */}
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
          {/* Manual GBP Fields */}
          <form
            onSubmit={handleSaveManual}
            className="lg:col-span-3 bg-[#101018] border border-gray-800 rounded-2xl p-4 md:p-5 space-y-3"
          >
            <div className="flex items-center justify-between border-b border-gray-800 pb-2.5">
              <h2 className="text-sm font-black text-white">Step 2: Verify Links, Address &amp; Timings</h2>
              <button
                type="submit"
                disabled={saving || loading}
                className="px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 text-black font-black text-xs flex items-center gap-1.5 disabled:opacity-50"
              >
                <Save size={13} />
                {saving ? 'Saving...' : 'Save Details'}
              </button>
            </div>

            <div className="space-y-2.5 text-xs">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] font-bold text-gray-400">
                    Google 5-Star Write Review Link:
                  </label>
                  <button
                    type="button"
                    onClick={() => setExpandModal({
                      title: 'Google 5-Star Write Review Link',
                      subtitle: 'Direct Google review URL dekhein ya edit karein',
                      value: form.googleReviewUrl || '',
                      editable: true,
                      onApply: (val) => setForm((prev) => ({ ...prev, googleReviewUrl: val }))
                    })}
                    className="text-[10px] text-amber-300 font-bold flex items-center gap-1"
                  >
                    <Maximize2 size={10} /> Bada View / Edit
                  </button>
                </div>
                <input
                  type="text"
                  value={form.googleReviewUrl}
                  onChange={(e) => setForm({ ...form, googleReviewUrl: e.target.value })}
                  placeholder="https://search.google.com/local/writereview?placeid=..."
                  className="w-full bg-black border border-gray-800 rounded-xl p-2.5 text-amber-300 font-mono focus:outline-none focus:border-amber-500"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] font-bold text-gray-400">
                    Google Maps Location / Directions URL:
                  </label>
                  <button
                    type="button"
                    onClick={() => setExpandModal({
                      title: 'Google Maps Location / Directions URL',
                      subtitle: 'Poora Maps URL dekhein ya edit karein',
                      value: form.mapsUrl || '',
                      editable: true,
                      onApply: (val) => setForm((prev) => ({ ...prev, mapsUrl: val }))
                    })}
                    className="text-[10px] text-blue-300 font-bold flex items-center gap-1"
                  >
                    <Maximize2 size={10} /> Bada View / Edit
                  </button>
                </div>
                <input
                  type="text"
                  value={form.mapsUrl}
                  onChange={(e) => setForm({ ...form, mapsUrl: e.target.value })}
                  placeholder="https://maps.google.com/?cid=... or https://maps.app.goo.gl/..."
                  className="w-full bg-black border border-gray-800 rounded-xl p-2.5 text-blue-300 font-mono focus:outline-none focus:border-blue-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[11px] font-bold text-gray-400">Google Place ID:</label>
                    <button
                      type="button"
                      onClick={() => setExpandModal({
                        title: 'Google Place ID',
                        subtitle: 'Verified Google Place ID',
                        value: form.googlePlaceId || '',
                        editable: true,
                        onApply: (val) => setForm((prev) => ({ ...prev, googlePlaceId: val }))
                      })}
                      className="text-[10px] text-gray-300 font-bold flex items-center gap-1"
                    >
                      <Maximize2 size={10} /> Bada View
                    </button>
                  </div>
                  <input
                    type="text"
                    value={form.googlePlaceId}
                    onChange={(e) => setForm({ ...form, googlePlaceId: e.target.value })}
                    placeholder="ChIJ..."
                    className="w-full bg-black border border-gray-800 rounded-xl p-2.5 text-gray-300 font-mono focus:outline-none"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[11px] font-bold text-gray-400 flex items-center gap-1">
                      <Clock size={11} /> Opening Hours:
                    </label>
                    <button
                      type="button"
                      onClick={() => setExpandModal({
                        title: 'Opening Hours',
                        subtitle: 'Dukaan khulne aur band hone ka samay',
                        value: form.openingHours || '',
                        editable: true,
                        onApply: (val) => setForm((prev) => ({ ...prev, openingHours: val }))
                      })}
                      className="text-[10px] text-amber-300 font-bold flex items-center gap-1"
                    >
                      <Maximize2 size={10} /> Bada View
                    </button>
                  </div>
                  <input
                    type="text"
                    value={form.openingHours}
                    onChange={(e) => setForm({ ...form, openingHours: e.target.value })}
                    placeholder="e.g. Mon-Sat 10 AM - 8 PM"
                    className="w-full bg-black border border-gray-800 rounded-xl p-2.5 text-white focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] font-bold text-gray-400">
                    Store Full Address (Shown on Maps &amp; Mini Website):
                  </label>
                  <button
                    type="button"
                    onClick={() => setExpandModal({
                      title: 'Store Full Address',
                      subtitle: 'Maps & Digital Card par dikhne wala poora address dekhein ya edit karein',
                      value: form.address || '',
                      editable: true,
                      onApply: (val) => setForm((prev) => ({ ...prev, address: val }))
                    })}
                    className="text-[10px] text-amber-300 hover:text-amber-200 font-bold flex items-center gap-1"
                  >
                    <Maximize2 size={11} /> Bada View / Edit
                  </button>
                </div>
                <textarea
                  rows={2}
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  placeholder="Shop address with landmark, city, pincode"
                  className="w-full bg-black border border-gray-800 rounded-xl p-2.5 text-white focus:outline-none"
                />
              </div>
            </div>

            {/* Ready-to-Use 5-Star Customer Prompts */}
            <div className="pt-2 border-t border-gray-800 space-y-2">
              <div className="text-[11px] font-bold text-purple-300 flex items-center gap-1">
                <Sparkles size={12} /> 1-Tap AI Positive Review Templates (Shown to 4-5★ Customers)
              </div>
              <div className="space-y-1.5">
                {sampleReviewTemplates.map((tpl, i) => (
                  <div
                    key={i}
                    onClick={() => setExpandModal({
                      title: `Positive Review Template #${i + 1}`,
                      subtitle: '4-5★ customers ke liye ready template (bade popup me padhein & copy karein)',
                      value: tpl,
                      editable: false
                    })}
                    className="bg-black/60 hover:bg-black/90 border border-gray-800 hover:border-purple-500/40 rounded-xl p-2.5 flex items-start justify-between gap-2 text-[11px] text-gray-300 cursor-pointer transition-colors"
                  >
                    <span>{tpl}</span>
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); handleCopy(`Template #${i + 1}`, tpl); }}
                      className="px-2 py-1 rounded-lg bg-gray-800 hover:bg-gray-700 text-white shrink-0 flex items-center gap-1 text-[10px]"
                    >
                      <Copy size={11} /> {copiedKey === `Template #${i + 1}` ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </form>

          {/* Counter QR Standee Card */}
          <div id="gbp-review-qr-section" className="lg:col-span-2 bg-[#101018] border border-gray-800 rounded-2xl p-4 md:p-5 flex flex-col items-center text-center space-y-3">
            <div className="w-full flex items-center justify-between border-b border-gray-800 pb-2">
              <span className="text-sm font-black text-white flex items-center gap-1.5">
                <QrCode size={15} className="text-emerald-400" /> Counter Review QR
              </span>
              <div className="flex bg-black rounded-lg p-0.5 border border-gray-800 text-[10px]">
                <button
                  type="button"
                  onClick={() => setQrMode('shield')}
                  className={`px-2 py-1 rounded-md font-bold ${
                    qrMode === 'shield' ? 'bg-emerald-600 text-white' : 'text-gray-400'
                  }`}
                >
                  Review Shield
                </button>
                <button
                  type="button"
                  onClick={() => setQrMode('direct')}
                  disabled={!form.googleReviewUrl}
                  className={`px-2 py-1 rounded-md font-bold disabled:opacity-40 ${
                    qrMode === 'direct' ? 'bg-amber-500 text-black' : 'text-gray-400'
                  }`}
                >
                  Direct Google
                </button>
              </div>
            </div>

            <div className="bg-white p-3 rounded-2xl shadow-lg">
              <img src={qrImageUrl} alt="Google Review QR" className="w-48 h-48 object-contain" />
            </div>

            <div className="text-xs font-bold text-white">{form.businessName}</div>
            <p className="text-[11px] text-gray-400 leading-relaxed">
              {qrMode === 'shield'
                ? 'Customers scan karke 4-5★ Google par bhejenge aur 1-3★ shikayat seedha aapke WhatsApp par aayegi.'
                : 'Seedha Google Maps write-a-review page khulega.'}
            </p>

            <div className="w-full grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => handleCopy('Review QR Link', activeQrTarget)}
                className="py-2 rounded-xl bg-gray-900 hover:bg-gray-800 border border-gray-700 text-white text-xs font-bold flex items-center justify-center gap-1.5"
              >
                <Copy size={13} /> Copy Link
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="py-2 rounded-xl bg-gray-900 hover:bg-gray-800 border border-gray-700 text-white text-xs font-bold flex items-center justify-center gap-1.5"
              >
                <Printer size={13} /> Print Poster
              </button>
            </div>

            <div className="w-full px-3 py-2 rounded-xl bg-emerald-950/30 border border-emerald-500/30 text-[11px] text-emerald-200 text-left">
              <strong>📱 Active Review &amp; Chat WhatsApp Number:</strong>{' '}
              <span className="font-mono text-emerald-300">
                {form.activeWhatsappPhone || 'Set number in Settings → Business Profile'}
              </span>
            </div>

            <button
              type="button"
              onClick={() => {
                const msg = `Namaste! ${form.businessName} ke saath aapka anubhav kaisa raha? Kripya apna keemti feedback/review yahan dein: ${activeQrTarget}`;
                const waUrl = `https://wa.me/?text=${encodeURIComponent(msg)}`;
                if (window.AndroidBridge?.openInExternalBrowser) {
                  window.AndroidBridge.openInExternalBrowser(waUrl);
                } else {
                  window.open(waUrl, '_blank', 'noopener,noreferrer');
                }
              }}
              className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs flex items-center justify-center gap-1.5 shadow-md"
            >
              <Share2 size={14} /> WhatsApp par Review Maangein
            </button>
          </div>
        </div>
        </>
        )}

        {/* TAB 2: AI PROFILE AUDIT & AUTO-FILL */}
        {activeTab === 'audit' && (
          <div className="bg-[#101018] border border-gray-800 rounded-2xl p-4 md:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-gray-800 pb-3">
              <div>
                <h2 className="text-sm font-black text-white flex items-center gap-1.5">
                  <Wand2 size={16} className="text-purple-400" />
                  AI Google Profile Audit &amp; Auto-Fill Missing Info
                </h2>
                <p className="text-[11px] text-gray-400">
                  AI check karta hai ki aapke profile me kya-kya kami hai (Description, Hours, Keywords, Website) aur khud likhkar Google + DealClose dono me bhar deta hai.
                </p>
              </div>
              <button
                type="button"
                onClick={handleRunAiAudit}
                disabled={auditing}
                className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-black text-xs flex items-center gap-1.5 disabled:opacity-50 shrink-0"
              >
                <Sparkles size={13} />
                {auditing ? 'Auditing with AI...' : 'Run AI Audit Again'}
              </button>
            </div>

            {auditData ? (
              <div className="space-y-4">
                <div className="bg-black/60 border border-gray-800 rounded-xl p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold">
                    <span className="text-gray-300">
                      {auditData.auditStandard || '22-Point Grexa-Style GBP Score'}
                    </span>
                    <span className={auditData.score >= 80 ? 'text-emerald-400' : 'text-amber-400'}>
                      Live Google: {auditData.score}% ({auditData.completed}/{auditData.total})
                    </span>
                  </div>
                  <div className="h-2 bg-gray-900 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${auditData.score >= 80 ? 'bg-emerald-500' : 'bg-amber-500'}`}
                      style={{ width: `${auditData.score}%` }}
                    />
                  </div>
                  {auditData.capabilitiesSummary && (
                    <div className="flex flex-wrap gap-2 text-[10px] pt-1">
                      <span className="px-2 py-0.5 rounded-full bg-emerald-950/60 border border-emerald-500/30 text-emerald-300 font-bold">
                        🌐 Live on Google: {auditData.capabilitiesSummary.passed}/{auditData.capabilitiesSummary.totalChecks} ({auditData.score}%)
                      </span>
                      {typeof auditData.dealCloseReadyCompleted === 'number' && (
                        <span className="px-2 py-0.5 rounded-full bg-cyan-950/60 border border-cyan-500/30 text-cyan-300 font-bold">
                          📦 DealClose Saved &amp; Ready: {auditData.dealCloseReadyCompleted}/{auditData.capabilitiesSummary.totalChecks} ({auditData.dealCloseReadyScore}%)
                        </span>
                      )}
                      <span className="px-2 py-0.5 rounded-full bg-purple-950/60 border border-purple-500/30 text-purple-300 font-bold">
                        ✨ AI Auto-Fillable Gaps: {auditData.capabilitiesSummary.aiCanFixCount}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-amber-950/60 border border-amber-500/30 text-amber-300 font-bold">
                        📸 Manual Photo/Verify Gaps: {auditData.capabilitiesSummary.manualActionCount}
                      </span>
                      {auditData.placesMatch && (
                        <span className="px-2 py-0.5 rounded-full bg-blue-950/60 border border-blue-500/30 text-blue-300 font-bold">
                          📍 Google Maps Detected: {auditData.placesMatch.name} ({auditData.placesMatch.rating || '—'}★ / {auditData.placesMatch.userRatingCount || 0} reviews)
                        </span>
                      )}
                    </div>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2">
                    {auditData.checks.map((c) => {
                      const isUploadable = !c.ok && ['logo_photo', 'cover_photo'].includes(c.key);
                      return (
                        <div
                          key={c.key}
                          onClick={() => {
                            if (isUploadable) {
                              setPhotoModalOpen(true);
                            } else {
                              setExpandModal({
                                title: c.label,
                                subtitle: `${c.pillar || 'GBP Factor'} · ${c.ok ? '✅ Live on Google' : c.savedInDealClose ? '⏳ Saved in DealClose (Google Pending)' : '⚠️ Needs Action'}`,
                                value: String(c.value || 'No details yet'),
                                editable: false
                              });
                            }
                          }}
                          className="flex items-start gap-2 text-[11px] bg-[#0b0b12] border border-gray-800/80 rounded-lg p-2 cursor-pointer hover:border-amber-400/50 transition-colors"
                        >
                          <span className={`mt-0.5 shrink-0 ${c.ok ? 'text-emerald-400' : c.savedInDealClose ? 'text-cyan-400' : 'text-amber-400'}`}>
                            {c.ok ? <Check size={13} /> : <AlertTriangle size={13} />}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-1">
                              <span className="font-bold text-white truncate">{c.label}</span>
                              {!c.ok ? (
                                <span className={`text-[9px] px-1.5 py-0.5 rounded shrink-0 font-bold ${
                                  isUploadable
                                    ? 'bg-amber-500 text-black'
                                    : c.savedInDealClose
                                      ? 'bg-cyan-500/20 text-cyan-300'
                                      : c.aiAutoFill
                                        ? 'bg-purple-500/20 text-purple-300'
                                        : 'bg-gray-800 text-gray-300'
                                }`}>
                                  {isUploadable
                                    ? (c.savedInDealClose ? '⏳ DealClose Only · Upload' : '📤 Upload →')
                                    : c.savedInDealClose
                                      ? '⏳ DealClose Queue'
                                      : c.aiAutoFill === true ? '✨ AI Ready' : c.aiAutoFill === 'partial' ? '🔗 AI+Link' : '📸 Manual'}
                                </span>
                              ) : (
                                <Maximize2 size={10} className="text-gray-500 shrink-0" />
                              )}
                            </div>
                            <div className="text-[10px] text-gray-400 truncate">{c.value}</div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* AI Generated Fix Form */}
                <div className="space-y-3 text-xs">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[11px] font-bold text-purple-300">
                        AI SEO Business Description (Max 750 chars — Ready for Google Business Profile):
                      </label>
                      <button
                        type="button"
                        onClick={() => setExpandModal({
                          title: 'AI SEO Business Description',
                          subtitle: 'Poora description aaram se padhein ya edit karein (Max 750 chars)',
                          value: auditDraft.description || '',
                          editable: true,
                          maxLength: 750,
                          onApply: (val) => setAuditDraft((prev) => ({ ...prev, description: val }))
                        })}
                        className="text-[10px] text-purple-300 hover:text-purple-200 font-bold flex items-center gap-1"
                      >
                        <Maximize2 size={11} /> Bada View / Edit
                      </button>
                    </div>
                    <textarea
                      rows={4}
                      value={auditDraft.description}
                      onChange={(e) => setAuditDraft({ ...auditDraft, description: e.target.value })}
                      className="w-full bg-black border border-gray-800 rounded-xl p-2.5 text-white focus:outline-none focus:border-purple-500"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-[11px] font-bold text-gray-400">Opening Hours:</label>
                        <button
                          type="button"
                          onClick={() => setExpandModal({
                            title: 'Opening Hours',
                            subtitle: 'Dukaan khulne aur band hone ka samay',
                            value: auditDraft.openingHours || '',
                            editable: true,
                            onApply: (val) => setAuditDraft((prev) => ({ ...prev, openingHours: val }))
                          })}
                          className="text-[10px] text-amber-300 font-bold flex items-center gap-1"
                        >
                          <Maximize2 size={10} /> Bada View
                        </button>
                      </div>
                      <input
                        type="text"
                        value={auditDraft.openingHours}
                        onChange={(e) => setAuditDraft({ ...auditDraft, openingHours: e.target.value })}
                        className="w-full bg-black border border-gray-800 rounded-xl p-2 text-white"
                      />
                    </div>
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-[11px] font-bold text-gray-400">Category / Niche:</label>
                        <button
                          type="button"
                          onClick={() => setExpandModal({
                            title: 'Primary Category / Niche',
                            subtitle: 'Google Business Profile main category',
                            value: auditDraft.category || '',
                            editable: true,
                            onApply: (val) => setAuditDraft((prev) => ({ ...prev, category: val }))
                          })}
                          className="text-[10px] text-amber-300 font-bold flex items-center gap-1"
                        >
                          <Maximize2 size={10} /> Bada View
                        </button>
                      </div>
                      <input
                        type="text"
                        value={auditDraft.category}
                        onChange={(e) => setAuditDraft({ ...auditDraft, category: e.target.value })}
                        className="w-full bg-black border border-gray-800 rounded-xl p-2 text-white"
                      />
                    </div>
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-[11px] font-bold text-gray-400">Website / Digital Card Link:</label>
                        <button
                          type="button"
                          onClick={() => setExpandModal({
                            title: 'Website / Digital Card Link',
                            subtitle: 'Google Profile par dikhne wala website link',
                            value: auditDraft.websiteUri || '',
                            editable: true,
                            onApply: (val) => setAuditDraft((prev) => ({ ...prev, websiteUri: val }))
                          })}
                          className="text-[10px] text-blue-300 font-bold flex items-center gap-1"
                        >
                          <Maximize2 size={10} /> Bada View
                        </button>
                      </div>
                      <input
                        type="text"
                        value={auditDraft.websiteUri}
                        onChange={(e) => setAuditDraft({ ...auditDraft, websiteUri: e.target.value })}
                        className="w-full bg-black border border-gray-800 rounded-xl p-2 text-blue-300 font-mono"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-gray-400 block mb-1">Primary Phone:</label>
                      <input
                        type="text"
                        value={auditDraft.primaryPhone}
                        onChange={(e) => setAuditDraft({ ...auditDraft, primaryPhone: e.target.value })}
                        className="w-full bg-black border border-gray-800 rounded-xl p-2 text-emerald-300 font-mono"
                      />
                    </div>
                  </div>
                  {(auditData.aiSuggestions?.realGbpSearchKeywords?.length > 0 || auditData.aiSuggestions?.googleTrendingKeywords?.length > 0 || auditData.aiSuggestions?.seoKeywords?.length > 0) && (
                    <div className="bg-black/50 border border-gray-800 rounded-xl p-3 space-y-2">
                      {auditData.aiSuggestions?.realGbpSearchKeywords?.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[10px] font-bold text-emerald-400">🔍 Google Live Search Keywords (Impressions):</span>
                          {auditData.aiSuggestions.realGbpSearchKeywords.map((item, i) => (
                            <span key={i} className="px-2 py-0.5 rounded-full bg-emerald-950/60 border border-emerald-500/30 text-emerald-200 text-[10px]">
                              {item.keyword}{item.impressions ? ` (${item.impressions})` : ''}
                            </span>
                          ))}
                        </div>
                      )}
                      {auditData.aiSuggestions?.googleTrendingKeywords?.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[10px] font-bold text-blue-400">📈 Google Search Trending Queries:</span>
                          {auditData.aiSuggestions.googleTrendingKeywords.map((kw, i) => (
                            <span key={i} className="px-2 py-0.5 rounded-full bg-blue-950/60 border border-blue-500/30 text-blue-200 text-[10px]">
                              {kw}
                            </span>
                          ))}
                        </div>
                      )}
                      {auditData.aiSuggestions?.seoKeywords?.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[10px] font-bold text-purple-300">🤖 AI Selected SEO Keywords (Auto-Saved &amp; Used in Posts):</span>
                          {auditData.aiSuggestions.seoKeywords.map((kw, i) => (
                            <span key={i} className="px-2 py-0.5 rounded-full bg-purple-950/60 border border-purple-500/30 text-purple-200 text-[10px]">
                              {kw}
                            </span>
                          ))}
                        </div>
                      )}
                      {auditData.aiSuggestions?.secondaryCategories?.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[10px] font-bold text-amber-300">🏷️ Secondary Categories:</span>
                          {auditData.aiSuggestions.secondaryCategories.map((cat, i) => (
                            <span key={i} className="px-2 py-0.5 rounded-full bg-amber-950/50 border border-amber-500/30 text-amber-200 text-[10px]">
                              {cat}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={handleApplyAuditFixes}
                    disabled={applyingAuditFix}
                    className="w-full py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 text-black font-black text-xs flex items-center justify-center gap-2 shadow-lg disabled:opacity-50"
                  >
                    <Save size={14} />
                    {applyingAuditFix ? 'Saving & Updating Google...' : 'Save & Apply AI Fixes (DealClose + Live Google Business Profile)'}
                  </button>

                  {/* AI Ready Content Pack: Weekly GBP Posts + Ready Q&A Seed */}
                  {auditData.aiSuggestions?.weeklyPostDrafts?.length > 0 && (
                    <div className="bg-black/60 border border-gray-800 rounded-xl p-3.5 space-y-2.5 mt-3">
                      <div className="text-xs font-black text-emerald-300 flex items-center justify-between">
                        <span>📣 AI Weekly Google Post Drafts ({auditData.aiSuggestions.weeklyPostDrafts.length} Ready)</span>
                        <span className="text-[10px] text-gray-400 font-normal">1-click me Posts tab par bhejein ya copy karein</span>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                        {auditData.aiSuggestions.weeklyPostDrafts.map((draft, i) => (
                          <div key={i} className="bg-[#0b0b12] border border-gray-800 rounded-xl p-2.5 flex flex-col justify-between gap-2">
                            <div
                              onClick={() => setExpandModal({
                                title: draft.title,
                                subtitle: `Weekly Google Post Draft (${draft.topicType || 'STANDARD'})`,
                                value: draft.summary || '',
                                editable: false
                              })}
                              className="cursor-pointer hover:opacity-90"
                            >
                              <div className="text-[11px] font-bold text-white mb-1 flex items-center justify-between gap-1">
                                <span>{draft.title}</span>
                                <Maximize2 size={10} className="text-emerald-400 shrink-0" />
                              </div>
                              <p className="text-[10px] text-gray-300 whitespace-pre-line leading-relaxed">{draft.summary}</p>
                            </div>
                            <div className="flex gap-1.5 pt-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setPostDraft((prev) => ({
                                    ...prev,
                                    topic: draft.title,
                                    summary: draft.summary,
                                    topicType: draft.topicType || 'STANDARD'
                                  }));
                                  setActiveTab('posts');
                                  toast.success('Post draft loaded! Review & Publish to Google.');
                                }}
                                className="flex-1 py-1.5 rounded-lg bg-emerald-600/20 border border-emerald-500/40 text-emerald-300 font-bold text-[10px]"
                              >
                                Use in Posts ➔
                              </button>
                              <button
                                type="button"
                                onClick={() => handleCopy(draft.title, draft.summary)}
                                className="px-2 py-1.5 rounded-lg bg-gray-900 border border-gray-700 text-gray-200 text-[10px]"
                              >
                                <Copy size={11} />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {auditData.aiSuggestions?.suggestedQaPairs?.length > 0 && (
                    <div className="bg-black/60 border border-gray-800 rounded-xl p-3.5 space-y-2 mt-2">
                      <div className="text-xs font-black text-purple-300">❓ Ready Google Profile Q&amp;A Seed (Copy &amp; Post on Google)</div>
                      <div className="space-y-2">
                        {auditData.aiSuggestions.suggestedQaPairs.map((qa, i) => (
                          <div
                            key={i}
                            onClick={() => setExpandModal({
                              title: `Google Profile Q&A #${i + 1}`,
                              subtitle: 'Customer ke sawal aur SEO jawab',
                              value: `Q: ${qa.question}\n\nA: ${qa.answer}`,
                              editable: false
                            })}
                            className="bg-[#0b0b12] hover:bg-black border border-gray-800 hover:border-purple-500/40 rounded-lg p-2.5 flex items-start justify-between gap-2 cursor-pointer transition-colors"
                          >
                            <div className="text-[11px]">
                              <div className="font-bold text-white">Q: {qa.question}</div>
                              <div className="text-gray-400 mt-0.5">A: {qa.answer}</div>
                            </div>
                            <button
                              type="button"
                              onClick={(e) => { e.stopPropagation(); handleCopy('Q&A', `Q: ${qa.question}\nA: ${qa.answer}`); }}
                              className="px-2 py-1 rounded-lg bg-gray-900 border border-gray-700 text-gray-300 shrink-0"
                            >
                              <Copy size={11} />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="text-center py-8 text-xs text-gray-400">Running AI Profile Checkup...</div>
            )}
          </div>
        )}

        {/* TAB 3: LIVE REVIEWS & AI AUTO-REPLY */}
        {activeTab === 'reviews' && (
          <div className="space-y-4">
            <div className="bg-[#101018] border border-gray-800 rounded-2xl p-4 md:p-5 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-gray-800 pb-3">
                <div>
                  <h2 className="text-sm font-black text-white flex items-center gap-1.5">
                    <MessageSquare size={15} className="text-amber-400" />
                    Customer Google Reviews &amp; AI Reply
                  </h2>
                  <p className="text-[11px] text-gray-400">
                    Har customer review par AI se polite Hinglish/English reply likhwayein aur 1 click me Google par reply post karein.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <select
                    value={replyLanguage}
                    onChange={(e) => setReplyLanguage(e.target.value)}
                    className="bg-black border border-gray-700 rounded-xl px-2.5 py-1.5 text-xs text-white"
                  >
                    <option value="Hinglish">Hinglish Reply</option>
                    <option value="English">English Reply</option>
                    <option value="Hindi">Hindi Reply</option>
                  </select>
                  <button
                    type="button"
                    onClick={handleLoadReviews}
                    disabled={loadingReviews}
                    className="px-3.5 py-1.5 rounded-xl bg-amber-500 text-black font-black text-xs flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <RefreshCw size={12} className={loadingReviews ? 'animate-spin' : ''} />
                    {loadingReviews ? 'Loading...' : 'Refresh Reviews'}
                  </button>
                </div>
              </div>

              {reviewsList.length > 0 ? (
                <div className="space-y-3">
                  {reviewsList.map((rev) => {
                    const rid = rev.reviewId || rev.name?.split('/').pop();
                    const draftText = reviewDrafts[rid] || '';
                    return (
                      <div key={rid} className="bg-black/60 border border-gray-800 rounded-xl p-3.5 space-y-2.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <div className="font-bold text-white">{rev.reviewer?.displayName || 'Google Customer'}</div>
                          <span className="px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-300 font-bold text-[10px]">
                            {rev.starRating || '5★'}
                          </span>
                        </div>
                        {rev.comment && <p className="text-gray-300 leading-relaxed">{rev.comment}</p>}
                        {rev.reviewReply?.comment && (
                          <div className="p-2.5 rounded-lg bg-emerald-950/30 border border-emerald-500/30 text-[11px] text-emerald-200">
                            <strong>Your Published Reply:</strong> {rev.reviewReply.comment}
                          </div>
                        )}
                        <div className="space-y-2 pt-1">
                          <textarea
                            rows={2}
                            placeholder="AI se reply generate karein ya khud likhein..."
                            value={draftText}
                            onChange={(e) => setReviewDrafts({ ...reviewDrafts, [rid]: e.target.value })}
                            className="w-full bg-[#09090f] border border-gray-800 rounded-xl p-2 text-white text-xs"
                          />
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              disabled={generatingReplyId === rid}
                              onClick={() => handleGenerateAiReply(rid, {
                                reviewerName: rev.reviewer?.displayName || 'Customer',
                                starRating: rev.starRating,
                                comment: rev.comment || ''
                              })}
                              className="px-3 py-1.5 rounded-lg bg-purple-600/25 border border-purple-500/40 text-purple-200 font-bold text-[11px] flex items-center gap-1"
                            >
                              <Sparkles size={12} /> {generatingReplyId === rid ? 'Writing...' : '✨ AI Reply Draft'}
                            </button>
                            <button
                              type="button"
                              disabled={postingReplyId === rid || !draftText.trim()}
                              onClick={() => handlePostLiveReviewReply(rev)}
                              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[11px] flex items-center gap-1 disabled:opacity-40"
                            >
                              <Send size={12} /> {postingReplyId === rid ? 'Posting...' : 'Publish Reply to Google'}
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="bg-black/50 border border-amber-500/30 rounded-xl p-4 text-xs text-gray-300 space-y-2.5">
                  <div>
                    {gbpStatus.connected
                      ? '⏳ Abhi Google Reviews API approval (Case 0-5320000042515, 7–10 business days) pending hone ke kaaran purane Google Reviews yahan API se load nahi ho rahe hain. Approve hote hi aapke saare purane aur naye reviews yahan live dikhenge!'
                      : 'Live reviews dekhne aur direct reply karne ke liye upar "Connect Google Business Account" par click karein.'}
                  </div>
                  {form.mapsUrl && (
                    <button
                      type="button"
                      onClick={() => openExternalLink(resolveMapsDirectionsUrl(form.mapsUrl, form.businessName, form.address))}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600/25 border border-blue-500/40 text-blue-200 font-bold text-[11px]"
                    >
                      <ExternalLink size={12} /> Google Maps par Purane Reviews Dekhein ↗
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Instant AI Reply Helper for any Pasted Review */}
            <div className="bg-[#101018] border border-purple-500/30 rounded-2xl p-4 md:p-5 space-y-3 text-xs">
              <div className="font-black text-white flex items-center gap-1.5">
                <Sparkles size={14} className="text-purple-400" />
                Instant AI Review Reply Writer (Kisi Bhi Review ke Liye)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  placeholder="Customer Name (e.g. Rahul)"
                  value={manualReview.reviewerName}
                  onChange={(e) => setManualReview({ ...manualReview, reviewerName: e.target.value })}
                  className="bg-black border border-gray-800 rounded-xl p-2 text-white sm:col-span-2"
                />
                <select
                  value={manualReview.starRating}
                  onChange={(e) => setManualReview({ ...manualReview, starRating: e.target.value })}
                  className="bg-black border border-gray-800 rounded-xl p-2 text-amber-300"
                >
                  <option value="5">5 Stars ⭐⭐⭐⭐⭐</option>
                  <option value="4">4 Stars ⭐⭐⭐⭐</option>
                  <option value="3">3 Stars ⭐⭐⭐</option>
                  <option value="2">2 Stars ⭐⭐</option>
                  <option value="1">1 Star ⭐</option>
                </select>
              </div>
              <textarea
                rows={2}
                placeholder="Customer ka Google Review yahan paste karein..."
                value={manualReview.comment}
                onChange={(e) => setManualReview({ ...manualReview, comment: e.target.value })}
                className="w-full bg-black border border-gray-800 rounded-xl p-2.5 text-white"
              />
              <button
                type="button"
                disabled={generatingReplyId === 'manual'}
                onClick={() => handleGenerateAiReply('manual', {
                  reviewerName: manualReview.reviewerName || 'Customer',
                  starRating: manualReview.starRating,
                  comment: manualReview.comment
                })}
                className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-bold flex items-center gap-1.5 disabled:opacity-50"
              >
                <Sparkles size={13} /> {generatingReplyId === 'manual' ? 'Generating AI Reply...' : 'Generate AI Reply'}
              </button>
              {manualReview.aiReply && (
                <div className="bg-black/70 border border-emerald-500/40 rounded-xl p-3 space-y-2">
                  <p className="text-emerald-200 whitespace-pre-wrap">{manualReview.aiReply}</p>
                  <button
                    type="button"
                    onClick={() => handleCopy('AI Review Reply', manualReview.aiReply)}
                    className="px-3 py-1 rounded-lg bg-emerald-600 text-white font-bold text-[11px] flex items-center gap-1"
                  >
                    <Copy size={11} /> Copy Reply
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 4: GOOGLE BUSINESS POSTS & IG CROSS-POST */}
        {activeTab === 'posts' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <form onSubmit={handlePublishGbpPost} className="bg-[#101018] border border-gray-800 rounded-2xl p-4 md:p-5 space-y-3 text-xs">
              <div className="flex items-center justify-between border-b border-gray-800 pb-2.5">
                <h2 className="text-sm font-black text-white flex items-center gap-1.5">
                  <Megaphone size={15} className="text-emerald-400" />
                  Create &amp; Publish Google Business Post
                </h2>
                <button
                  type="button"
                  disabled={generatingPostDraft}
                  onClick={() => handleDraftGbpPostFromAi()}
                  className="px-3 py-1.5 rounded-xl bg-purple-600/30 border border-purple-500/40 text-purple-200 font-bold flex items-center gap-1"
                >
                  <Sparkles size={12} /> {generatingPostDraft ? 'Writing...' : 'AI Write Post'}
                </button>
              </div>
              <div className="bg-emerald-950/30 border border-emerald-500/30 rounded-xl px-3 py-2 text-[10px] text-emerald-200">
                🛡️ <strong>GBP Anti-Ban Guard Active:</strong> Instagram #hashtags, @mentions, raw links/phone numbers aur risky spam words publish se pehle automatically clean/block hote hain taaki Google account safe rahe.
              </div>

              <input
                type="text"
                placeholder="Topic / Offer (e.g. Asian Paints Monsoon Sale 15% Off)"
                value={postDraft.topic}
                onChange={(e) => setPostDraft({ ...postDraft, topic: e.target.value })}
                className="w-full bg-black border border-gray-800 rounded-xl p-2.5 text-white"
              />
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-gray-400">Google Business Post Content:</span>
                <button
                  type="button"
                  onClick={() => setExpandModal({
                    title: 'Google Business Post Draft',
                    subtitle: 'Post text ko bade popup me aaram se padhein ya edit karein',
                    value: postDraft.summary || '',
                    editable: true,
                    maxLength: 1500,
                    onApply: (val) => setPostDraft((prev) => ({ ...prev, summary: val }))
                  })}
                  className="text-[10px] text-emerald-300 hover:text-emerald-200 font-bold flex items-center gap-1"
                >
                  <Maximize2 size={11} /> Bada View / Edit
                </button>
              </div>
              <textarea
                rows={4}
                placeholder="Google Business Post text (AI Write dabayein ya khud likhein)..."
                value={postDraft.summary}
                onChange={(e) => setPostDraft({ ...postDraft, summary: e.target.value })}
                className="w-full bg-black border border-gray-800 rounded-xl p-2.5 text-white"
              />
              <input
                type="text"
                placeholder="Photo URL (Optional — neeche Background Poster ya Shop Photo chunein)"
                value={postDraft.mediaUrl}
                onChange={(e) => setPostDraft({ ...postDraft, mediaUrl: e.target.value })}
                className="w-full bg-black border border-gray-800 rounded-xl p-2 text-blue-300 font-mono"
              />

              {/* Background Poster Templates & Shop Photos Strip */}
              <div className="bg-black/60 border border-gray-800 rounded-xl p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-black text-amber-300">🎨 Background Poster Templates &amp; Shop Photos</span>
                  {generatingPoster && <span className="text-[10px] text-purple-300 font-bold">Poster ban raha hai...</span>}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { id: 'emerald', label: 'Emerald Offer', badge: 'SPECIAL OFFER', bg1: '#064e3b', bg2: '#022c22', accent: '#34d399', text: '#ffffff' },
                    { id: 'saffron', label: 'Festive Sale', badge: 'FESTIVE DEAL', bg1: '#7c2d12', bg2: '#431407', accent: '#fbbf24', text: '#ffffff' },
                    { id: 'midnight', label: 'Midnight Stock', badge: 'FRESH STOCK', bg1: '#1e1b4b', bg2: '#09090b', accent: '#38bdf8', text: '#ffffff' },
                    { id: 'gold', label: 'Royal Trust', badge: 'TRUSTED STORE', bg1: '#27272a', bg2: '#09090b', accent: '#facc15', text: '#ffffff' }
                  ].map((th) => (
                    <button
                      key={th.id}
                      type="button"
                      disabled={generatingPoster}
                      onClick={() => handleGeneratePosterBackground(th)}
                      className="px-2.5 py-1.5 rounded-lg border border-gray-700 hover:border-amber-400 text-[10px] font-bold text-white flex items-center gap-1.5 bg-[#12121c] disabled:opacity-50"
                    >
                      <span className="w-3 h-3 rounded-full shrink-0" style={{ background: `linear-gradient(135deg, ${th.bg1}, ${th.accent})` }} />
                      {th.label}
                    </button>
                  ))}
                  {activeMediaSnapshot.coverPhoto && (
                    <button
                      type="button"
                      onClick={() => setPostDraft((prev) => ({ ...prev, mediaUrl: activeMediaSnapshot.coverPhoto }))}
                      className="px-2.5 py-1.5 rounded-lg border border-emerald-500/40 bg-emerald-950/40 text-emerald-200 text-[10px] font-bold"
                    >
                      📸 Use Shop Cover
                    </button>
                  )}
                  {activeMediaSnapshot.gbpPhotos[0] && (
                    <button
                      type="button"
                      onClick={() => setPostDraft((prev) => ({ ...prev, mediaUrl: activeMediaSnapshot.gbpPhotos[0].url || activeMediaSnapshot.gbpPhotos[0] }))}
                      className="px-2.5 py-1.5 rounded-lg border border-purple-500/40 bg-purple-950/40 text-purple-200 text-[10px] font-bold"
                    >
                      🏪 Use Store Photo
                    </button>
                  )}
                </div>
              </div>

              {/* Live Google Maps Post Preview Card */}
              <div className="bg-[#0b0b12] border border-blue-500/30 rounded-xl p-3 space-y-2">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="font-black text-blue-300 uppercase tracking-wider">👁️ Live Preview (Sirf Dekhne Ke Liye — Google Par Aisa Dikhega)</span>
                  <span className="text-gray-400">{postDraft.topicType}</span>
                </div>
                {(postDraft.summary.trim() || postDraft.mediaUrl.trim()) ? (
                  <div className="bg-white text-gray-900 rounded-xl overflow-hidden shadow-md">
                    {postDraft.mediaUrl ? (
                      <img src={postDraft.mediaUrl} alt="Google Post Preview" className="w-full h-44 object-cover bg-gray-100" />
                    ) : null}
                    <div className="p-3 space-y-2">
                      <div className="flex items-center gap-2">
                        {activeMediaSnapshot.logo ? (
                          <img src={activeMediaSnapshot.logo} alt="Logo" className="w-7 h-7 rounded-full object-cover border" />
                        ) : (
                          <div className="w-7 h-7 rounded-full bg-amber-500 text-black font-black flex items-center justify-center text-xs">
                            {(form.businessName || 'G')[0]}
                          </div>
                        )}
                        <div>
                          <div className="text-xs font-black text-gray-900 leading-tight">{form.businessName || 'Your Store'}</div>
                          <div className="text-[10px] text-gray-500">Preview • Google Business Post</div>
                        </div>
                      </div>
                      <p className="text-[11px] text-gray-800 whitespace-pre-line leading-relaxed">
                        {postDraft.summary}
                      </p>
                      <div className="pt-1 flex items-center justify-between">
                        <button
                          type="button"
                          onClick={() => openExternalLink(postDraft.ctaUrl || digitalCardUrl)}
                          className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-blue-600 hover:bg-blue-700 text-white text-[10px] font-bold"
                        >
                          {postDraft.ctaType === 'ORDER' ? 'Order Online' : postDraft.ctaType === 'CALL' ? 'Call Now' : postDraft.ctaType === 'SHOP' ? 'Shop' : 'Learn More'} ↗
                        </button>
                        <span className="text-[9px] text-gray-400">Live Preview</span>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="text-[11px] text-gray-400 py-2">
                    Upar <strong>AI Write Post</strong> dabayein ya koi <strong>Background Poster Theme</strong> chunein — taiyar post Google par kaisa dikhega woh yahan live dikhega.
                  </div>
                )}
              </div>

              <div className="grid grid-cols-3 gap-2">
                <select
                  value={postDraft.ctaType}
                  onChange={(e) => setPostDraft({ ...postDraft, ctaType: e.target.value })}
                  className="bg-black border border-gray-800 rounded-xl p-2 text-white"
                >
                  <option value="LEARN_MORE">Learn More</option>
                  <option value="ORDER">Order Online</option>
                  <option value="CALL">Call Now</option>
                  <option value="SHOP">Shop</option>
                </select>
                <input
                  type="text"
                  placeholder="CTA Link (Digital Card URL)"
                  value={postDraft.ctaUrl || digitalCardUrl}
                  onChange={(e) => setPostDraft({ ...postDraft, ctaUrl: e.target.value })}
                  className="col-span-2 bg-black border border-gray-800 rounded-xl p-2 text-emerald-300 font-mono"
                />
              </div>

              <div className="flex gap-2">
                <button
                  type="submit"
                  disabled={publishingPost}
                  className="flex-1 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 text-black font-black flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  <Send size={13} /> {publishingPost ? 'Publishing...' : 'Publish to Google Business Profile'}
                </button>
                <button
                  type="button"
                  onClick={() => handleCopy('GBP Post Text', postDraft.summary)}
                  className="px-3 py-2.5 rounded-xl bg-gray-900 border border-gray-700 text-white font-bold"
                >
                  <Copy size={13} />
                </button>
              </div>
            </form>

            {/* Cross-post from Instagram / DealClose Posts */}
            <div className="bg-[#101018] border border-gray-800 rounded-2xl p-4 md:p-5 space-y-3 text-xs">
              <div className="font-black text-white flex items-center justify-between border-b border-gray-800 pb-2.5">
                <span>📸 Cross-Post Instagram Posts to Google Business</span>
                <span className="text-[10px] text-gray-400">{gbpStatus.recentSocialPosts?.length || 0} recent posts</span>
              </div>

              {gbpStatus.recentSocialPosts?.length > 0 ? (
                <div className="space-y-2.5 max-h-96 overflow-y-auto pr-1">
                  {gbpStatus.recentSocialPosts.map((p) => (
                    <div key={p._id} className="bg-black/60 border border-gray-800 rounded-xl p-2.5 flex items-center gap-3">
                      {p.mediaUrl && (
                        <img src={p.mediaUrl} alt="Post" className="w-14 h-14 rounded-lg object-cover shrink-0 bg-gray-900" />
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="text-[11px] text-gray-200 line-clamp-2">{p.caption || 'Social Post'}</p>
                        <button
                          type="button"
                          onClick={() => handleDraftGbpPostFromAi({
                            topic: 'Convert Instagram post for Google Business Profile',
                            sourceCaption: p.caption,
                            mediaUrl: p.mediaUrl
                          })}
                          className="mt-1.5 px-2.5 py-1 rounded-lg bg-amber-500/20 border border-amber-500/40 text-amber-300 font-bold text-[10px]"
                        >
                          ✨ Load &amp; Format for Google Post →
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-gray-400 py-4">Abhi koi Instagram/DealClose post nahi mila. Left side me AI Write se naya Google Post banayein!</div>
              )}

              {(savedGbpPosts.length > 0 || liveLocalPosts.length > 0) && (
                <div className="pt-2 border-t border-gray-800 space-y-2">
                  <div className="text-[11px] font-bold text-emerald-300">
                    📌 Saved &amp; Live Google Posts ({liveLocalPosts.length + savedGbpPosts.length})
                  </div>
                  {savedGbpPosts.slice(0, 6).map((sp, idx) => (
                    <div key={sp.id || idx} className="bg-black/60 border border-gray-800 rounded-xl p-2.5 flex items-start gap-2.5">
                      {sp.mediaUrl && (
                        <img src={sp.mediaUrl} alt="Saved GBP Post" className="w-12 h-12 rounded-lg object-cover shrink-0 bg-gray-900" />
                      )}
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-bold text-white text-[11px] truncate">{sp.topic || 'Store Update'}</span>
                          <span className={`text-[9px] px-1.5 py-0.5 rounded font-bold shrink-0 ${
                            sp.status === 'published' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-300'
                          }`}>
                            {sp.status === 'published' ? '✅ Live on Google' : '⏳ Queued (GBP Quota)'}
                          </span>
                        </div>
                        <p className="text-[10px] text-gray-300 line-clamp-2">{sp.summary}</p>
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => setExpandModal({
                              title: sp.topic || 'Saved Google Post',
                              subtitle: sp.status === 'published' ? '✅ Live on Google' : '⏳ Queued in DealClose AI',
                              value: sp.summary || '',
                              editable: false
                            })}
                            className="px-2 py-0.5 rounded bg-gray-900 border border-gray-700 text-gray-200 text-[10px]"
                          >
                            Bada View
                          </button>
                          <button
                            type="button"
                            onClick={() => setPostDraft((prev) => ({
                              ...prev,
                              topic: sp.topic || '',
                              summary: sp.summary || '',
                              mediaUrl: sp.mediaUrl || prev.mediaUrl,
                              topicType: sp.topicType || 'STANDARD',
                              ctaType: sp.ctaType || 'LEARN_MORE'
                            }))}
                            className="px-2 py-0.5 rounded bg-emerald-600/20 border border-emerald-500/40 text-emerald-300 text-[10px]"
                          >
                            Load in Editor
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                  {liveLocalPosts.slice(0, 4).map((lp, idx) => (
                    <div key={lp.name || idx} className="bg-black/50 border border-emerald-500/30 rounded-xl p-2 text-[11px] text-gray-300">
                      <p className="line-clamp-2">{lp.summary}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 5 (PHASE 2): COMPETITORS BENCHMARK, MAP TOP-3 RANK ESTIMATOR & CITATIONS */}
        {activeTab === 'rank_phase2' && (
          <div className="space-y-4">
            <div className="bg-[#101018] border border-gray-800 rounded-2xl p-4 md:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-black text-white">🏆 Local Competitors, Map Top-3 Rank &amp; Citations Tracker</h2>
                  <p className="text-[11px] text-gray-400">
                    Dekhein aapki city ke top shops se aap kitne reviews piche hain, kin keywords par Top-3 me aane ke chance hain, aur kis directory par naam listed hai.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => loadPhase2Insights(activeWorkspaceId || 'main')}
                  disabled={loadingPhase2}
                  className="px-3 py-1.5 rounded-xl bg-amber-500 text-black font-black text-xs flex items-center gap-1.5 disabled:opacity-50"
                >
                  <RefreshCw size={12} className={loadingPhase2 ? 'animate-spin' : ''} />
                  {loadingPhase2 ? 'Scanning Maps...' : 'Refresh Competitors & Rank'}
                </button>
              </div>

              {phase2Data ? (
                <div className="space-y-5">
                  {/* Benchmark Banner */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center text-xs">
                    <div className="bg-black/60 border border-gray-800 rounded-xl p-3">
                      <div className="text-lg font-black text-amber-300">{phase2Data.selfBenchmark?.rating || 0}★</div>
                      <div className="text-[10px] text-gray-400">Your Google Rating</div>
                    </div>
                    <div className="bg-black/60 border border-gray-800 rounded-xl p-3">
                      <div className="text-lg font-black text-white">{phase2Data.selfBenchmark?.reviewCount || 0}</div>
                      <div className="text-[10px] text-gray-400">Your Reviews</div>
                    </div>
                    <div className="bg-black/60 border border-gray-800 rounded-xl p-3">
                      <div className="text-lg font-black text-rose-300">{phase2Data.selfBenchmark?.reviewsNeededForTopSpot || 0}+</div>
                      <div className="text-[10px] text-gray-400">Reviews Needed for #1 Spot</div>
                    </div>
                    <div className="bg-black/60 border border-gray-800 rounded-xl p-3">
                      <div className="text-lg font-black text-emerald-400">{phase2Data.citationsScorePct || 0}%</div>
                      <div className="text-[10px] text-gray-400">Citations Match Score</div>
                    </div>
                  </div>

                  {/* Top Local Competitors */}
                  <div className="bg-black/50 border border-gray-800 rounded-xl p-3.5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-black text-amber-300 flex flex-wrap items-center gap-2">
                          <span>🥇 Top Local Google Maps Competitors (Same City &amp; Niche)</span>
                          {phase2Data.competitorSource && phase2Data.competitorSource !== 'none' && (
                            <span className="text-[9px] px-2 py-0.5 rounded-full bg-emerald-950/60 border border-emerald-500/30 text-emerald-300 font-bold">
                              {phase2Data.competitorSource === 'google_places_api' ? 'Google Places Live' : 'SerpAPI Maps Live'}
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-gray-400">Kisi bhi shop par click karke phone, timing, category aur poora address dekhein</div>
                      </div>
                    </div>

                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        loadPhase2Insights(activeWorkspaceId || 'main', compSearchQuery);
                      }}
                      className="flex flex-col sm:flex-row gap-2"
                    >
                      <input
                        type="text"
                        value={compSearchQuery}
                        onChange={(e) => setCompSearchQuery(e.target.value)}
                        placeholder="e.g. Paint store in Sarangarh, Chhattisgarh"
                        className="flex-1 bg-black border border-gray-700 rounded-xl px-3 py-1.5 text-[11px] text-white focus:outline-none focus:border-amber-500"
                      />
                      <button
                        type="submit"
                        disabled={loadingPhase2}
                        className="px-3 py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 font-bold text-[11px] shrink-0 disabled:opacity-50"
                      >
                        {loadingPhase2 ? 'Searching...' : 'Search Competitors 🔍'}
                      </button>
                    </form>

                    {phase2Data.competitors?.length > 0 ? (
                      <div className="space-y-2">
                        {phase2Data.competitors.map((comp) => (
                          <div
                            key={comp.placeId || comp.name}
                            onClick={() => setExpandModal({
                              title: `#${comp.rank} ${comp.name}`,
                              subtitle: `Google Rating: ${comp.rating || '-'}★ (${comp.reviewCount} reviews)${comp.category ? ` · ${comp.category}` : ''}`,
                              value: `Shop Name: ${comp.name}\nCategory: ${comp.category || 'N/A'}\nAddress / City: ${comp.address || 'Not listed by Google'}\nPhone: ${comp.phoneNumber || 'N/A'}\nTimings: ${comp.openingHours || 'N/A'}\nRating: ${comp.rating || '-'}★ (${comp.reviewCount} reviews)\nComparison vs Your Shop: ${comp.reviewsDiff > 0 ? `Inke paas aapse ${comp.reviewsDiff} zyada reviews hain` : `Aap inse ${Math.abs(comp.reviewsDiff)} reviews aage hain`}${comp.website ? `\nWebsite: ${comp.website}` : ''}${comp.mapsUrl ? `\n\nGoogle Maps Link:\n${comp.mapsUrl}` : ''}`,
                              editable: false
                            })}
                            className="bg-[#0b0b12] hover:bg-black border border-gray-800 hover:border-amber-500/40 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs cursor-pointer transition-colors"
                          >
                            <div className="w-full sm:flex-1 min-w-0">
                              <div className="font-bold text-white flex items-center gap-1.5 leading-snug">
                                <span className="break-words">#{comp.rank} {comp.name}</span>
                                <Maximize2 size={10} className="text-gray-500 shrink-0" />
                              </div>
                              {comp.category && (
                                <div className="text-[10px] text-purple-300 mt-0.5">{comp.category}</div>
                              )}
                              <div className="text-[11px] text-gray-400 break-words mt-1 leading-relaxed">
                                📍 {comp.address || 'City/Address Google Maps link me dekhein'}
                              </div>
                              {(comp.phoneNumber || comp.openingHours) && (
                                <div className="text-[10px] text-gray-500 mt-0.5 flex flex-wrap gap-2">
                                  {comp.phoneNumber && <span>📞 {comp.phoneNumber}</span>}
                                  {comp.openingHours && <span>🕒 {comp.openingHours}</span>}
                                </div>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 shrink-0 text-[11px]">
                              <span className="px-2 py-0.5 rounded-lg bg-amber-500/15 text-amber-300 font-bold whitespace-nowrap">
                                {comp.rating || '-'}★ ({comp.reviewCount} reviews)
                              </span>
                              <span className={`px-2 py-0.5 rounded-lg font-bold whitespace-nowrap ${
                                comp.reviewsDiff > 0 ? 'bg-rose-950/60 text-rose-300' : 'bg-emerald-950/60 text-emerald-300'
                              }`}>
                                {comp.reviewsDiff > 0 ? `-${comp.reviewsDiff} behind` : `+${Math.abs(comp.reviewsDiff)} ahead`}
                              </span>
                              {comp.mapsUrl && (
                                <button
                                  type="button"
                                  onClick={(e) => { e.stopPropagation(); openExternalLink(comp.mapsUrl); }}
                                  className="px-2 py-0.5 rounded-lg bg-blue-600/20 border border-blue-500/40 text-blue-300 font-bold text-[10px] flex items-center gap-1 whitespace-nowrap"
                                >
                                  Maps <ExternalLink size={10} />
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="text-[11px] text-gray-400">Abhi competitors load nahi hue — shop city aur Google Places key check karke Refresh dabayein.</div>
                    )}
                  </div>

                  {/* Map Top-3 Rank Estimator + Saved Keywords Checker */}
                  <div className="bg-black/50 border border-gray-800 rounded-xl p-3.5 space-y-3">
                    <div>
                      <div className="text-xs font-black text-blue-300">📍 City/Area Map Top-3 Rank Estimator (Keyword Visibility)</div>
                      <p className="text-[10px] text-gray-400 mt-0.5">
                        Yeh % batata hai ki jab customer aapke shehar me yeh keyword search karta hai toh aapki Profile Strength (Rating + Reviews + Description me Keyword Match) kitne % strong hai — 75%+ hone par Top-3 Map Pack me aane ke chances sabse zyada hote hain!
                      </p>
                    </div>

                    {/* Currently Saved SEO Keywords in Your Profile */}
                    {(() => {
                      const isMainWs = !activeWorkspaceId || activeWorkspaceId === 'main';
                      const wsObj = !isMainWs ? (dbUser?.workspaces || []).find((w) => String(w._id) === String(activeWorkspaceId)) : null;
                      const savedKws = (wsObj?.digitalCardConfig?.seoKeywords || dbUser?.digitalCardConfig?.seoKeywords || []).filter(Boolean);
                      return (
                        <div className="bg-[#0b0b12] border border-purple-500/30 rounded-xl p-2.5 space-y-1.5">
                          <div className="flex items-center justify-between text-[10px]">
                            <span className="font-black text-purple-300">
                              ✅ Aapke Profile Me Abhi Saved SEO Keywords ({savedKws.length})
                            </span>
                            <span className="text-gray-400">Add karte hi yahan turant dikhenge</span>
                          </div>
                          {savedKws.length > 0 ? (
                            <div className="flex flex-wrap gap-1.5">
                              {savedKws.map((sk, idx) => (
                                <span key={idx} className="px-2 py-0.5 rounded-full bg-purple-950/60 border border-purple-500/40 text-purple-200 text-[10px] font-semibold">
                                  ✓ {sk}
                                </span>
                              ))}
                            </div>
                          ) : (
                            <div className="text-[10px] text-gray-500">
                              Abhi koi keyword explicitly saved nahi hai — neeche kisi bhi keyword par "+ Profile Me Add Karein" dabayein ya AI Audit save karein.
                            </div>
                          )}
                        </div>
                      );
                    })()}

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      {(phase2Data.keywordRankEstimates || []).map((item) => {
                        const isMainWs = !activeWorkspaceId || activeWorkspaceId === 'main';
                        const wsObj = !isMainWs ? (dbUser?.workspaces || []).find((w) => String(w._id) === String(activeWorkspaceId)) : null;
                        const savedKws = (wsObj?.digitalCardConfig?.seoKeywords || dbUser?.digitalCardConfig?.seoKeywords || []).filter(Boolean);
                        const alreadyAdded = savedKws.some((k) => k.toLowerCase() === item.keyword.toLowerCase());
                        return (
                          <div
                            key={item.keyword}
                            onClick={() => setExpandModal({
                              title: `Keyword: "${item.keyword}"`,
                              subtitle: `Visibility Score: ${item.estimatedScore}% · Profile Text Match: ${item.relevancePct ?? 0}%`,
                              value: `Status: ${item.tier}\n\nIska Matlab:\n- Aapki profile rating (${phase2Data.selfBenchmark?.rating || 0}★), reviews (${phase2Data.selfBenchmark?.reviewCount || 0}), aur description/category match ko milakar yeh ${item.estimatedScore}% visibility score bana hai.\n\nNext Action:\n${item.actionTip}`,
                              editable: false
                            })}
                            className="bg-[#0b0b12] hover:bg-black border border-gray-800 hover:border-blue-500/40 rounded-xl p-3 space-y-1.5 cursor-pointer transition-colors"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-bold text-white truncate">"{item.keyword}"</span>
                              <span className="text-[10px] font-black text-amber-300 shrink-0">{item.estimatedScore}%</span>
                            </div>
                            <div className="text-[10px] font-bold text-emerald-300">{item.tier}</div>
                            <div className="text-[10px] text-gray-400">{item.actionTip}</div>
                            <div className="pt-1 flex items-center justify-between gap-2">
                              <button
                                type="button"
                                disabled={alreadyAdded || applyingAuditFix}
                                onClick={async (e) => {
                                  e.stopPropagation();
                                  const nextKws = Array.from(new Set([...savedKws, item.keyword]));
                                  setApplyingAuditFix(true);
                                  try {
                                    await api.post('/gbp/apply-profile-fix', {
                                      workspaceId: activeWorkspaceId || 'main',
                                      seoKeywords: nextKws,
                                      pushToGoogle: false
                                    });
                                    toast.success(`"${item.keyword}" aapke profile SEO keywords me add ho gaya! ✅`);
                                    await Promise.all([loadUserProfile(), loadPhase2Insights(activeWorkspaceId || 'main')]);
                                  } catch (err) {
                                    toast.error(err.response?.data?.message || 'Keyword add fail hua.');
                                  } finally {
                                    setApplyingAuditFix(false);
                                  }
                                }}
                                className={`px-2.5 py-1 rounded-lg text-[10px] font-bold ${
                                  alreadyAdded
                                    ? 'bg-emerald-950/60 border border-emerald-500/30 text-emerald-300 cursor-default'
                                    : 'bg-blue-600 hover:bg-blue-500 text-white'
                                }`}
                              >
                                {alreadyAdded ? '✅ Profile Me Added Hai' : '+ Profile Me Add Karein'}
                              </button>
                              <span className="text-[9px] text-gray-500 flex items-center gap-0.5">
                                <Maximize2 size={9} /> Details
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Multi-Directory Citations Checklist */}
                  <div className="bg-black/50 border border-gray-800 rounded-xl p-3.5 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-black text-purple-300">📚 Multi-Directory Citations Checklist (Justdial, IndiaMART, Sulekha)</div>
                        <p className="text-[10px] text-gray-400">Jab Google Maps ke alawa Justdial, IndiaMART, Sulekha par bhi aapka same Naam, Address aur Phone (NAP) hota hai, toh Google trust badhakar ranking upar karta hai.</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleSaveCitations(phase2Data.citations || [])}
                        disabled={savingCitations}
                        className="px-3 py-1.5 rounded-lg bg-purple-600 text-white text-[11px] font-bold disabled:opacity-50"
                      >
                        {savingCitations ? 'Saving...' : 'Save Citations ✅'}
                      </button>
                    </div>
                    <div className="space-y-2">
                      {(phase2Data.citations || []).map((cit, idx) => (
                        <div key={cit.key} className="bg-[#0b0b12] border border-gray-800 rounded-xl p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-bold text-white">{cit.name}</span>
                            {cit.searchUrl && (
                              <a
                                href={cit.searchUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="text-[10px] text-blue-400 underline flex items-center gap-0.5"
                              >
                                Check/List <ExternalLink size={10} />
                              </a>
                            )}
                          </div>
                          <div className="flex items-center gap-3 text-[11px]">
                            <label className="inline-flex items-center gap-1 cursor-pointer text-gray-300">
                              <input
                                type="checkbox"
                                checked={Boolean(cit.listed)}
                                onChange={(e) => {
                                  const next = [...phase2Data.citations];
                                  next[idx] = { ...cit, listed: e.target.checked };
                                  setPhase2Data({ ...phase2Data, citations: next });
                                }}
                                className="accent-emerald-500"
                              />
                              <span>Listed</span>
                            </label>
                            <label className="inline-flex items-center gap-1 cursor-pointer text-gray-300">
                              <input
                                type="checkbox"
                                checked={Boolean(cit.napMatched)}
                                onChange={(e) => {
                                  const next = [...phase2Data.citations];
                                  next[idx] = { ...cit, napMatched: e.target.checked };
                                  setPhase2Data({ ...phase2Data, citations: next });
                                }}
                                className="accent-purple-500"
                              />
                              <span>Phone/Address Same</span>
                            </label>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="text-center py-8 text-xs text-gray-400">
                  {loadingPhase2 ? 'Scanning local competitors & Map Top-3 signals...' : 'Click "Refresh Competitors & Rank" to scan your city!'}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Shop Logo, Exterior Cover & Store Photos Uploader Modal */}
        {photoModalOpen && (
          <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-[#101018] border border-amber-500/40 rounded-2xl max-w-2xl w-full p-5 space-y-4 max-h-[90vh] overflow-y-auto">
              <div className="flex items-center justify-between gap-2 border-b border-gray-800 pb-3">
                <div>
                  <h3 className="text-base font-black text-white flex items-center gap-2">
                    <Camera size={18} className="text-amber-400" />
                    Shop Logo, Exterior Cover &amp; Store Photos Upload
                  </h3>
                  <p className="text-[11px] text-gray-400">
                    Yeh photos aapke DealClose Profile &amp; Digital Card me turant save hote hain (aur GBP Quota approve hone par live Google Maps par bhi upload honge).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPhotoModalOpen(false)}
                  className="p-1.5 rounded-lg bg-gray-900 hover:bg-gray-800 text-gray-300"
                >
                  <X size={16} />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* 1. Business Logo */}
                <div className="bg-black/60 border border-gray-800 rounded-xl p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black text-white">1. Business Logo</span>
                    <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                      activeMediaSnapshot.logo ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-300'
                    }`}>
                      {activeMediaSnapshot.logo ? '✅ Set' : 'Missing'}
                    </span>
                  </div>
                  {activeMediaSnapshot.logo ? (
                    <img src={activeMediaSnapshot.logo} alt="Business Logo" className="w-20 h-20 rounded-xl object-cover border border-gray-700 bg-black" />
                  ) : (
                    <div className="w-20 h-20 rounded-xl border border-dashed border-gray-700 flex items-center justify-center text-[10px] text-gray-500">
                      No Logo
                    </div>
                  )}
                  <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-black text-xs font-black cursor-pointer">
                    <Upload size={13} />
                    {uploadingPhotoType === 'logo' ? 'Uploading Logo...' : activeMediaSnapshot.logo ? 'Change Logo' : 'Upload Logo'}
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      disabled={Boolean(uploadingPhotoType)}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) handleUploadGbpPhoto('logo', file, 'LOGO');
                        e.target.value = '';
                      }}
                    />
                  </label>
                </div>

                {/* 2. Shop Front / Exterior Cover Photo */}
                <div className="bg-black/60 border border-gray-800 rounded-xl p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black text-white">2. Shop Front / Cover Photo</span>
                    <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                      activeMediaSnapshot.coverPhoto ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-300'
                    }`}>
                      {activeMediaSnapshot.coverPhoto ? '✅ Set' : 'Missing'}
                    </span>
                  </div>
                  {activeMediaSnapshot.coverPhoto ? (
                    <img src={activeMediaSnapshot.coverPhoto} alt="Shop Cover" className="w-full h-20 rounded-xl object-cover border border-gray-700 bg-black" />
                  ) : (
                    <div className="w-full h-20 rounded-xl border border-dashed border-gray-700 flex items-center justify-center text-[10px] text-gray-500">
                      Upload Shop Board / Exterior Photo
                    </div>
                  )}
                  <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black text-xs font-black cursor-pointer">
                    <Upload size={13} />
                    {uploadingPhotoType === 'cover' ? 'Uploading Shop Photo...' : activeMediaSnapshot.coverPhoto ? 'Change Shop Cover' : 'Upload Shop Photo'}
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      disabled={Boolean(uploadingPhotoType)}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) handleUploadGbpPhoto('cover', file, 'COVER');
                        e.target.value = '';
                      }}
                    />
                  </label>
                </div>
              </div>

              {/* 3. Store / Interior / Product Gallery Photos (5+ goal) */}
              <div className="bg-black/60 border border-gray-800 rounded-xl p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-black text-white">3. Store Interior, Counter &amp; Stock Photos (Target: 5+ Photos)</div>
                    <div className="text-[10px] text-gray-400">Har 15-30 din me fresh photo dalne se Google Maps ranking fast badhti hai.</div>
                  </div>
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold cursor-pointer">
                    <Upload size={12} />
                    {uploadingPhotoType === 'gallery' ? 'Uploading...' : '+ Add Store Photos (Multiple)'}
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      className="hidden"
                      disabled={Boolean(uploadingPhotoType)}
                      onChange={(e) => {
                        if (e.target.files?.length) handleUploadGbpPhoto('gallery', e.target.files, 'EXTERIOR');
                        e.target.value = '';
                      }}
                    />
                  </label>
                </div>
                {activeMediaSnapshot.gbpPhotos.length > 0 ? (
                  <div className="grid grid-cols-3 sm:grid-cols-5 gap-2 pt-1">
                    {activeMediaSnapshot.gbpPhotos.map((ph, idx) => {
                      const imgUrl = ph.url || ph;
                      return (
                        <div key={idx} className="relative group">
                          <img src={imgUrl} alt={`Store ${idx + 1}`} className="w-full h-16 rounded-lg object-cover border border-gray-700" />
                          <button
                            type="button"
                            onClick={() => handleDeleteGbpPhoto(imgUrl)}
                            title="Photo Hatayein"
                            className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-rose-600 text-white flex items-center justify-center text-[10px] font-black shadow"
                          >
                            ×
                          </button>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="text-[11px] text-gray-500">Abhi koi extra store photo upload nahi hua hai. Aap ek saath multiple photos select kar sakte hain.</div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Bada View / Edit Modal for Long Descriptions, Addresses, Posts & Checklist Details */}
        {expandModal && (
          <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-[#101018] border border-purple-500/40 rounded-2xl max-w-2xl w-full p-5 space-y-4 max-h-[90vh] overflow-y-auto shadow-2xl">
              <div className="flex items-start justify-between gap-2 border-b border-gray-800 pb-3">
                <div>
                  <h3 className="text-base font-black text-white">{expandModal.title}</h3>
                  {expandModal.subtitle && <p className="text-[11px] text-gray-400 mt-0.5">{expandModal.subtitle}</p>}
                </div>
                <button
                  type="button"
                  onClick={() => setExpandModal(null)}
                  className="p-1.5 rounded-lg bg-gray-900 hover:bg-gray-800 text-gray-300"
                >
                  <X size={16} />
                </button>
              </div>

              {expandModal.editable ? (
                <div className="space-y-3">
                  <textarea
                    rows={9}
                    maxLength={expandModal.maxLength || undefined}
                    value={expandModal.value}
                    onChange={(e) => setExpandModal((prev) => ({ ...prev, value: e.target.value }))}
                    className="w-full bg-black border border-gray-700 rounded-xl p-3.5 text-sm text-white leading-relaxed focus:outline-none focus:border-purple-500"
                  />
                  <div className="flex items-center justify-between text-[11px] text-gray-400">
                    <span>
                      {(expandModal.value || '').length} characters
                      {expandModal.maxLength ? ` / ${expandModal.maxLength} max` : ''}
                    </span>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => handleCopy(expandModal.title, expandModal.value)}
                        className="px-3 py-1.5 rounded-lg bg-gray-900 border border-gray-700 text-gray-200 font-bold flex items-center gap-1"
                      >
                        <Copy size={12} /> Copy
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (expandModal.onApply) expandModal.onApply(expandModal.value);
                          setExpandModal(null);
                          toast.success('Updated! Save button dabana na bhulein.');
                        }}
                        className="px-4 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-black font-black flex items-center gap-1"
                      >
                        <Check size={13} /> Done
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="bg-black border border-gray-800 rounded-xl p-4 text-sm text-gray-100 whitespace-pre-wrap leading-relaxed max-h-[55vh] overflow-y-auto">
                    {expandModal.value}
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => handleCopy(expandModal.title, expandModal.value)}
                      className="px-3 py-1.5 rounded-lg bg-gray-900 border border-gray-700 text-gray-200 text-xs font-bold flex items-center gap-1"
                    >
                      <Copy size={12} /> Copy Text
                    </button>
                    <button
                      type="button"
                      onClick={() => setExpandModal(null)}
                      className="px-4 py-1.5 rounded-lg bg-amber-500 text-black text-xs font-black"
                    >
                      Close
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
