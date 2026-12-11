import { useState, useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import api from '../services/api';
import toast from 'react-hot-toast';
import { useAuth } from '../hooks/useAuth';
import useWorkspaceStore from '../store/workspaceStore';
import {
  MapPin, Star, Search, RefreshCw, ExternalLink, Copy, CheckCircle2,
  ShieldCheck, QrCode, ArrowLeft, Building2, Clock, Save, Sparkles, Printer, Share2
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
      setSearchQuery([bizName, dbUser.city].filter(Boolean).join(' ').trim());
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
      setSearchQuery([bizName, ws?.city || dbUser.city].filter(Boolean).join(' ').trim());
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
      toast.success(`"${place.name}" Google Business connect ho gaya!`);
      setSearchResults([]);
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

  const sampleReviewTemplates = [
    `Outstanding experience at ${form.businessName}! Very helpful team, genuine pricing, and great quality. Highly recommended! ⭐⭐⭐⭐⭐`,
    `Best service in ${dbUser?.city || 'town'}! Quick response and awesome support at ${form.businessName}. 👍`,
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
                <label className="text-[11px] font-bold text-gray-400 block mb-1">
                  Google 5-Star Write Review Link:
                </label>
                <input
                  type="text"
                  value={form.googleReviewUrl}
                  onChange={(e) => setForm({ ...form, googleReviewUrl: e.target.value })}
                  placeholder="https://search.google.com/local/writereview?placeid=..."
                  className="w-full bg-black border border-gray-800 rounded-xl p-2.5 text-amber-300 font-mono focus:outline-none focus:border-amber-500"
                />
              </div>

              <div>
                <label className="text-[11px] font-bold text-gray-400 block mb-1">
                  Google Maps Location / Directions URL:
                </label>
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
                  <label className="text-[11px] font-bold text-gray-400 block mb-1">
                    Google Place ID:
                  </label>
                  <input
                    type="text"
                    value={form.googlePlaceId}
                    onChange={(e) => setForm({ ...form, googlePlaceId: e.target.value })}
                    placeholder="ChIJ..."
                    className="w-full bg-black border border-gray-800 rounded-xl p-2.5 text-gray-300 font-mono focus:outline-none"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-gray-400 mb-1 flex items-center gap-1">
                    <Clock size={11} /> Opening Hours:
                  </label>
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
                <label className="text-[11px] font-bold text-gray-400 block mb-1">
                  Store Full Address (Shown on Maps &amp; Mini Website):
                </label>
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
                    className="bg-black/60 border border-gray-800 rounded-xl p-2.5 flex items-start justify-between gap-2 text-[11px] text-gray-300"
                  >
                    <span>{tpl}</span>
                    <button
                      type="button"
                      onClick={() => handleCopy(`Template #${i + 1}`, tpl)}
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
          <div className="lg:col-span-2 bg-[#101018] border border-gray-800 rounded-2xl p-4 md:p-5 flex flex-col items-center text-center space-y-3">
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
      </div>
    </div>
  );
}
