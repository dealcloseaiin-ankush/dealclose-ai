import { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import api from '../services/api';
import { BookOpen, PhoneCall, MessageCircle, ExternalLink, Clock, ArrowLeft } from 'lucide-react';

export default function BlogPostPublic() {
  const { userId, slug } = useParams();
  const [blog, setBlog] = useState(null);
  const [store, setStore] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const loadBlog = async () => {
      setLoading(true);
      setError('');
      try {
        const endpoint = userId ? `/users/public-blog/${userId}/${slug}` : `/users/public-blog/${slug}`;
        const res = await api.get(endpoint);
        if (res.data?.success && res.data?.blog) {
          setBlog(res.data.blog);
          setStore(res.data.store || {});
        } else {
          setError('Article not found.');
        }
      } catch (err) {
        setError(err?.response?.data?.message || 'Article not found or removed.');
      } finally {
        setLoading(false);
      }
    };
    loadBlog();
  }, [userId, slug]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#07070c] text-white flex items-center justify-center p-6">
        <div className="text-center space-y-2">
          <div className="w-8 h-8 border-2 border-amber-400 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-xs text-gray-400">Loading article...</p>
        </div>
      </div>
    );
  }

  if (error || !blog) {
    return (
      <div className="min-h-screen bg-[#07070c] text-white flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-[#101018] border border-gray-800 rounded-2xl p-6 text-center space-y-3">
          <BookOpen size={30} className="text-amber-400 mx-auto" />
          <h1 className="text-lg font-black">{error || 'Blog Article Not Found'}</h1>
          <Link to="/" className="inline-flex items-center gap-1.5 px-4 py-2 bg-amber-500 text-black font-bold text-xs rounded-xl">
            <ArrowLeft size={14} /> Go Home
          </Link>
        </div>
      </div>
    );
  }

  const digits = String(store?.phone || '').replace(/\D/g, '');
  const waNumber = digits.length === 10 ? `91${digits}` : digits;

  return (
    <div className="min-h-screen bg-[#07070c] text-gray-200 py-8 px-4">
      <article className="max-w-3xl mx-auto bg-[#101018] border border-gray-800 rounded-3xl overflow-hidden shadow-2xl">
        <header className="p-6 md:p-8 border-b border-gray-800 bg-gradient-to-br from-amber-950/30 via-[#101018] to-[#12121d] space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <img
                src={store?.logoUrl || '/logo.png'}
                alt={store?.businessName || 'Store'}
                className="w-9 h-9 rounded-xl object-cover border border-gray-700"
                onError={(e) => { e.currentTarget.src = '/logo.png'; }}
              />
              <div>
                <div className="text-xs font-black text-white">{store?.businessName || 'DealClose Business'}</div>
                <div className="text-[10px] text-amber-300 font-mono flex items-center gap-1">
                  <Clock size={10} /> {blog.readTime || '3 min read'}
                </div>
              </div>
            </div>
            {store?.userId && (
              <Link
                to={`/card/${store.userId}${store.workspaceId ? `?ws=${store.workspaceId}` : ''}`}
                className="px-3 py-1.5 rounded-xl bg-emerald-600/20 border border-emerald-500/40 text-emerald-300 hover:text-white text-xs font-bold flex items-center gap-1"
              >
                Visit Digital Card <ExternalLink size={12} />
              </Link>
            )}
          </div>

          <h1 className="text-2xl md:text-3xl font-black text-white leading-snug">{blog.title}</h1>

          {blog.seoKeywords && (
            <div className="flex flex-wrap gap-1.5">
              {String(blog.seoKeywords)
                .split(',')
                .map((kw, idx) => kw.trim())
                .filter(Boolean)
                .map((kw, idx) => (
                  <span
                    key={idx}
                    className="text-[10px] font-mono bg-amber-500/10 border border-amber-500/30 text-amber-300 px-2 py-0.5 rounded-full"
                  >
                    #{kw}
                  </span>
                ))}
            </div>
          )}
        </header>

        <div className="p-6 md:p-8 space-y-6">
          <div className="text-sm md:text-base text-gray-200 leading-relaxed whitespace-pre-line">
            {blog.content || `Learn more about ${blog.title} directly with ${store?.businessName || 'our team'}.`}
          </div>

          <div className="pt-6 border-t border-gray-800 flex flex-wrap items-center gap-3">
            {waNumber && (
              <a
                href={`https://wa.me/${waNumber}?text=${encodeURIComponent(`Hi ${store?.businessName || ''}, I read your article "${blog.title}" and want more details.`)}`}
                target="_blank"
                rel="noreferrer"
                className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center gap-1.5"
              >
                <MessageCircle size={14} /> WhatsApp Inquiry
              </a>
            )}
            {store?.phone && (
              <a
                href={`tel:${store.phone}`}
                className="px-4 py-2.5 rounded-xl bg-blue-600/20 border border-blue-500/40 text-blue-300 hover:text-white font-bold text-xs flex items-center gap-1.5"
              >
                <PhoneCall size={14} /> Call {store.phone}
              </a>
            )}
          </div>
        </div>
      </article>
    </div>
  );
}
