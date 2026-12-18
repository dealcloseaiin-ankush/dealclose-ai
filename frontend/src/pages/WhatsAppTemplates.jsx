import DashboardAIAssistant from '../components/DashboardAIAssistant';
import { useState, useEffect, useCallback, useMemo } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import api from '../services/api'; // Assuming api service is set up
import { useAuth } from '../hooks/useAuth';

export default function WhatsAppTemplates() {
  const { user } = useAuth() || {};
  const [workspaces, setWorkspaces] = useState([{ _id: 'main', name: user?.businessName || 'Main Business' }, ...(user?.workspaces || [])]);
  const [activeWorkspace, setActiveWorkspace] = useState('main');

  const [templates, setTemplates] = useState([]);
  const [broadcastGroups, setBroadcastGroups] = useState([]);
  const [selectedBroadcastGroup, setSelectedBroadcastGroup] = useState('all');
  const [broadcastingTpl, setBroadcastingTpl] = useState('');
  const [loading, setLoading] = useState(true);
  const [isBuilding, setIsBuilding] = useState(false);
  
  // 🚀 NEW: State for filtering templates by status
  const location = useLocation();
  const navigate = useNavigate();
  const [filterStatus, setFilterStatus] = useState(() => {
    const params = new URLSearchParams(location.search);
    return params.get('status')?.toUpperCase() || 'ALL';
  });

  const [form, setForm] = useState({ 
    name: '', 
    category: 'MARKETING', 
    language: 'en_US', 
    headerType: 'NONE', 
    headerText: '', 
    headerMediaUrl: '', 
    body: '', 
    footerText: '',
    // 🚀 NEW: State for buttons
    buttons: [] 
  });
  const [submitting, setSubmitting] = useState(false);
  const [headerMediaFile, setHeaderMediaFile] = useState(null);
  const [headerMediaPreview, setHeaderMediaPreview] = useState('');
  
  // 🚀 NEW: State and keywords for marketing content warning
  const [showMarketingWarning, setShowMarketingWarning] = useState(false);
  const MARKETING_KEYWORDS = useMemo(() => [
    'sale', 'discount', 'offer', 'promo', 'buy now', 'shop now', 'free', 
    'limited time', '% off', 'deal', 'save', 'coupon', 'voucher', 'win',
    'contest', 'giveaway', 'exclusive', 'new arrival', 'bogo', 'hurry'
  ], []);

  useEffect(() => {
    const bodyText = form.body.toLowerCase();
    const hasMarketingKeyword = MARKETING_KEYWORDS.some(keyword => bodyText.includes(keyword));
    setShowMarketingWarning(form.category !== 'MARKETING' && hasMarketingKeyword);
  }, [form.body, form.category, MARKETING_KEYWORDS]);

  const fetchTemplates = useCallback(async () => {
    setLoading(true);
    try {
      const profileRes = await api.get('/users/profile').catch(() => null);
      const u = profileRes?.data?.user || profileRes?.data;
      if (u) setWorkspaces([{ _id: 'main', name: u.businessName || 'Main Business' }, ...(u.workspaces || [])]);

      const [tplRes, grpRes] = await Promise.all([
        api.get('/whatsapp/templates', { params: { workspaceId: activeWorkspace } }),
        api.get('/whatsapp/templates/groups', { params: { workspaceId: activeWorkspace } }).catch(() => ({ data: { groups: [] } }))
      ]);
      setTemplates(Array.isArray(tplRes.data) ? tplRes.data : []);
      setBroadcastGroups(Array.isArray(grpRes.data?.groups) ? grpRes.data.groups : []);
    } catch (error) {
      console.error("Failed to fetch templates", error);
    } finally {
      setLoading(false);
    }
  }, [activeWorkspace]);

  useEffect(() => {
    // Reset form when switching workspaces or exiting builder
    const params = new URLSearchParams(location.search);
    const statusFromUrl = params.get('status')?.toUpperCase() || 'ALL';
    setFilterStatus(statusFromUrl);
    setForm({ 
      name: '', category: 'MARKETING', language: 'en_US', headerType: 'NONE', 
      headerText: '', headerMediaUrl: '', body: '', footerText: '', buttons: [] 
    });
    setHeaderMediaFile(null);
    setHeaderMediaPreview('');
    fetchTemplates(); // Fetch templates for the newly selected workspace
  }, [fetchTemplates, activeWorkspace, location.search]);

  const handleImageChange = (e) => {
    const file = e.target.files[0];
    if (file) {
      setHeaderMediaFile(file);
      setHeaderMediaPreview(URL.createObjectURL(file));
    }
  };

  const handleSubmitToMeta = async () => {
    if(!form.name || !form.body) return alert("Template name and body are required!");
    
    setSubmitting(true);
    try {
      let finalMediaUrl = form.headerMediaUrl;
      
      // 1. Upload to Cloudinary via Backend if an image is selected
      if (form.headerType === 'IMAGE' && headerMediaFile) {
        const formData = new FormData();
        formData.append('file', headerMediaFile);
        
        try {
          const uploadRes = await api.post('/upload', formData, {
            headers: { 'Content-Type': 'multipart/form-data' }
          });
          finalMediaUrl = uploadRes.data.url || uploadRes.data.imageUrl;
        } catch (uploadErr) {
          console.error("Upload error", uploadErr);
          alert("Image upload failed! Please ensure backend /upload API is configured.");
          setSubmitting(false);
          return;
        }
      }

      // Build Meta Components Array
      const components = [];
      if (form.category === 'AUTHENTICATION') {
        // Meta Cloud API enforces fixed system text + security/expiry flags + OTP COPY_CODE button for AUTHENTICATION templates
        components.push({ type: "BODY", add_security_recommendation: true });
        components.push({ type: "FOOTER", code_expiration_minutes: 5 });
        components.push({
          type: "BUTTONS",
          buttons: [{ type: "OTP", otp_type: "COPY_CODE", text: "Copy Code" }]
        });
      } else {
        if(form.headerType === 'TEXT' && form.headerText) {
          components.push({ type: "HEADER", format: "TEXT", text: form.headerText });
        } else if (form.headerType === 'IMAGE' && finalMediaUrl) {
          components.push({ type: "HEADER", format: "IMAGE", example: { header_handle: [finalMediaUrl || "https://example.com/image.jpg"] } });
        } else if (form.headerType === 'VIDEO' && finalMediaUrl) {
          components.push({ type: "HEADER", format: "VIDEO", example: { header_handle: [finalMediaUrl || "https://example.com/video.mp4"] } });
        } else if (form.headerType === 'DOCUMENT' && finalMediaUrl) {
          components.push({ type: "HEADER", format: "DOCUMENT", example: { header_handle: [finalMediaUrl || "https://example.com/document.pdf"] } });
        }

        components.push({ type: "BODY", text: form.body });
        if(form.footerText) components.push({ type: "FOOTER", text: form.footerText });
        
        // 🚀 NEW: Add Buttons component if any exist
        if(form.buttons && form.buttons.length > 0) {
          components.push({ type: "BUTTONS", buttons: form.buttons.map(btn => ({ type: "QUICK_REPLY", text: btn.text })) });
        }
      }

      const payload = {
        templateData: {
          name: form.name,
          category: form.category,
          language: form.language,
          ...(form.category === 'AUTHENTICATION' ? { message_send_ttl_seconds: 300 } : {}),
          components
        },
        workspaceId: activeWorkspace
      };

      await api.post('/whatsapp/templates', payload, { params: { workspaceId: activeWorkspace } });
      
      setIsBuilding(false);
      fetchTemplates();
      alert("Template submitted for Meta approval!");
    } catch (error) {
      console.error("Submission failed", error);
      alert(error.response?.data?.message || "Failed to create template. Check Meta WhatsApp connection & console.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (templateName) => {
    if (!window.confirm(`Are you sure you want to delete '${templateName}'?`)) return;
    try { // 🚀 FIX: This route was missing in the backend, so it's better to add a proper API route for it.
      await api.delete(`/whatsapp/templates/${templateName}`, { params: { workspaceId: activeWorkspace } });
      fetchTemplates();
      alert("Template deleted successfully!");
    } catch (error) {
      console.error("Delete failed:", error);
      alert("Failed to delete template. Make sure your backend supports DELETE /whatsapp/templates/:name");
    }
  };

  const getStatusBadge = (status) => {
    if (status === 'APPROVED') return 'bg-green-500/10 text-green-400 border border-green-500/20';
    if (status === 'REJECTED') return 'bg-red-500/10 text-red-400 border border-red-500/20';
    return 'bg-yellow-500/10 text-yellow-400 border border-yellow-500/20'; // PENDING
  };

  // Mock preview formatter to highlight {{1}} variables
  const formatPreviewText = (text) => {
    if (!text) return "";
    const parts = text.split(/(\{\{\d+\}\})/g);
    return parts.map((part, i) => 
      /\{\{\d+\}\}/.test(part) ? <span key={i} className="bg-green-100 text-green-800 px-1 rounded mx-1 font-mono text-xs">[Var]</span> : part
    );
  };

  // 🚀 NEW: Memoized calculation for status counts and filtered templates
  const { filteredTemplates, statusCounts } = useMemo(() => {
    const counts = { ALL: templates.length, APPROVED: 0, PENDING: 0, REJECTED: 0 };
    const filtered = templates.filter(t => {
      const status = t.status || 'PENDING'; // Default to PENDING if status is null/undefined
      if (status === 'APPROVED') counts.APPROVED++;
      else if (status === 'REJECTED') counts.REJECTED++;
      else counts.PENDING++; // Includes PENDING, IN_APPEAL, etc.

      if (filterStatus === 'ALL') return true;
      return status === filterStatus;
    });

    return { filteredTemplates: filtered, statusCounts: counts };
  }, [templates, filterStatus]);

  // 🚀 NEW: Function to handle actions from the AI Assistant
  const handleAiAction = (action, payload) => {
    if (action === 'template_drafted' && payload) {
      console.log("🤖 AI has drafted a template:", payload);
      // Update the form state with the data received from the AI
      setForm(prevForm => ({
        ...prevForm, // Keep existing values like category, language
        ...payload    // Overwrite with AI-generated values (name, body, headerText, buttons etc.)
      }));

      // 🚀 NEW: Handle AI-generated images
      if (payload.headerType === 'IMAGE' && payload.headerMediaUrl) {
        setHeaderMediaPreview(payload.headerMediaUrl);
        setHeaderMediaFile(null); // Clear any manually selected file
      }
    }
  };
  if (isBuilding) {
    if (showMarketingWarning) {
      alert("Warning: Your message seems promotional. Submitting it under the '" + form.category + "' category might lead to rejection by Meta. We recommend using the 'Marketing' category.");
      setShowMarketingWarning(false); // Reset warning after showing it once
    }
    return (
      <div className="min-h-[calc(100vh-4rem)] p-4 md:p-8 bg-[#050505] text-gray-100 font-sans flex flex-col lg:flex-row gap-8">
        {/* LEFT SIDE: BUILDER FORM */}
        <div className="flex-1 bg-[#111111] border border-gray-800 rounded-2xl p-6 shadow-2xl overflow-y-auto max-h-[85vh]">
          <div className="flex justify-between items-center mb-6">
            <div>
              <h2 className="text-2xl font-bold text-white">Template Builder</h2>
              <p className="text-xs text-gray-400 mt-0.5">Submit templates directly to Meta from DealClose AI</p>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setForm({
                  name: 'auth_otp',
                  category: 'AUTHENTICATION',
                  language: 'en_US',
                  headerType: 'NONE',
                  headerText: '',
                  headerMediaUrl: '',
                  body: '{{1}} is your verification code. For your security, do not share this code.',
                  footerText: 'This code expires in 5 minutes.',
                  buttons: []
                })}
                className="px-3 py-1.5 bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-300 text-xs font-bold rounded-lg transition-all"
              >
                🔐 1-Click Fill `auth_otp` (OTP)
              </button>
              <button onClick={() => setIsBuilding(false)} className="text-gray-400 hover:text-white">✕ Cancel</button>
            </div>
          </div>

          <div className="space-y-6">
            {/* Basic Info */}
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-sm text-gray-400 mb-1">Template Name</label>
                <input type="text" value={form.name} onChange={e => setForm({...form, name: e.target.value.toLowerCase().replace(/ /g, '_')})} className="w-full bg-[#0a0a0a] border border-gray-700 rounded-lg p-3 text-white focus:border-green-500 outline-none" placeholder="e.g. spring_sale_offer" />
              </div>
              <div>
                <label className="block text-sm text-gray-400 mb-1">Language</label>
                <select value={form.language} onChange={e => setForm({...form, language: e.target.value})} className="w-full bg-[#0a0a0a] border border-gray-700 rounded-lg p-3 text-white focus:border-green-500 outline-none">
                  <option value="en_US">English (US)</option>
                  <option value="hi">Hindi</option>
                </select>
              </div>
            </div>

            {/* Category */}
            <div>
              <label className="block text-sm text-gray-400 mb-2">Category</label>
              <div className="grid grid-cols-3 gap-3">
                {['MARKETING', 'UTILITY', 'AUTHENTICATION'].map(cat => (
                  <div
                    key={cat}
                    onClick={() => setForm(prev => ({
                      ...prev,
                      category: cat,
                      ...(cat === 'AUTHENTICATION' && !prev.name ? { name: 'auth_otp', language: 'en_US' } : {}),
                      ...(cat === 'AUTHENTICATION' && !prev.body ? { body: '{{1}} is your verification code. For your security, do not share this code.' } : {})
                    }))}
                    className={`p-3 rounded-xl border text-center cursor-pointer transition-all ${form.category === cat ? 'border-green-500 bg-green-500/10 text-green-400' : 'border-gray-700 hover:border-gray-500 text-gray-400'}`}
                  >
                    <div className="font-semibold text-sm">{cat}</div>
                  </div>
                ))}
              </div>
              <p className="text-xs text-gray-500 mt-2">
                {form.category === 'MARKETING' && "Promotions, offers, or invitations to respond."}
                {form.category === 'UTILITY' && "Order updates, account alerts, or post-purchase notifications."}
                {form.category === 'AUTHENTICATION' && "One-time passwords (OTP) or security codes."}
              </p>
            </div>

            {/* Header */}
            <div>
              <label className="block text-sm text-gray-400 mb-2">Header Type</label>
              <select value={form.headerType} onChange={e => setForm({...form, headerType: e.target.value})} className="w-full bg-[#0a0a0a] border border-gray-700 rounded-lg p-3 text-white focus:border-green-500 outline-none mb-3">
                <option value="NONE">None</option>
                <option value="TEXT">Text (Bold Title)</option>
                <option value="IMAGE">Image</option>
                <option value="VIDEO">Video</option>
                <option value="DOCUMENT">Document (PDF)</option>
              </select>

              {form.headerType === 'TEXT' && (
                <input type="text" value={form.headerText} onChange={e => setForm({...form, headerText: e.target.value})} className="w-full bg-[#0a0a0a] border border-gray-700 rounded-lg p-3 text-white focus:border-green-500 outline-none" placeholder="Bold short title (e.g. MEGA SALE!)" maxLength={60}/>
              )}
              {(form.headerType === 'IMAGE' || form.headerType === 'VIDEO' || form.headerType === 'DOCUMENT') && (
              <div className="mt-2">
                <input type="file" accept="image/*,video/*,application/pdf" onChange={handleImageChange} className="text-sm text-gray-400 file:mr-4 file:py-2 file:px-4 file:rounded-full file:border-0 file:text-sm file:font-semibold file:bg-green-500/10 file:text-green-400 hover:file:bg-green-500/20" />
                {headerMediaPreview && (
                  <div className="mt-3">
                    <p className="text-xs text-gray-500 mb-1">Selected Image Preview:</p>
                    <img src={headerMediaPreview} alt="Preview" className="h-32 w-auto rounded border border-gray-700 object-cover" />
                  </div>
                )}
              </div>
              )}
            </div>

            {/* Body */}
            <div>
              <label className="block text-sm text-gray-400 mb-1">Message Body (Required)</label>
              <textarea rows="5" value={form.body} onChange={e => setForm({...form, body: e.target.value})} className="w-full bg-[#0a0a0a] border border-gray-700 rounded-lg p-3 text-white focus:border-green-500 outline-none" placeholder="Hi {{1}}, your order #{{2}} is confirmed!"></textarea>
              <div className="flex justify-between items-center mt-1">
                <p className="text-xs text-gray-500">Use {"{{1}}"}, {"{{2}}"} to add dynamic variables.</p>
                <button type="button" onClick={() => setForm({...form, body: form.body + ' {{1}} '})} className="text-xs bg-gray-800 hover:bg-gray-700 px-2 py-1 rounded text-green-400">+ Add Variable</button>
              </div>
            </div>

            {/* Footer */}
            <div>
              <label className="block text-sm text-gray-400 mb-1">Footer (Optional)</label>
              <input type="text" value={form.footerText} onChange={e => setForm({...form, footerText: e.target.value})} className="w-full bg-[#0a0a0a] border border-gray-700 rounded-lg p-3 text-white focus:border-green-500 outline-none" placeholder="Short grey text at the bottom" maxLength={60}/>
            </div>

            {/* 🚀 NEW: Buttons Section */}
            <div>
              <label className="block text-sm text-gray-400 mb-1">Quick Reply Buttons (Optional)</label>
              <div className="space-y-2">
                {form.buttons.map((button, index) => (
                  <div key={index} className="flex items-center gap-2">
                    <input 
                      type="text" 
                      value={button.text}
                      onChange={e => {
                        const newButtons = [...form.buttons];
                        newButtons[index].text = e.target.value;
                        setForm({...form, buttons: newButtons});
                      }}
                      className="flex-1 bg-[#0a0a0a] border border-gray-700 rounded-lg p-2 text-white focus:border-green-500 outline-none"
                      placeholder={`Button ${index + 1} Text`}
                      maxLength={25}
                    />
                    <button onClick={() => setForm({...form, buttons: form.buttons.filter((_, i) => i !== index)})} className="text-red-400 hover:text-red-300 text-xs font-bold bg-red-500/10 px-2 py-1 rounded">Remove</button>
                  </div>
                ))}
              </div>
              {form.buttons.length < 3 && <button onClick={() => setForm({...form, buttons: [...form.buttons, { text: '' }]})} className="text-xs mt-2 bg-gray-800 hover:bg-gray-700 px-3 py-1.5 rounded text-green-400">+ Add Button</button>}
            </div>

            <button onClick={handleSubmitToMeta} disabled={submitting} className="w-full py-4 mt-4 rounded-xl bg-gradient-to-r from-green-600 to-emerald-600 hover:from-green-500 hover:to-emerald-500 text-white font-bold shadow-lg shadow-green-500/30 transition-all disabled:opacity-50">
              {submitting ? 'Submitting to Meta...' : 'Submit Template for Approval'}
            </button>
          </div>
        </div>

        {/* RIGHT SIDE: LIVE PREVIEW */}
        <div className="lg:w-96 flex flex-col items-center">
          <h3 className="text-gray-400 mb-4 font-medium uppercase tracking-widest text-sm">Live Preview</h3>
          
          {/* WhatsApp Phone Mockup */}
          <div className="w-full max-w-[320px] h-[600px] bg-[#e5ddd5] rounded-[2.5rem] border-[8px] border-[#1a1a1a] shadow-2xl relative overflow-hidden flex flex-col">
            {/* WhatsApp Header */}
            <div className="bg-[#075e54] text-white p-4 pt-8 shadow-md flex items-center gap-3">
              <div className="w-8 h-8 bg-gray-300 rounded-full flex items-center justify-center text-gray-600 text-xs">AI</div>
              <div className="font-semibold">Your Business</div>
            </div>
            
            {/* Chat Area */}
            <div className="flex-1 p-4 overflow-y-auto bg-[url('https://user-images.githubusercontent.com/15075759/28719144-86dc0f70-73b1-11e7-911d-60d70fcded21.png')] bg-cover">
              
              {/* The Message Bubble */}
              <div className="bg-white text-gray-800 rounded-lg rounded-tl-none shadow-sm max-w-[90%] break-words">
                {form.headerType === 'IMAGE' && (
                  <img src={headerMediaPreview || "https://developers.facebook.com/docs/whatsapp/images/thumb.png"} alt="Header" className="w-full h-32 object-cover rounded-t-md mb-2 bg-gray-200" />
                )}
                {form.headerType === 'VIDEO' && (
                  <div className="w-full h-32 bg-gray-800 rounded-t-md flex items-center justify-center text-white">VIDEO PREVIEW</div>
                )}
                {form.headerType === 'DOCUMENT' && (
                  <div className="w-full h-32 bg-red-800 rounded-t-md flex items-center justify-center text-white">PDF/DOCUMENT PREVIEW</div>
                )}
                {form.headerType === 'TEXT' && form.headerText && (
                  <div className="font-bold text-[15px] mb-1">{form.headerText}</div>
                )}
                
                <div className="text-[14.2px] whitespace-pre-wrap leading-snug p-3 pb-1">
                  {form.body ? formatPreviewText(form.body) : <span className="text-gray-400 italic">Start typing your message...</span>}
                </div>
                
                {form.footerText && (
                  <div className="text-[11px] text-gray-500 mt-2 uppercase tracking-wide px-3">{form.footerText}</div>
                )}
                <div className="text-[10px] text-gray-400 text-right mt-1 px-3 pb-1">12:00 PM</div>
              </div>

              {/* 🚀 NEW: Buttons Preview */}
              {form.buttons && form.buttons.length > 0 && (
                <div className="mt-1 flex flex-col gap-1">
                  {form.buttons.map((btn, i) => (
                    <div key={i} className="bg-gray-100 text-center text-blue-600 font-medium py-2.5 rounded-lg shadow-sm w-[90%]">
                      {btn.text || `Button ${i+1}`}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      
      {/* 👇 AI Chatbot Widget (Naya Template Banate Time) 👇 */}
      <DashboardAIAssistant onAiAction={handleAiAction} />
      </div>
    );
  }

  return (
    <div className="min-h-[calc(100vh-4rem)] p-4 md:p-8 bg-[#050505] text-gray-100 font-sans">
      
      {/* Header */}
      <div className="flex flex-col md:flex-row md:justify-between md:items-end gap-4 mb-10">
        <div>
          <div className="flex flex-wrap items-center gap-4 mb-2">
            <h1 className="text-4xl font-extrabold tracking-tight">
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-green-400 to-emerald-600">
                WhatsApp Meta Templates
              </span>
            </h1>
            <select 
              value={activeWorkspace} 
              onChange={(e) => setActiveWorkspace(e.target.value)} 
              className="bg-[#111] border border-gray-800 text-white text-sm font-semibold rounded-lg px-3 py-1.5 outline-none focus:border-green-500 cursor-pointer shadow-sm"
            >
              {workspaces.map(ws => (
                <option key={ws._id} value={ws._id}>🏢 {ws.name}</option>
              ))}
            </select>
          </div>
          <p className="text-gray-400 text-lg">Manage and submit message templates for Meta's approval.</p>
        </div>
        <div className="flex items-center gap-4">
          <Link to="/whatsapp-rules" className="text-sm font-bold text-gray-400 hover:text-white underline underline-offset-4 transition-colors">
            📖 Meta Rules & Pricing
          </Link>
          <button 
            onClick={() => setIsBuilding(true)}
            className="px-6 py-2.5 bg-gradient-to-r from-green-600 to-emerald-600 hover:from-green-500 hover:to-emerald-500 text-white font-semibold rounded-xl shadow-lg shadow-green-500/30 transition-all"
          >
            + Create Template
          </button>
        </div>
      </div>

      {/* 🚀 NEW: Status Filter Buttons + Custom Customer Broadcast Group Selector */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6 border-b border-gray-800 pb-4">
        <div className="flex flex-wrap items-center gap-3">
          {['ALL', 'APPROVED', 'PENDING', 'REJECTED'].map(status => {
            const count = statusCounts[status] || 0;
            const isActive = filterStatus === status;
            let activeClasses = '';
            if (isActive) {
              if (status === 'APPROVED') activeClasses = 'bg-green-500/10 text-green-400 border-green-500/30';
              else if (status === 'PENDING') activeClasses = 'bg-yellow-500/10 text-yellow-400 border-yellow-500/30';
              else if (status === 'REJECTED') activeClasses = 'bg-red-500/10 text-red-400 border-red-500/30';
              else activeClasses = 'bg-blue-500/10 text-blue-400 border-blue-500/30';
            }

            return (
              <button 
                key={status} 
                onClick={() => {
                  setFilterStatus(status);
                  navigate(`?status=${status.toLowerCase()}`); // Update URL on click
                }} 
                className={`px-4 py-2 rounded-lg font-bold text-sm transition-all flex items-center gap-2 border ${isActive ? activeClasses : 'bg-[#111] border-gray-800 text-gray-400 hover:bg-gray-900 hover:border-gray-700'}`}>
                <span>{status.charAt(0) + status.slice(1).toLowerCase()}</span>
                <span className={`px-2 py-0.5 rounded-full text-xs font-black ${isActive ? 'bg-black/20' : 'bg-gray-800'}`}>{count}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 bg-[#111] border border-gray-800 px-3 py-2 rounded-xl">
          <span className="text-xs font-bold text-emerald-400">📢 Target Group:</span>
          <select
            value={selectedBroadcastGroup}
            onChange={(e) => setSelectedBroadcastGroup(e.target.value)}
            className="bg-transparent text-xs font-bold text-white outline-none cursor-pointer"
          >
            <option value="all" className="bg-[#111]">All CRM Leads &amp; Contacts</option>
            {broadcastGroups.map((g) => (
              <option key={g.name} value={g.name} className="bg-[#111]">
                🏷️ Group: {g.name} ({g.count})
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Table Section */}
      <div className="bg-[#111111] border border-gray-800 rounded-2xl shadow-2xl overflow-hidden">
        <table className="w-full text-left border-collapse whitespace-nowrap">
          <thead>
            <tr className="bg-[#1a1a1a] text-gray-400 border-b border-gray-800 text-sm uppercase tracking-wider">
              <th className="p-4 font-semibold">Template Name</th>
              <th className="p-4 font-semibold">Category</th>
              <th className="p-4 font-semibold">Language</th>
              <th className="p-4 font-semibold">Status</th>
              <th className="p-4 font-semibold text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-800">
            {loading ? (
              <tr><td colSpan="5" className="text-center p-8 text-gray-500">Loading templates...</td></tr>
            ) : (
              filteredTemplates.map(tpl => (
                <tr key={tpl.id} className="hover:bg-gray-900/50 transition-colors">
                  <td className="p-4 font-medium text-gray-200">{tpl.name}</td>
                  <td className="p-4 text-gray-400">{tpl.category || 'MARKETING'}</td>
                  <td className="p-4 text-gray-400">{tpl.language}</td>
                  <td className="p-4">
                    <span className={`px-3 py-1 rounded-md text-xs font-bold tracking-wide ${getStatusBadge(tpl.status)}`}>
                      {tpl.status}
                    </span>
                  </td>
                <td className="p-4 text-right flex items-center justify-end gap-2">
                  {tpl.status === 'APPROVED' && (
                    <button
                      disabled={!!broadcastingTpl}
                      onClick={async () => {
                        const targetLabel = selectedBroadcastGroup === 'all' ? 'ALL CRM Contacts' : `Group "${selectedBroadcastGroup}"`;
                        if (!window.confirm(`Send Meta Template "${tpl.name}" to ${targetLabel}?`)) return;
                        setBroadcastingTpl(tpl.name);
                        try {
                          const res = await api.post('/whatsapp/templates/broadcast', {
                            templateName: tpl.name,
                            languageCode: tpl.language || 'en_US',
                            targetFilter: 'all',
                            groupTag: selectedBroadcastGroup === 'all' ? '' : selectedBroadcastGroup,
                            workspaceId: activeWorkspace
                          });
                          alert(res.data?.message || 'Broadcast completed!');
                        } catch (err) {
                          alert(err.response?.data?.message || 'Broadcast failed.');
                        } finally {
                          setBroadcastingTpl('');
                        }
                      }}
                      className="text-emerald-300 hover:text-white text-xs font-bold bg-emerald-600/20 hover:bg-emerald-600 border border-emerald-500/40 px-3 py-1 rounded transition-colors disabled:opacity-50"
                    >
                      {broadcastingTpl === tpl.name ? 'Sending...' : '📢 Broadcast'}
                    </button>
                  )}
                  <button onClick={() => handleDelete(tpl.name)} className="text-red-400 hover:text-red-300 text-sm font-bold bg-red-500/10 px-3 py-1 rounded transition-colors">
                    Delete
                  </button>
                </td>
                </tr>
              ))
            )}
            {!loading && filteredTemplates.length === 0 && (
              <tr><td colSpan="5" className="text-center p-8 text-gray-500">No templates found for this filter.</td></tr>
            )}
          </tbody>
        </table>
      </div>

    </div>
  );
}