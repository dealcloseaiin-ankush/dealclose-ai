import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Image, Video, Music, LayoutTemplate, Play, Download, Loader2, Home, User, ImageIcon, Sparkles } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../services/api';
import { useAuth } from '../hooks/useAuth';

export default function AIVideoDashboard() {
  const { user } = useAuth() || {};
  const bName = user?.businessName || 'My Business';
  const bCat = user?.category || user?.brandKit?.category || user?.businessDescription || 'Local Store';
  const bLoc = [user?.area, user?.city].filter(Boolean).join(', ') || 'India';
  const topProd = Array.isArray(user?.digitalCardConfig?.products) && user.digitalCardConfig.products.length > 0
    ? user.digitalCardConfig.products[0]
    : null;

  const [activeTab, setActiveTab] = useState('auto_split'); // auto_split, image, video, audio, templates
  const [rawScriptBundle, setRawScriptBundle] = useState('');
  const [distributing, setDistributing] = useState(false);
  const [videoPrompt, setVideoPrompt] = useState('Confident presenter smiling & reacting naturally, gentle camera push-in, bright commercial lighting');
  const [igCaption, setIgCaption] = useState('');
  const [prompt, setPrompt] = useState(() =>
    topProd?.name
      ? `Commercial studio product ad for ${topProd.name} by ${bName} (${bCat}) in ${bLoc}, ultra realistic, bright lighting, 8k`
      : `Modern commercial showcase poster for ${bName}, ${bCat} in ${bLoc}, inviting showroom aesthetic, 8k photography`
  );
  const [audioText, setAudioText] = useState(() =>
    `${bName} (${bLoc}) par shandar offer! ${topProd?.name ? `${topProd.name} ab best rate par uplabdh hai.` : 'Aaj hi visit karein!'}`
  );
  const [audioResultUrl, setAudioResultUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [generatedAsset, setGeneratedAsset] = useState(null);
  
  // States for AI Chat Widget
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [chatMessages, setChatMessages] = useState([{ role: 'ai', text: 'Hi! Need help writing a cool prompt for your video? Just ask me!' }]);

  const trendingPrompts = [
    { image: 'https://images.unsplash.com/photo-1542291026-7eec264c27ff', prompt: 'A pair of glowing red Nike sneakers floating in a dark cyberpunk alley, neon lights reflecting on water, cinematic 8k' },
    { image: 'https://images.unsplash.com/photo-1523275335684-37898b6baf30', prompt: 'Sleek white smartwatch hovering over a minimalist concrete podium, soft sunlight, highly detailed product photography' },
    { image: 'https://images.unsplash.com/photo-1596462502278-27bf85033e5a', prompt: 'Luxury perfume bottle splashing into crystal clear water, slow motion, macro photography' }
  ];

  // Helper function for polling job status from the backend
  const pollJobStatus = (jobId, assetType) => {
    const interval = setInterval(async () => {
      try {
        const { data } = await api.get(`/video/job-status/${jobId}`);
        
        if (data.status === 'completed') {
          clearInterval(interval);
          setGeneratedAsset({ type: assetType, url: data.result.url });
          toast.success(`${assetType.charAt(0).toUpperCase() + assetType.slice(1)} generated successfully!`, { id: 'anim-toast' });
          setLoading(false);
        } else if (data.status === 'failed') {
          clearInterval(interval);
          toast.error(data.error || `Failed to generate ${assetType}.`, { id: 'anim-toast' });
          setLoading(false);
        }
      } catch (error) {
        clearInterval(interval);
        console.error("Polling Error:", error);
        toast.error(`Error checking ${assetType} status.`, { id: 'anim-toast' });
        setLoading(false);
      }
    }, 5000); // Poll every 5 seconds
  };

  // Real API Call for Image Generation (Replicate API)
  const handleGenerateImage = async (e) => {
    e.preventDefault();
    if (!prompt) return toast.error("Please enter a prompt!");
    
    setLoading(true);
    setGeneratedAsset(null); // Clear previous asset
    toast.loading("Sending prompt to AI...", { id: 'gen-toast' });

    try {
      // The backend now returns a jobId immediately
      const { data } = await api.post('/video/generate-image', { prompt });
      
      if (data.jobId) {
        toast.loading("AI is generating your image... This may take up to a minute.", { id: 'gen-toast' });
        pollJobStatus(data.jobId, 'image');
      } else {
        // Fallback for old API behavior or immediate mock response
        setGeneratedAsset({ type: 'image', url: data.url });
        if (data.isMock) {
          toast.error("Replicate API Limit Reached! Showing a sample image instead.", { id: 'gen-toast', duration: 5000 });
        } else {
          toast.success("Image generated successfully!", { id: 'gen-toast' });
        }
        setLoading(false);
      }
    } catch (error) {
      console.error("Image Generation Error:", error);
      toast.error(error.response?.data?.message || "Failed to start image generation.", { id: 'gen-toast' });
      setLoading(false);
    }
  };

  // Handle Custom Image Upload as Data URI (Replicate cloud cannot access local blob: URLs)
  const handleCustomImageUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setGeneratedAsset({ type: 'image', url: reader.result });
        toast.success("Custom image uploaded! You can now animate it.");
      }
    };
    reader.onerror = () => toast.error("Failed to read image file.");
    reader.readAsDataURL(file);
  };

  // Real API Call for Image to Video Animation
  const handleAnimateVideo = async (e) => {
    e.preventDefault();
    if (!generatedAsset || generatedAsset.type !== 'image') {
      return toast.error("Please generate or upload an image first!");
    }
    
    setLoading(true);
    // Keep the image visible while video is loading in the background
    toast.loading("Sending image to animation engine...", { id: 'anim-toast' });

    try {
      const isDataUri = String(generatedAsset.url || '').startsWith('data:');
      const { data } = await api.post('/video/animate-image', {
        imageUrl: isDataUri ? undefined : generatedAsset.url,
        imageData: isDataUri ? generatedAsset.url : undefined,
        prompt: videoPrompt || prompt
      });

      if (data.jobId) {
        toast.loading("AI is animating your video... This can take 2-3 minutes.", { id: 'anim-toast' });
        pollJobStatus(data.jobId, 'video');
      } else {
        setGeneratedAsset({ type: 'video', url: data.url });
        if (data.isMock) {
          toast.error("Replicate API Token missing ya limit khatam! Sample video dikhaya ja raha hai.", { id: 'anim-toast', duration: 5000 });
        } else {
          toast.success("Video animated successfully!", { id: 'anim-toast' });
        }
        setLoading(false);
      }
    } catch (error) {
      console.error("Video Animation Error:", error);
      toast.error(error.response?.data?.message || "Failed to start video animation.", { id: 'anim-toast' });
      setLoading(false);
    }
  };

  // Handle File Download securely avoiding CORS blocks
  const handleDownload = async (url, fileType) => {
    try {
      toast.loading(`Downloading ${fileType}...`, { id: 'download-toast' });
      const response = await fetch(url);
      const blob = await response.blob();
      const blobUrl = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = `DealClose-${fileType}-${Date.now()}.${fileType === 'video' ? 'mp4' : 'jpg'}`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(blobUrl);
      toast.success("Downloaded successfully!", { id: 'download-toast' });
    } catch (err) {
      console.error("Download Error:", err);
      toast.error("Failed to download file.", { id: 'download-toast' });
    }
  };

  // 🚀 PUBLISH REEL/IMAGE TO INSTAGRAM DIRECTLY
  const handlePublishToIG = async (url, type) => {
    toast.loading(`Publishing ${type} to Instagram...`, { id: 'ig-publish' });
    try {
      // Hits your backend route which calls Meta Graph API to post a REEL or IMAGE
      await api.post('/instagram/publish-media', { mediaUrl: url, mediaType: type, caption: igCaption || prompt });
      toast.success("🚀 Successfully published to Instagram!", { id: 'ig-publish' });
    } catch (err) {
      console.error("IG Publish Error:", err);
      toast.error(err.response?.data?.message || "Failed to publish. Ensure IG is connected in Settings.", { id: 'ig-publish' });
    }
  };

  // Handle Trending Prompt Click
  const handleUseTrending = (item) => {
    setPrompt(item.prompt);
    setGeneratedAsset({ type: 'image', url: item.image });
    setActiveTab('video'); // Jump directly to Video Tab
    window.scrollTo({ top: 0, behavior: 'smooth' });
    toast.success("Trending prompt loaded! Click Animate to bring it to life.");
  };

  // Handle Web Chat Submission
  const handleWebChat = async (e) => {
    e.preventDefault();
    if (!chatInput.trim()) return;
    
    const newMsgs = [...chatMessages, { role: 'user', text: chatInput }];
    setChatMessages(newMsgs);
    setChatInput('');
    
    try {
      const res = await api.post('/ai/webchat', { message: chatInput });
      setChatMessages([...newMsgs, { role: 'ai', text: res.data.reply }]);
    } catch (error) {
      console.error("Web Chat Error:", error);
      setChatMessages([...newMsgs, { role: 'ai', text: "Sorry, I am busy right now! Please try again." }]);
    }
  };

  return (
    <div className="min-h-screen bg-[#020202] text-white font-sans selection:bg-pink-500/30 pb-20">
      {/* Top Navbar */}
      <nav className="w-full bg-[#0a0a0a] border-b border-gray-800 py-3 px-4 sm:px-6 flex justify-between items-center z-10 relative gap-2">
        <div className="flex items-center gap-2 sm:gap-4 min-w-0">
          <Link to="/mobile" className="px-2.5 py-1.5 rounded-lg bg-purple-950/70 border border-purple-500/40 text-purple-200 hover:text-white text-xs font-bold shrink-0">
            ← App
          </Link>
          <div className="flex items-center gap-1.5 text-base sm:text-xl font-bold tracking-tighter truncate">
            <span className="text-pink-500 text-xl sm:text-2xl">🎥</span>
            <span className="truncate">DealClose Studio</span>
          </div>
        </div>
        <div className="flex items-center gap-2 sm:gap-4 shrink-0">
          {user ? (
            <span className="text-sm font-semibold text-gray-300 hidden md:flex items-center gap-2"><User size={16}/> {user.fullName || 'User'}</span>
          ) : (
            <Link to="/login" className="text-xs sm:text-sm font-semibold text-pink-400 hover:text-pink-300">Log In</Link>
          )}
          <span className="text-xs sm:text-sm font-bold text-gray-300 bg-gray-900 px-2.5 py-1 rounded-full border border-gray-700">
            ⚡ {user?.aiCredits ?? 50}
          </span>
          <Link to="/dashboard" className="hidden sm:inline-block text-sm text-gray-300 hover:text-white transition-colors bg-gray-800 px-4 py-1.5 rounded-lg font-bold border border-gray-700">
            Back to CRM
          </Link>
        </div>
      </nav>

      <div className="flex flex-col md:flex-row max-w-7xl mx-auto mt-4 sm:mt-8 px-3 sm:px-4 gap-4 sm:gap-8">
        {/* Tools Navigation (Responsive horizontal pills on mobile, sidebar on desktop) */}
        <div className="w-full md:w-64 grid grid-cols-2 md:flex md:flex-col gap-2 shrink-0">
          <button type="button" onClick={() => setActiveTab('auto_split')} className={`col-span-2 md:col-span-1 flex items-center gap-2 sm:gap-3 p-3 sm:p-4 rounded-xl text-xs sm:text-sm font-bold transition-all ${activeTab === 'auto_split' ? 'bg-gradient-to-r from-emerald-600/25 to-teal-600/25 text-emerald-300 border border-emerald-500/40' : 'bg-[#111] text-gray-400 hover:bg-gray-900 border border-gray-800'}`}>
            <Sparkles size={18} /> 1-Paste Auto-Distribute
          </button>
          <button type="button" onClick={() => setActiveTab('image')} className={`flex items-center gap-2 sm:gap-3 p-3 sm:p-4 rounded-xl text-xs sm:text-sm font-bold transition-all ${activeTab === 'image' ? 'bg-gradient-to-r from-pink-600/20 to-purple-600/20 text-pink-400 border border-pink-500/30' : 'bg-[#111] text-gray-400 hover:bg-gray-900 border border-gray-800'}`}>
            <Image size={18} /> Generate Image
          </button>
          <button type="button" onClick={() => setActiveTab('video')} className={`flex items-center gap-2 sm:gap-3 p-3 sm:p-4 rounded-xl text-xs sm:text-sm font-bold transition-all ${activeTab === 'video' ? 'bg-gradient-to-r from-purple-600/20 to-indigo-600/20 text-purple-400 border border-purple-500/30' : 'bg-[#111] text-gray-400 hover:bg-gray-900 border border-gray-800'}`}>
            <Video size={18} /> Image to Video
          </button>
          <button type="button" onClick={() => setActiveTab('audio')} className={`flex items-center gap-2 sm:gap-3 p-3 sm:p-4 rounded-xl text-xs sm:text-sm font-bold transition-all ${activeTab === 'audio' ? 'bg-gradient-to-r from-indigo-600/20 to-blue-600/20 text-indigo-400 border border-indigo-500/30' : 'bg-[#111] text-gray-400 hover:bg-gray-900 border border-gray-800'}`}>
            <Music size={18} /> AI Audio & BGM
          </button>
          <button type="button" onClick={() => setActiveTab('templates')} className={`flex items-center gap-2 sm:gap-3 p-3 sm:p-4 rounded-xl text-xs sm:text-sm font-bold transition-all ${activeTab === 'templates' ? 'bg-gradient-to-r from-orange-600/20 to-red-600/20 text-orange-400 border border-orange-500/30' : 'bg-[#111] text-gray-400 hover:bg-gray-900 border border-gray-800'}`}>
            <LayoutTemplate size={18} /> Video Templates
          </button>
        </div>

        {/* Main Workspace */}
        <div className="flex-1 bg-[#0a0a0a] border border-gray-800 rounded-3xl p-4 sm:p-8 relative overflow-hidden shadow-2xl shadow-pink-900/10">

          {activeTab === 'auto_split' && (
            <div className="animate-fade-in space-y-4">
              <div>
                <h2 className="text-xl sm:text-2xl font-bold mb-1 flex items-center gap-2">
                  ✨ 1-Paste AI Script Auto-Distribute
                </h2>
                <p className="text-gray-400 text-xs sm:text-sm">
                  Agar ChatGPT / AI ne aapko Character, Reaction, Voiceover aur Caption sab ek hi paragraph me diya hai — yahan paste karein. System khud sab tabs me baat dega!
                </p>
              </div>
              <textarea
                rows="5"
                value={rawScriptBundle}
                onChange={(e) => setRawScriptBundle(e.target.value)}
                placeholder={'Example:\nCharacter: Smiling Indian hardware shop owner in bright showroom holding paint bucket\nReaction: Excitedly points toward 20% OFF festive board, smooth camera zoom\nVoiceover: Namaste Dosto! Iss tyohar apne ghar ko dein naya rang, seedha 20% discount ke saath!\nCaption: Best Asian Paints deals at Ganesh Traders! #Offer #HomeDecor'}
                className="w-full bg-[#111] border border-gray-700 rounded-xl p-3.5 text-xs sm:text-sm text-white focus:border-emerald-500 outline-none leading-relaxed"
              />
              <button
                type="button"
                disabled={distributing || !rawScriptBundle.trim()}
                onClick={async () => {
                  setDistributing(true);
                  toast.loading('AI aapke text ko sabhi sections me baant raha hai...', { id: 'split-toast' });
                  try {
                    const { data } = await api.post('/video/distribute-script', {
                      rawText: rawScriptBundle,
                      businessName: bName
                    });
                    const d = data?.distributed || {};
                    if (d.imagePrompt) setPrompt(d.imagePrompt);
                    if (d.videoMotionPrompt) setVideoPrompt(d.videoMotionPrompt);
                    if (d.voiceoverScript) setAudioText(d.voiceoverScript);
                    if (d.captionHashtags) setIgCaption(d.captionHashtags);
                    toast.success('Sabhi tabs (Image, Video Reaction, Voiceover & Caption) auto-fill ho gaye! ✅', { id: 'split-toast', duration: 4000 });
                  } catch (err) {
                    toast.error(err.response?.data?.message || 'Split failed.', { id: 'split-toast' });
                  } finally {
                    setDistributing(false);
                  }
                }}
                className="w-full sm:w-auto px-6 py-3 bg-gradient-to-r from-emerald-600 to-teal-600 hover:opacity-95 text-white font-black rounded-xl text-xs sm:text-sm flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {distributing ? <><Loader2 className="animate-spin" size={16} /> Distributing...</> : '✨ Auto-Distribute to Image, Video & Audio'}
              </button>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 text-xs">
                <div className="bg-[#111] border border-pink-500/30 rounded-xl p-3 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-pink-300">1. Character &amp; Scene (Image)</span>
                    <button type="button" onClick={() => setActiveTab('image')} className="text-[10px] text-pink-400 underline font-bold">Open Image Tab →</button>
                  </div>
                  <p className="text-gray-300 line-clamp-3">{prompt}</p>
                </div>
                <div className="bg-[#111] border border-purple-500/30 rounded-xl p-3 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-purple-300">2. Reaction &amp; Motion (Video)</span>
                    <button type="button" onClick={() => setActiveTab('video')} className="text-[10px] text-purple-400 underline font-bold">Open Video Tab →</button>
                  </div>
                  <p className="text-gray-300 line-clamp-3">{videoPrompt}</p>
                </div>
                <div className="bg-[#111] border border-indigo-500/30 rounded-xl p-3 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-indigo-300">3. Spoken Voiceover (Audio)</span>
                    <button type="button" onClick={() => setActiveTab('audio')} className="text-[10px] text-indigo-400 underline font-bold">Open Audio Tab →</button>
                  </div>
                  <p className="text-gray-300 line-clamp-3">{audioText}</p>
                </div>
                <div className="bg-[#111] border border-amber-500/30 rounded-xl p-3 space-y-1.5">
                  <span className="font-bold text-amber-300 block">4. IG Caption &amp; Hashtags</span>
                  <p className="text-gray-300 line-clamp-3">{igCaption || 'Auto-generated hashtags appear here after distribute.'}</p>
                </div>
              </div>
            </div>
          )}
          
          {activeTab === 'image' && (
            <div className="animate-fade-in">
              <h2 className="text-2xl font-bold mb-2">Generate Base Image</h2>
              <p className="text-gray-400 text-sm mb-6">Describe the scene to generate an ultra-realistic starting frame for your video.</p>
              
              <form onSubmit={handleGenerateImage} className="mb-8">
                <div className="flex flex-wrap gap-2 mb-3">
                  <button
                    type="button"
                    onClick={() => setPrompt(`Modern commercial showroom & brand showcase banner for ${bName} (${bCat}) in ${bLoc}, warm trustworthy lighting, 8k`)}
                    className="px-3 py-1.5 rounded-full bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-xs font-bold cursor-pointer"
                  >
                    🏪 Dukaan Brand Prompt Prefill
                  </button>
                  <button
                    type="button"
                    onClick={() => setPrompt(`High resolution commercial product poster of ${topProd?.name || bCat}${topProd?.price ? ` (${topProd.price})` : ''}, sold by ${bName} in ${bLoc}, clean studio lighting, 8k`)}
                    className="px-3 py-1.5 rounded-full bg-amber-500/15 border border-amber-500/40 text-amber-300 text-xs font-bold cursor-pointer"
                  >
                    📦 {topProd?.name ? `${topProd.name} Prompt` : 'Product Prompt Prefill'}
                  </button>
                </div>
                <textarea 
                  value={prompt} onChange={(e) => setPrompt(e.target.value)}
                  className="w-full bg-[#111] border border-gray-700 rounded-xl p-4 text-white focus:border-pink-500 outline-none resize-none mb-4"
                  rows="3" placeholder="e.g. A futuristic sports car driving through a neon-lit cyberpunk city at night, 8k resolution, cinematic lighting..."
                ></textarea>
                <button type="submit" disabled={loading} className="px-8 py-3 bg-pink-600 hover:bg-pink-500 text-white font-bold rounded-xl shadow-lg shadow-pink-600/20 transition-all disabled:opacity-50 flex items-center gap-2">
                  {loading ? <><Loader2 className="animate-spin" size={18} /> Generating...</> : '✨ Generate Image'}
                </button>
              </form>
            </div>
          )}

          {activeTab === 'video' && (
            <div className="animate-fade-in">
              <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-6 gap-4">
                <div>
                  <h2 className="text-2xl font-bold mb-2 flex items-center gap-2">Bring Images to Life <span className="bg-purple-500/20 text-purple-400 text-[10px] px-2 py-1 rounded uppercase tracking-wider">Max 10-15s</span></h2>
                  <p className="text-gray-400 text-sm">Select a generated image or upload your own, and our cinematic AI will animate it into a short video.</p>
                </div>
                <label className="shrink-0 cursor-pointer bg-gray-800 hover:bg-gray-700 text-white px-4 py-2 rounded-xl text-sm font-bold transition-colors border border-gray-700 flex items-center gap-2">
                  📎 Upload Custom Image
                  <input type="file" accept="image/*" className="hidden" onChange={handleCustomImageUpload} />
                </label>
              </div>
              
              <form onSubmit={handleAnimateVideo} className="mb-8">
                <textarea 
                  value={videoPrompt} onChange={(e) => setVideoPrompt(e.target.value)}
                  className="w-full bg-[#111] border border-gray-700 rounded-xl p-4 text-white focus:border-purple-500 outline-none resize-none mb-4"
                  rows="2" placeholder="Optional: Describe reaction & motion (e.g. Presenter smiles & points, slow zoom in)"
                ></textarea>
                <button type="submit" disabled={loading || !generatedAsset || generatedAsset.type !== 'image'} className="px-8 py-3 bg-purple-600 hover:bg-purple-500 text-white font-bold rounded-xl shadow-lg shadow-purple-600/20 transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2">
                  {loading ? <><Loader2 className="animate-spin" size={18} /> Animating Scene...</> : (!generatedAsset || generatedAsset.type !== 'image') ? '🔒 Generate an Image First' : '🎬 Animate Video'}
                </button>
              </form>
            </div>
          )}

          {activeTab === 'audio' && (
            <div className="animate-fade-in">
              <h2 className="text-2xl font-bold mb-2">AI Voiceover &amp; Audio Generator</h2>
              <p className="text-gray-400 text-sm mb-6">Apni Reel ya Ad ke liye turant AI Voiceover script likhein aur audio generate karein.</p>
              <textarea
                value={audioText}
                onChange={(e) => setAudioText(e.target.value)}
                rows="3"
                className="w-full bg-[#111] border border-gray-700 rounded-xl p-4 text-white focus:border-indigo-500 outline-none resize-none mb-4"
                placeholder="Apna ad script ya Hindi/Hinglish voiceover line likhein..."
              />
              <button
                type="button"
                disabled={loading || !audioText.trim()}
                onClick={async () => {
                  setLoading(true);
                  try {
                    const { data } = await api.post('/video/generate-audio', { text: audioText });
                    if (data?.url) {
                      setAudioResultUrl(data.url);
                      toast.success('AI Voiceover audio ready ✅');
                    }
                  } catch (err) {
                    toast.error(err?.response?.data?.message || 'Voiceover error');
                  } finally {
                    setLoading(false);
                  }
                }}
                className="px-8 py-3 bg-indigo-600 hover:bg-indigo-500 text-white font-bold rounded-xl shadow-lg disabled:opacity-50 flex items-center gap-2 cursor-pointer"
              >
                {loading ? <Loader2 className="animate-spin" size={18} /> : <Music size={18} />}
                <span>Generate Voiceover Audio</span>
              </button>
              {audioResultUrl && (
                <div className="mt-4 p-4 rounded-xl bg-[#111] border border-indigo-500/40">
                  <audio controls src={audioResultUrl} className="w-full" />
                </div>
              )}
            </div>
          )}

          {activeTab === 'templates' && (
            <div className="animate-fade-in">
              <h2 className="text-2xl font-bold mb-2">Pre-built Video &amp; Ad Templates</h2>
              <p className="text-gray-400 text-sm mb-6">Kisi bhi template par click karein — aapke business ({bName}) ke hisaab se prompt load ho jayega.</p>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {[
                  {
                    title: '🏪 Showroom / Store Showcase',
                    promptText: `Modern welcoming retail store interior and exterior of ${bName} (${bCat}) in ${bLoc}, warm sunlight, commercial photography, 8k`
                  },
                  {
                    title: `📦 ${topProd?.name || 'Best Seller'} Launch`,
                    promptText: `Premium studio commercial close-up of ${topProd?.name || bCat} on marble podium with warm glow, ${bName} branding feel, 8k`
                  },
                  {
                    title: '🎉 Festival / Special Offer Banner',
                    promptText: `Festive Indian retail promotion display for ${bName} (${bCat}) in ${bLoc}, golden bokeh lights, vibrant luxury aesthetic, 8k`
                  }
                ].map((tpl, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => {
                      setPrompt(tpl.promptText);
                      setActiveTab('image');
                      toast.success(`"${tpl.title}" prompt loaded! Generate daba kar visual banayein.`);
                    }}
                    className="bg-[#111] border border-gray-800 rounded-xl p-5 text-left group cursor-pointer hover:border-orange-500 transition-colors flex flex-col justify-between min-h-[120px]"
                  >
                    <Play className="text-orange-400 group-hover:scale-110 transition-transform" size={26} />
                    <div className="mt-3">
                      <div className="text-sm font-bold text-white">{tpl.title}</div>
                      <div className="text-[11px] text-gray-400 mt-1 line-clamp-2">{tpl.promptText}</div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Preview Area (Output) */}
          <div className="mt-8 border-t border-gray-800 pt-8">
            <h3 className="text-sm font-bold text-gray-500 uppercase tracking-wider mb-4">Output / Preview</h3>
            
            <div className="w-full aspect-video bg-[#050505] rounded-2xl border border-gray-800 flex items-center justify-center relative overflow-hidden group">
              {!generatedAsset && !loading && ( // Initial state
                <div className="text-center text-gray-600">
                  <ImageIcon size={48} className="mx-auto mb-2 opacity-20" />
                  <p>Your creation will appear here</p>
                </div>
              )}
              
              {generatedAsset && generatedAsset.type === 'image' && ( // Image is ready
                <img src={generatedAsset.url} alt="AI Generated" className="w-full h-full object-cover" />
              )}

              {generatedAsset && generatedAsset.type === 'video' && ( // Video is ready
                <video src={generatedAsset.url} autoPlay loop muted controls className="w-full h-full object-cover" />
              )}

              {loading && ( // Loading overlay
                <div className="absolute inset-0 bg-black/70 flex flex-col items-center justify-center text-center text-pink-500">
                  <Loader2 size={48} className="animate-spin mx-auto mb-4" />
                  <p className="font-bold animate-pulse">AI is rendering magic...</p>
                  <p className="text-xs text-gray-500 mt-2">This can take a few minutes</p>
                </div>
              )}

              {generatedAsset && !loading && ( // Download button when not loading
                <div className="absolute top-4 right-4 opacity-0 group-hover:opacity-100 transition-opacity flex gap-2">
                  <button onClick={() => handlePublishToIG(generatedAsset.url, generatedAsset.type)} className="bg-gradient-to-r from-pink-600 to-purple-600 hover:opacity-90 px-3 py-2 rounded-lg border border-pink-500/50 text-white transition-all text-xs font-bold shadow-lg flex items-center gap-1" title="Publish to Instagram">
                    🚀 Post to IG
                  </button>
                  <button onClick={() => handleDownload(generatedAsset.url, generatedAsset.type)} className="bg-black/80 hover:bg-black p-2 rounded-lg border border-gray-700 text-white transition-all hover:scale-110" title="Download"><Download size={18}/></button>
                </div>
              )}
            </div>
          </div>

          {/* Trending Inspiration Section */}
          <div className="mt-16 pt-8 border-t border-gray-800">
            <h3 className="text-xl font-bold mb-6 flex items-center gap-2">🔥 Trending Community Prompts</h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {trendingPrompts.map((item, idx) => (
                <div key={idx} onClick={() => handleUseTrending(item)} className="bg-[#111] rounded-2xl overflow-hidden border border-gray-800 hover:border-pink-500/50 cursor-pointer group transition-all">
                  <div className="aspect-video overflow-hidden relative">
                    <img src={item.image} alt="Trending" className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
                    <div className="absolute inset-0 bg-black/40 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                      <span className="bg-pink-600 text-white px-3 py-1.5 rounded-full font-bold text-sm">Remix</span>
                    </div>
                  </div>
                  <div className="p-4">
                    <p className="text-sm text-gray-300 line-clamp-2">{item.prompt}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

        </div>
      </div>

      {/* Floating AI Chat Widget */}
      <div className="fixed bottom-6 left-6 z-50 flex flex-col items-start">
        {isChatOpen && (
          <div className="bg-[#111] border border-pink-500/30 rounded-2xl shadow-2xl w-80 sm:w-96 mb-4 overflow-hidden flex flex-col animate-slide-up origin-bottom-left">
            <div className="bg-gradient-to-r from-pink-600 to-purple-600 p-4 flex justify-between items-center">
              <div className="flex items-center gap-2">
                <span className="text-2xl">✨</span>
                <div>
                  <h3 className="font-bold text-white leading-tight">Studio Assistant</h3>
                  <p className="text-xs text-pink-200">Online | Prompt Expert</p>
                </div>
              </div>
              <button onClick={() => setIsChatOpen(false)} className="text-white/80 hover:text-white">✕</button>
            </div>
            
            <div className="h-80 p-4 overflow-y-auto flex flex-col gap-3 bg-[#0a0a0a]">
              {chatMessages.map((msg, idx) => (
                <div key={idx} className={`max-w-[85%] p-3 rounded-2xl text-sm ${msg.role === 'ai' ? 'bg-[#1a1a1a] text-gray-200 self-start rounded-tl-sm border border-gray-800' : 'bg-pink-600 text-white self-end rounded-tr-sm'}`}>
                  {msg.text}
                </div>
              ))}
            </div>
            
            <form onSubmit={handleWebChat} className="p-3 bg-[#111] border-t border-gray-800 flex gap-2">
              <input type="text" value={chatInput} onChange={(e) => setChatInput(e.target.value)} placeholder="Ask for a prompt idea..." className="flex-1 bg-[#1a1a1a] border border-gray-700 text-white rounded-xl px-3 py-2 text-sm focus:border-pink-500 outline-none" />
              <button type="submit" className="bg-pink-600 text-white p-2 rounded-xl hover:bg-pink-500 transition-colors">➤</button>
            </form>
          </div>
        )}

        <button onClick={() => setIsChatOpen(!isChatOpen)} className="w-14 h-14 bg-gradient-to-r from-pink-600 to-purple-600 text-white rounded-full flex items-center justify-center shadow-[0_0_20px_rgba(236,72,153,0.4)] hover:scale-110 transition-transform text-2xl relative">
          {isChatOpen ? '✕' : '✨'}
        </button>
      </div>

    </div>
  );
}