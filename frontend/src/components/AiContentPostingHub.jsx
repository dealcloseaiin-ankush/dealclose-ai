import React, { useState, useEffect } from 'react';
import toast from 'react-hot-toast';
import {
  Sparkles, Store, Package, Upload, Send, Calendar,
  Loader2, Video, Image as ImageIcon, CheckCircle2, RefreshCw
} from 'lucide-react';
import api from '../services/api';

export default function AiContentPostingHub({ activeWorkspaceId = 'main', profileData = null }) {
  const [selectedPostModal, setSelectedPostModal] = useState(null);
  const [postMode, setPostMode] = useState('shop'); // 'shop' | 'product'
  const [userProfile, setUserProfile] = useState(profileData || null);
  const [savedProducts, setSavedProducts] = useState([]);

  const [selectedProductName, setSelectedProductName] = useState('');
  const [selectedProductPrice, setSelectedProductPrice] = useState('');
  const [productImageUrl, setProductImageUrl] = useState('');
  const [useUploadedImage, setUseUploadedImage] = useState(true);
  const [offerText, setOfferText] = useState('');
  const [customPrompt, setCustomPrompt] = useState('');
  const [language, setLanguage] = useState('Hinglish');

  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [generatingReel, setGeneratingReel] = useState(false);
  const [publishing, setPublishing] = useState(false);

  const [previewImage, setPreviewImage] = useState('');
  const [previewReelUrl, setPreviewReelUrl] = useState('');
  const [previewCaption, setPreviewCaption] = useState('');
  const [scheduleTime, setScheduleTime] = useState('');
  const [postsList, setPostsList] = useState([]);

  const loadContextAndPosts = async () => {
    try {
      const [profRes, postsRes] = await Promise.all([
        api.get('/users/profile'),
        api.get('/posts', { params: { workspaceId: activeWorkspaceId || 'main' } }).catch(() => ({ data: [] }))
      ]);
      const u = profRes.data?.user || profRes.data?.data || profRes.data;
      if (u) {
        setUserProfile(u);
        const prods = Array.isArray(u.digitalCardConfig?.products) ? u.digitalCardConfig.products : [];
        setSavedProducts(prods);
        if (prods.length > 0 && !selectedProductName) {
          setSelectedProductName(prods[0].name || '');
          setSelectedProductPrice(prods[0].price || '');
          setProductImageUrl(prods[0].image || '');
        }
      }
      const rawPosts = Array.isArray(postsRes.data) ? postsRes.data : (postsRes.data?.posts || []);
      setPostsList(rawPosts.slice(0, 12));
    } catch (e) {
      console.error('AI Content Hub load error:', e);
    }
  };

  useEffect(() => {
    loadContextAndPosts();
  }, [activeWorkspaceId]);

  const handleSelectSavedProduct = (prod) => {
    setSelectedProductName(prod.name || '');
    setSelectedProductPrice(prod.price || '');
    setProductImageUrl(prod.image || '');
    setUseUploadedImage(Boolean(prod.image));
  };

  const handlePhotoUpload = async (file) => {
    if (!file) return;
    setUploadingPhoto(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await api.post('/upload', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
      const url = res.data?.url || res.data?.imageUrl || res.data?.secure_url;
      if (!url) throw new Error('Upload URL missing');
      setProductImageUrl(url);
      setUseUploadedImage(true);
      toast.success('Photo upload ho gayi ✅');
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Photo upload fail hui');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleGenerateAiPost = async () => {
    setGenerating(true);
    setPreviewReelUrl('');
    try {
      const { data } = await api.post('/posts/ai-studio-generate', {
        workspaceId: activeWorkspaceId || 'main',
        mode: postMode,
        productName: selectedProductName,
        productPrice: selectedProductPrice,
        productImageUrl,
        useUploadedImage,
        offerText,
        customPrompt,
        language
      });
      if (!data?.success) throw new Error(data?.message || 'Generation failed');
      setPreviewImage(data.imageUrl || '');
      setPreviewCaption(data.caption || '');
      toast.success(
        data.imageSource === 'replicate_ai'
          ? 'Replicate AI Poster + Caption ready ✅'
          : 'Post Preview + AI Caption ready ✅'
      );
    } catch (err) {
      toast.error(err?.response?.data?.message || err.message || 'AI post generate nahi ho paaya');
    } finally {
      setGenerating(false);
    }
  };

  const handleGenerateProductReel = async () => {
    setGeneratingReel(true);
    try {
      const { data } = await api.post('/video/generate-product-ad', {
        brandName: userProfile?.businessName || 'Our Store',
        productName: selectedProductName || userProfile?.category || 'Featured Offer',
        price: selectedProductPrice,
        productDescription: userProfile?.businessDescription || userProfile?.category || 'Best quality & rates',
        offerDetails: offerText || 'Limited time offer! DM or WhatsApp today.',
        phone: userProfile?.ownerPhone || userProfile?.phone || '',
        sourceImageUrl: previewImage || productImageUrl || userProfile?.brandKit?.logoUrl || '',
        targetLanguage: language
      });
      if (data?.videoUrl) {
        setPreviewReelUrl(data.videoUrl);
        if (!previewCaption && data.caption) setPreviewCaption(data.caption);
        toast.success('9:16 Video Reel ready ho gayi 🎬');
      } else {
        throw new Error(data?.message || 'Reel URL missing');
      }
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Video Reel create nahi ho paayi');
    } finally {
      setGeneratingReel(false);
    }
  };

  const handlePublishOrSchedule = async (isSchedule) => {
    if (!previewCaption.trim()) return toast.error('Pehle AI Post generate karein ya caption likhein!');
    if (!previewImage && !previewReelUrl) return toast.error('Post ke liye image ya reel ready hona zaroori hai!');
    if (isSchedule && !scheduleTime) return toast.error('Schedule karne ke liye date aur time chunein!');

    setPublishing(true);
    try {
      if (previewReelUrl) {
        await api.post('/instagram/publish-media', {
          mediaUrl: previewReelUrl,
          caption: previewCaption,
          mediaType: 'REELS',
          workspaceId: activeWorkspaceId || 'main'
        });
        toast.success('Video Reel Instagram par publish ho rahi hai 🚀');
      } else if (isSchedule) {
        await api.post('/posts', {
          caption: previewCaption,
          mediaUrls: JSON.stringify([{ url: previewImage, type: 'IMAGE' }]),
          platforms: JSON.stringify(['instagram', 'facebook']),
          scheduledAt: new Date(scheduleTime).toISOString(),
          status: 'scheduled',
          workspaceId: activeWorkspaceId || 'main'
        });
        toast.success('Post schedule ho gaya 📅 Auto-poster time par daal dega!');
      } else {
        await api.post('/posts/publish-instant', {
          title: selectedProductName || userProfile?.businessName || 'AI Post',
          caption: previewCaption,
          imageUrl: previewImage,
          workspaceId: activeWorkspaceId || 'main'
        });
        toast.success('Instagram & Facebook par publish ke liye bhej diya gaya 🚀');
      }
      await loadContextAndPosts();
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Publish/Schedule fail hua — check karein Instagram connected hai ya nahi.');
    } finally {
      setPublishing(false);
    }
  };

  const locLabel = [userProfile?.area, userProfile?.city].filter(Boolean).join(', ');

  return (
    <div className="space-y-4 pb-8">
      {/* Header Context Pill (Zero Re-Entry Proof!) */}
      <div className="bg-gradient-to-r from-indigo-950/60 via-[#10121c] to-emerald-950/40 border border-indigo-500/30 rounded-2xl p-3.5 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-xs font-black text-white truncate">
            ✨ AI Content &amp; Auto-Posting Studio
          </div>
          <div className="text-[10px] text-emerald-300 truncate mt-0.5">
            Using Profile: {userProfile?.businessName || 'Store'}
            {userProfile?.category ? ` • ${userProfile.category}` : ''}
            {locLabel ? ` • 📍 ${locLabel}` : ''}
          </div>
        </div>
        <button
          type="button"
          onClick={loadContextAndPosts}
          className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-gray-300 shrink-0 cursor-pointer"
          title="Refresh"
        >
          <RefreshCw size={14} />
        </button>
      </div>

      {/* 2-Mode Switcher: Shop Showcase vs Product-Focused */}
      <div className="grid grid-cols-2 gap-2 bg-[#0c0e15] p-1.5 rounded-2xl border border-gray-800">
        <button
          type="button"
          onClick={() => setPostMode('shop')}
          className={`py-2.5 px-3 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
            postMode === 'shop'
              ? 'bg-emerald-500 text-black shadow-md'
              : 'text-gray-400 hover:text-white'
          }`}
        >
          <Store size={14} />
          <span>Dukaan / Brand Post</span>
        </button>
        <button
          type="button"
          onClick={() => setPostMode('product')}
          className={`py-2.5 px-3 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
            postMode === 'product'
              ? 'bg-amber-500 text-black shadow-md'
              : 'text-gray-400 hover:text-white'
          }`}
        >
          <Package size={14} />
          <span>Product Focused Post</span>
        </button>
      </div>

      {/* Mode Controls */}
      <div className="bg-[#0e1017] border border-gray-800 rounded-2xl p-4 space-y-3">
        {postMode === 'product' && (
          <div className="space-y-2.5">
            {savedProducts.length > 0 && (
              <div>
                <div className="text-[10px] font-bold text-gray-400 uppercase mb-1.5">
                  Saved Top Products (1-Tap Select):
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {savedProducts.map((p, i) => (
                    <button
                      key={`${p.name}-${i}`}
                      type="button"
                      onClick={() => handleSelectSavedProduct(p)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-bold border cursor-pointer ${
                        selectedProductName === p.name
                          ? 'bg-amber-500 text-black border-amber-400'
                          : 'bg-[#161925] text-gray-300 border-gray-700'
                      }`}
                    >
                      {p.image ? '📷 ' : ''}{p.name}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={selectedProductName}
                onChange={(e) => setSelectedProductName(e.target.value)}
                placeholder="Product Name (e.g. UltraTech Cement)"
                className="bg-[#07080d] border border-gray-700 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-amber-500"
              />
              <input
                type="text"
                value={selectedProductPrice}
                onChange={(e) => setSelectedProductPrice(e.target.value)}
                placeholder="Price (e.g. ₹380)"
                className="bg-[#07080d] border border-gray-700 rounded-xl px-3 py-2 text-xs text-emerald-300 outline-none focus:border-amber-500"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="px-3 py-2 bg-blue-600/20 hover:bg-blue-600/30 border border-blue-500/40 text-blue-300 rounded-xl text-[11px] font-bold flex items-center gap-1.5 cursor-pointer">
                {uploadingPhoto ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} />}
                <span>{productImageUrl ? 'Change Product Photo' : 'Shop Product Photo Upload'}</span>
                <input type="file" accept="image/*" className="hidden" onChange={(e) => handlePhotoUpload(e.target.files?.[0])} />
              </label>

              {productImageUrl && (
                <label className="flex items-center gap-1.5 text-[11px] text-gray-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={useUploadedImage}
                    onChange={(e) => setUseUploadedImage(e.target.checked)}
                    className="accent-emerald-500"
                  />
                  <span>Apni asli photo use karein</span>
                </label>
              )}
            </div>
          </div>
        )}

        {postMode === 'shop' && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-gray-300">
              <span>Dukaan / Showroom Photo optional hai — bina photo ke AI poster khud banayega!</span>
              <label className="px-2.5 py-1.5 bg-emerald-600/20 border border-emerald-500/40 text-emerald-300 rounded-lg text-[10px] font-bold cursor-pointer flex items-center gap-1">
                {uploadingPhoto ? <Loader2 size={12} className="animate-spin" /> : <Upload size={12} />}
                <span>{productImageUrl ? 'Shop Photo Added ✅' : 'Optional Shop Photo'}</span>
                <input type="file" accept="image/*" className="hidden" onChange={(e) => handlePhotoUpload(e.target.files?.[0])} />
              </label>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <input
            type="text"
            value={offerText}
            onChange={(e) => setOfferText(e.target.value)}
            placeholder="Special Offer / Highlight (optional)"
            className="bg-[#07080d] border border-gray-700 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-emerald-500"
          />
          <select
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
            className="bg-[#07080d] border border-gray-700 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-emerald-500"
          >
            <option value="Hinglish">Language: Hinglish (Best Reach)</option>
            <option value="Hindi">Language: Pure Hindi</option>
            <option value="English">Language: English</option>
          </select>
        </div>

        <input
          type="text"
          value={customPrompt}
          onChange={(e) => setCustomPrompt(e.target.value)}
          placeholder="Extra instruction (jaise Diwali sale theme, Sunday open notice)..."
          className="w-full bg-[#07080d] border border-gray-700 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-emerald-500"
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <button
            type="button"
            disabled={generating}
            onClick={handleGenerateAiPost}
            className="py-2.5 px-4 bg-gradient-to-r from-emerald-500 to-teal-500 text-black font-black text-xs rounded-xl flex items-center justify-center gap-1.5 shadow-lg disabled:opacity-50 cursor-pointer"
          >
            {generating ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
            <span>{generating ? 'AI Bana Raha Hai...' : `Generate ${postMode === 'shop' ? 'Dukaan' : 'Product'} Poster + Caption`}</span>
          </button>

          <button
            type="button"
            disabled={generatingReel}
            onClick={handleGenerateProductReel}
            className="py-2.5 px-4 bg-gradient-to-r from-purple-600 to-pink-600 text-white font-black text-xs rounded-xl flex items-center justify-center gap-1.5 shadow-lg disabled:opacity-50 cursor-pointer"
          >
            {generatingReel ? <Loader2 size={14} className="animate-spin" /> : <Video size={14} />}
            <span>{generatingReel ? 'Reel Rendering...' : 'Convert to 9:16 Video Reel 🎬'}</span>
          </button>
        </div>
      </div>

      {/* Generated Preview + Instant Publish / Schedule Controls */}
      {(previewImage || previewReelUrl || previewCaption) && (
        <div className="bg-[#0e1017] border border-emerald-500/40 rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between text-xs font-bold text-emerald-400">
            <span className="flex items-center gap-1"><CheckCircle2 size={14} /> Ready to Publish / Schedule</span>
            {previewReelUrl && <span className="text-[10px] bg-pink-500/20 text-pink-300 px-2 py-0.5 rounded-full">9:16 Video Reel</span>}
          </div>

          {previewReelUrl ? (
            <video src={previewReelUrl} controls className="w-full max-h-72 rounded-xl bg-black" />
          ) : previewImage ? (
            <img src={previewImage} alt="Generated AI Post" className="w-full max-h-72 object-contain rounded-xl bg-black border border-gray-800" />
          ) : null}

          <textarea
            rows="4"
            value={previewCaption}
            onChange={(e) => setPreviewCaption(e.target.value)}
            className="w-full bg-[#07080d] border border-gray-700 rounded-xl p-3 text-xs text-white outline-none focus:border-emerald-500"
          />

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={publishing}
              onClick={() => handlePublishOrSchedule(false)}
              className="flex-1 min-w-[140px] py-2.5 px-3 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-xl flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {publishing ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
              <span>Post Now on IG/FB 🚀</span>
            </button>

            {!previewReelUrl && (
              <div className="flex items-center gap-1.5 flex-1 min-w-[200px]">
                <input
                  type="datetime-local"
                  value={scheduleTime}
                  onChange={(e) => setScheduleTime(e.target.value)}
                  className="flex-1 bg-[#07080d] border border-gray-700 rounded-xl px-2 py-2 text-[11px] text-white"
                />
                <button
                  type="button"
                  disabled={publishing}
                  onClick={() => handlePublishOrSchedule(true)}
                  className="py-2 px-3 bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs rounded-xl flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  <Calendar size={13} /> Schedule
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Real Scheduled & Published Posts List */}
      <div className="bg-[#0e1017] border border-gray-800 rounded-2xl p-4 space-y-2.5">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-extrabold text-gray-300 uppercase tracking-wider flex items-center gap-1.5">
            <ImageIcon size={13} className="text-indigo-400" /> Scheduled &amp; Recent Posts ({postsList.length})
          </h4>
        </div>
        {postsList.length === 0 ? (
          <p className="text-xs text-gray-500">Abhi koi post queued/published nahi hai — upar se apna pehla AI Post banayein!</p>
        ) : (
          <div className="space-y-2">
            {postsList.map((post) => {
              const firstMedia = post.mediaUrls?.[0];
              const thumbUrl = typeof firstMedia === 'string' ? firstMedia : (firstMedia?.url || post.thumbnailUrl || '');
              return (
                <div
                  key={post._id}
                  onClick={() => setSelectedPostModal({ ...post, resolvedThumb: thumbUrl })}
                  className="p-2.5 rounded-xl bg-[#08090f] border border-gray-800 hover:border-indigo-500/50 flex items-center gap-3 cursor-pointer transition-all"
                >
                  <div className="w-11 h-11 rounded-lg bg-gradient-to-br from-indigo-950/60 to-gray-900 border border-gray-800 shrink-0 overflow-hidden flex items-center justify-center">
                    {thumbUrl ? (
                      <img
                        src={thumbUrl}
                        alt=""
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                        onError={(e) => {
                          e.currentTarget.style.display = 'none';
                          if (e.currentTarget.nextSibling) e.currentTarget.nextSibling.style.display = 'inline';
                        }}
                      />
                    ) : null}
                    <span className={`${thumbUrl ? 'hidden' : 'inline'} text-base`}>📸</span>
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-xs text-white font-semibold truncate">{post.caption || 'Scheduled Post'}</div>
                    <div className="text-[10px] text-gray-400 mt-0.5 flex items-center gap-2">
                      <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${
                        post.status === 'published' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-300'
                      }`}>
                        {post.status || 'scheduled'}
                      </span>
                      {post.scheduledAt && <span>{new Date(post.scheduledAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Post Details Preview Modal */}
      {selectedPostModal && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setSelectedPostModal(null)}>
          <div className="w-full max-w-sm rounded-3xl border border-indigo-500/40 bg-[#0e1017] p-4 space-y-3 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-gray-800 pb-2">
              <span className="text-xs font-black text-indigo-300 uppercase">Post Details ({selectedPostModal.status || 'scheduled'})</span>
              <button type="button" onClick={() => setSelectedPostModal(null)} className="text-gray-400 hover:text-white text-xs font-bold">✕</button>
            </div>
            {selectedPostModal.resolvedThumb && (
              <div className="rounded-2xl overflow-hidden border border-gray-800 bg-black max-h-60 flex items-center justify-center">
                <img src={selectedPostModal.resolvedThumb} alt="Post" referrerPolicy="no-referrer" className="w-full max-h-60 object-contain" />
              </div>
            )}
            <div className="bg-black/60 border border-gray-800 rounded-xl p-3 max-h-48 overflow-y-auto text-xs text-gray-200 whitespace-pre-wrap leading-relaxed">
              {selectedPostModal.caption || 'No caption'}
            </div>
            <div className="flex items-center justify-between text-[10px] text-gray-400 font-mono">
              <span>{(selectedPostModal.platforms || ['instagram']).join(', ')}</span>
              {selectedPostModal.scheduledAt && <span>{new Date(selectedPostModal.scheduledAt).toLocaleString()}</span>}
            </div>
            {(selectedPostModal.permalink || selectedPostModal.platformPostUrl) && (
              <a
                href={selectedPostModal.permalink || selectedPostModal.platformPostUrl}
                target="_blank"
                rel="noreferrer"
                className="block w-full text-center py-2 rounded-xl bg-gradient-to-r from-pink-600 to-purple-600 text-white text-xs font-bold"
              >
                Open Live Post on Instagram ↗
              </a>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
