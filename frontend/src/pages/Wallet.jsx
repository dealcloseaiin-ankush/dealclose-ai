import { useState, useEffect } from 'react';
import toast from 'react-hot-toast';
import { Link } from 'react-router-dom';
import api from '../services/api';

const PLAN_LABELS = {
  free: 'Free Starter',
  ig_basic: 'Instagram Basic (₹99/mo)',
  creator_pro: 'Creator Pro (₹199/mo)',
  catalog_pro: 'Reels Catalog Pro (₹349/mo)',
  review_nfc: 'Google Review + NFC (₹149/mo)'
};

export default function Wallet() {
  const [transactions, setTransactions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [processingKey, setProcessingKey] = useState('');
  const [walletBalance, setWalletBalance] = useState(0);
  const [aiCredits, setAiCredits] = useState(0);
  const [freeAiTokens, setFreeAiTokens] = useState(0);
  const [activePlan, setActivePlan] = useState('free');
  const [planExpiresAt, setPlanExpiresAt] = useState(null);
  const [razorpayKeyId, setRazorpayKeyId] = useState('');
  const [razorpayReady, setRazorpayReady] = useState(true);
  const [customAmount, setCustomAmount] = useState('100');
  const [referralCode, setReferralCode] = useState('DC-REF99');
  const [referralShareUrl, setReferralShareUrl] = useState('');
  const [referredUsers, setReferredUsers] = useState([]);

  useEffect(() => {
    fetchWalletData();
  }, []);

  const fetchWalletData = async () => {
    try {
      const { data } = await api.get('/users/wallet');
      setTransactions(Array.isArray(data.transactions) ? data.transactions : []);
      setWalletBalance(Number(data.walletBalance || 0));
      setAiCredits(Number(data.aiCredits || 0));
      setFreeAiTokens(Number(data.freeAiTokens || 0));
      setActivePlan(data.activePlan || 'free');
      setPlanExpiresAt(data.planExpiresAt || null);
      setRazorpayKeyId(data.razorpayKeyId || '');
      setRazorpayReady(data.razorpayReady !== false);
      if (data.referralCode) setReferralCode(data.referralCode);
      if (data.referralShareUrl) setReferralShareUrl(data.referralShareUrl);
      if (Array.isArray(data.referredUsers)) setReferredUsers(data.referredUsers);
    } catch (error) {
      console.error('Failed to fetch wallet data', error);
      toast.error(error?.response?.data?.message || 'Wallet details load nahi ho paaye');
    } finally {
      setLoading(false);
    }
  };

  const handleCheckout = async ({ itemKey, amount, description }) => {
    if (processingKey) return;
    setProcessingKey(itemKey || `amt_${amount}`);
    try {
      const { data: order } = await api.post('/users/wallet/create-order', {
        ...(itemKey ? { itemKey } : {}),
        ...(amount ? { amount: Number(amount) } : {})
      });

      const checkoutKey = order.keyId || razorpayKeyId || import.meta.env.VITE_RAZORPAY_KEY_ID;
      if (!checkoutKey || checkoutKey.includes('YOUR_RAZORPAY')) {
        toast.error('Server par Razorpay key configured nahi hai.');
        setProcessingKey('');
        return;
      }

      if (typeof window === 'undefined' || !window.Razorpay) {
        toast.error('Razorpay checkout script load nahi hui — internet check karke page refresh karein.');
        setProcessingKey('');
        return;
      }

      const options = {
        key: checkoutKey,
        amount: order.amount,
        currency: order.currency || 'INR',
        name: 'DealClose AI',
        description: order.itemLabel || description || 'DealClose AI Wallet Recharge',
        order_id: order.id,
        handler: async function (response) {
          try {
            const verifyRes = await api.post('/users/wallet/verify', {
              ...response,
              itemKey: order.itemKey || itemKey,
              amountToAdd: order.amountInr || amount
            });
            toast.success(verifyRes.data?.message || 'Payment Successful! Wallet & Credits updated.');
            await fetchWalletData();
          } catch (verifyErr) {
            console.error('Payment verification error:', verifyErr);
            toast.error(verifyErr?.response?.data?.message || 'Payment verify nahi ho paaya. Support se contact karein.');
          } finally {
            setProcessingKey('');
          }
        },
        modal: {
          ondismiss: function () {
            setProcessingKey('');
          }
        },
        theme: { color: '#a855f7' }
      };

      const rzp = new window.Razorpay(options);
      rzp.on('payment.failed', function (resp) {
        toast.error(resp?.error?.description || 'Payment fail ho gaya. Dubara try karein.');
        setProcessingKey('');
      });
      rzp.open();
    } catch (error) {
      console.error('Payment setup failed', error);
      toast.error(error?.response?.data?.message || 'Razorpay order create nahi ho paaya');
      setProcessingKey('');
    }
  };

  const handleCustomRecharge = (e) => {
    e.preventDefault();
    const num = Math.round(Number(customAmount));
    if (!num || num < 10 || num > 50000) {
      toast.error('Kam se kam ₹10 aur maximum ₹50,000 daalein.');
      return;
    }
    handleCheckout({ amount: num, description: `Custom Wallet Recharge (₹${num})` });
  };

  const copyReferral = async () => {
    try {
      await navigator.clipboard.writeText(referralCode);
      toast.success('Referral code copy ho gaya! Share karke 20% off paayein.');
    } catch {
      toast.success(`Referral Code: ${referralCode}`);
    }
  };

  return (
    <div className="min-h-[calc(100vh-4rem)] p-4 md:p-8 bg-[#050505] text-gray-100 font-sans">
      {/* Header */}
      <div className="mb-8 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-3xl md:text-4xl font-extrabold tracking-tight mb-2">
            <span className="text-transparent bg-clip-text bg-gradient-to-r from-purple-400 to-pink-500">
              Billing &amp; AI Token Wallet
            </span>
          </h1>
          <p className="text-gray-400 text-sm">
            DealClose AI Software Plans &amp; AI Token Wallet Recharge (Meta WhatsApp Balance ke liye Meta Billing Hub alag hota hai).
          </p>
        </div>
        <Link
          to="/billing"
          className="self-start sm:self-auto px-4 py-2 rounded-xl bg-[#141420] border border-gray-700 hover:border-purple-500 text-xs font-bold text-gray-200 transition-colors"
        >
          View AI Usage &amp; Meta Analytics →
        </Link>
      </div>

      {!razorpayReady && (
        <div className="mb-6 p-4 rounded-2xl bg-amber-950/50 border border-amber-500/40 text-amber-200 text-xs font-semibold">
          ⚠️ Razorpay gateway server par abhi configured nahi hai (`RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET`). Live server par keys set hote hi checkout turant chalega.
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 mb-10 max-w-5xl">
        {/* AI Credits & Balance Card */}
        <div className="bg-[#111111] border border-gray-800 rounded-3xl p-6 md:p-8 shadow-2xl relative overflow-hidden space-y-6">
          <div className="absolute top-0 right-0 w-64 h-64 bg-purple-500/10 rounded-full blur-3xl pointer-events-none" />
          <div className="relative z-10 space-y-4">
            <div className="flex flex-wrap justify-between items-start gap-4">
              <div>
                <h2 className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-1">Wallet Balance</h2>
                <div className="flex items-end gap-3">
                  <p className="text-4xl font-black text-emerald-400 font-mono">₹{walletBalance.toFixed(2)}</p>
                  <span className="text-[11px] text-purple-300 font-semibold mb-1 bg-purple-500/15 border border-purple-500/30 px-2.5 py-0.5 rounded-full">
                    {PLAN_LABELS[activePlan] || activePlan}
                  </span>
                </div>
                {planExpiresAt && (
                  <p className="text-[11px] text-gray-400 mt-1">
                    Plan Valid Till: {new Date(planExpiresAt).toLocaleDateString('en-IN')}
                  </p>
                )}
              </div>

              <div className="text-right">
                <div className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-1">AI Token Units</div>
                <p className="text-3xl font-black text-white font-mono">{aiCredits}</p>
                <p className="text-[10px] text-gray-500">{freeAiTokens.toLocaleString()} raw tokens left</p>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2.5 pt-2">
              <button
                type="button"
                disabled={Boolean(processingKey)}
                onClick={() => handleCheckout({ itemKey: 'pack_99', amount: 99, description: 'Starter Pack (₹99)' })}
                className="p-3 bg-gray-900 border border-purple-500/40 hover:border-purple-400 rounded-xl text-center transition-all disabled:opacity-50 cursor-pointer"
              >
                <div className="text-[10px] text-purple-400 font-bold uppercase">Starter Pack</div>
                <div className="text-lg font-black text-white font-mono">₹99</div>
                <div className="text-[9px] text-emerald-400 font-bold">+100 Tokens</div>
                <div className="text-[8px] text-gray-500 mt-0.5">
                  {processingKey === 'pack_99' ? 'Opening...' : '3-Mo Rollover'}
                </div>
              </button>

              <button
                type="button"
                disabled={Boolean(processingKey)}
                onClick={() => handleCheckout({ itemKey: 'pack_299', amount: 299, description: 'Popular Pack (₹299)' })}
                className="p-3 bg-purple-950/40 border border-purple-500 hover:border-purple-300 rounded-xl text-center transition-all shadow-md disabled:opacity-50 cursor-pointer"
              >
                <div className="text-[10px] text-amber-400 font-bold uppercase">Popular ⭐</div>
                <div className="text-lg font-black text-white font-mono">₹299</div>
                <div className="text-[9px] text-emerald-400 font-bold">+400 Tokens</div>
                <div className="text-[8px] text-amber-300/80 mt-0.5">
                  {processingKey === 'pack_299' ? 'Opening...' : 'Max Value'}
                </div>
              </button>

              <button
                type="button"
                disabled={Boolean(processingKey)}
                onClick={() => handleCheckout({ itemKey: 'pack_499', amount: 499, description: 'Pro Scale Pack (₹499)' })}
                className="p-3 bg-gray-900 border border-gray-700 hover:border-gray-500 rounded-xl text-center transition-all disabled:opacity-50 cursor-pointer"
              >
                <div className="text-[10px] text-gray-400 font-bold uppercase">Pro Scale</div>
                <div className="text-lg font-black text-white font-mono">₹499</div>
                <div className="text-[9px] text-emerald-400 font-bold">+800 Tokens</div>
                <div className="text-[8px] text-gray-500 mt-0.5">
                  {processingKey === 'pack_499' ? 'Opening...' : 'High Volume'}
                </div>
              </button>
            </div>

            {/* Custom INR Recharge Form */}
            <form onSubmit={handleCustomRecharge} className="flex flex-wrap items-center gap-2 pt-1">
              <div className="flex-1 min-w-[140px] flex items-center bg-[#09090d] border border-gray-700 rounded-xl px-3 py-2">
                <span className="text-gray-400 font-bold mr-1.5">₹</span>
                <input
                  type="number"
                  min="10"
                  max="50000"
                  value={customAmount}
                  onChange={(e) => setCustomAmount(e.target.value)}
                  placeholder="Amount (e.g. 100)"
                  className="w-full bg-transparent text-white text-sm font-mono outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={Boolean(processingKey)}
                className="px-4 py-2.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:opacity-95 text-white font-bold text-xs rounded-xl shadow disabled:opacity-50 cursor-pointer"
              >
                {processingKey.startsWith('amt_') ? 'Processing...' : '⚡ Custom Recharge'}
              </button>
            </form>

            {/* AI Scope Notice */}
            <div className="bg-black/60 border border-gray-800 rounded-xl p-3 text-[11px] text-gray-400 space-y-1">
              <span className="font-bold text-gray-300 block">🎯 AI Token Scope (Zero Tokens Wasted on Comments):</span>
              <p>• Public post comment shortcuts are <strong>100% Free &amp; Unlimited</strong> (Zero tokens used).</p>
              <p>• Tokens are used ONLY for <strong>In-Depth DM Sales Chats</strong>, <strong>Google 5-Star Reviews</strong> &amp; <strong>1-Star Negative Review Auto-Recovery</strong>.</p>
            </div>
          </div>
        </div>

        {/* Refer & Earn Card */}
        <div className="bg-gradient-to-br from-[#1a1525] to-[#111] border border-purple-500/30 rounded-3xl p-6 md:p-8 relative overflow-hidden space-y-4">
          <div>
            <h3 className="text-xl font-bold text-white mb-1">🎁 Refer &amp; Both Earn (+500 Free AI Tokens)</h3>
            <p className="text-xs text-gray-400">
              अपना रेफरल लिंक दूसरे बिज़नेस मालिकों को भेजें — जॉइन करते ही आपको और उन्हें <strong>दोनों को +500 Bonus AI Tokens</strong> मिलेंगे और नीचे लाइव दिखेगा किसने जॉइन किया!
            </p>
          </div>

          <div className="bg-black/50 border border-gray-800 rounded-xl p-3 space-y-2">
            <div className="flex justify-between items-center">
              <span className="text-lg font-mono text-purple-400 font-bold tracking-wider">{referralCode}</span>
              <button
                type="button"
                onClick={copyReferral}
                className="bg-gray-800 hover:bg-gray-700 text-white px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer"
              >
                Copy Code
              </button>
            </div>
            <div className="text-[11px] font-mono text-gray-400 break-all bg-black/60 p-2 rounded-lg border border-gray-800">
              {referralShareUrl || `https://dealcloseai.in/register?ref=${referralCode}`}
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  const url = referralShareUrl || `https://dealcloseai.in/register?ref=${referralCode}`;
                  const msg = `Namaste! Main DealClose AI use kar raha hoon WhatsApp, Instagram Auto-DM aur AI Calling ke liye. Mere referral link se join karein — aapko +500 Extra AI Tokens milenge:\n👉 ${url}`;
                  window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank');
                }}
                className="flex-1 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-lg cursor-pointer"
              >
                📲 Share Link on WhatsApp
              </button>
              <button
                type="button"
                onClick={async () => {
                  const url = referralShareUrl || `https://dealcloseai.in/register?ref=${referralCode}`;
                  await navigator.clipboard?.writeText(url);
                  toast.success('Referral Link copied!');
                }}
                className="px-3 py-2 bg-purple-600/30 border border-purple-500/40 text-purple-200 font-bold text-xs rounded-lg cursor-pointer"
              >
                Copy Link
              </button>
            </div>
          </div>

          <div className="bg-black/40 border border-gray-800 rounded-xl p-3 space-y-1.5">
            <div className="text-xs font-bold text-emerald-400">
              👥 Businesses Joined Using Your Link ({referredUsers.length})
            </div>
            {referredUsers.length === 0 ? (
              <p className="text-[11px] text-gray-500">
                Abhi tak kisi ne aapke link se register nahi kiya hai. Upar WhatsApp par share karein!
              </p>
            ) : (
              <div className="space-y-1 max-h-32 overflow-y-auto">
                {referredUsers.map((ru) => (
                  <div key={ru.id} className="flex items-center justify-between text-[11px] bg-black/50 px-2.5 py-1.5 rounded-lg border border-gray-800">
                    <span className="font-bold text-white">{ru.name}</span>
                    <span className="text-emerald-300 font-mono text-[10px]">
                      {new Date(ru.joinedAt).toLocaleDateString('en-IN')} • ✅ Joined
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Subscription Plans Status */}
      <div className="mb-12">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-6">
          <div>
            <h2 className="text-2xl font-bold text-white">Your Software Subscriptions</h2>
            <p className="text-xs text-gray-400">Choose modular single-channel or all-in-one automation plans.</p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          {/* Instagram Basic Plan */}
          <div className="bg-[#111] border border-gray-800 hover:border-pink-500/40 transition-all rounded-2xl p-6 flex flex-col justify-between">
            <div>
              <div className="flex justify-between items-start mb-3">
                <div>
                  <span className="text-[10px] font-black text-pink-400 uppercase tracking-wider bg-pink-950/60 px-2.5 py-0.5 rounded-full border border-pink-500/30">
                    Rule-Based
                  </span>
                  <h3 className="text-lg font-bold text-white mt-1">📸 Instagram Basic</h3>
                </div>
                <span className="text-lg font-black text-white font-mono">
                  ₹99 <span className="text-xs font-normal text-gray-400">/mo</span>
                </span>
              </div>
              <p className="text-xs text-gray-400 mb-4">Unlimited keyword Comment-to-DM without AI cost.</p>
              <ul className="text-xs space-y-1.5 mb-6 text-gray-300">
                <li className="flex items-center gap-2">✓ Unlimited Reel Comment-to-DM</li>
                <li className="flex items-center gap-2">✓ Story &amp; Post Auto-DM Replies</li>
                <li className="flex items-center gap-2">✓ 1 Instagram Business Account</li>
                <li className="flex items-center gap-2 text-gray-500">✕ No AI Tokens / No Post AI</li>
              </ul>
            </div>
            <button
              type="button"
              disabled={Boolean(processingKey)}
              onClick={() => handleCheckout({ itemKey: 'ig_basic', amount: 99, description: 'Instagram Basic Plan (₹99/mo)' })}
              className="w-full py-2.5 bg-pink-950/80 hover:bg-pink-900 border border-pink-500/40 text-pink-300 rounded-xl text-xs font-black transition-colors disabled:opacity-50 cursor-pointer"
            >
              {activePlan === 'ig_basic'
                ? 'Active Plan ✅ (Renew ₹99)'
                : processingKey === 'ig_basic'
                  ? 'Opening Razorpay...'
                  : 'Activate Instagram Basic (₹99)'}
            </button>
          </div>

          {/* Instagram Creator Pro Plan */}
          <div className="bg-[#111] border border-purple-500/60 hover:border-purple-400 transition-all rounded-2xl p-6 flex flex-col justify-between relative overflow-hidden">
            <div>
              <div className="flex justify-between items-start mb-3">
                <div>
                  <span className="text-[10px] font-black text-purple-300 uppercase tracking-wider bg-purple-950/60 px-2.5 py-0.5 rounded-full border border-purple-500/40">
                    AI Reach Growth
                  </span>
                  <h3 className="text-lg font-bold text-white mt-1">✨ Creator Pro</h3>
                </div>
                <span className="text-lg font-black text-transparent bg-clip-text bg-gradient-to-r from-purple-400 to-pink-400 font-mono">
                  ₹199 <span className="text-xs font-normal text-gray-400">/mo</span>
                </span>
              </div>
              <p className="text-xs text-gray-400 mb-4">Comment-to-DM + AI compares top vs low-view posts for viral reach.</p>
              <ul className="text-xs space-y-1.5 mb-6 text-gray-300">
                <li className="flex items-center gap-2">✓ Unlimited Comment-to-DM</li>
                <li className="flex items-center gap-2">✓ <strong>Monthly 10 Deep AI Post Analyses</strong></li>
                <li className="flex items-center gap-2">✓ Viral Hook &amp; Caption Suggestions</li>
                <li className="flex items-center gap-2">✓ +250 AI Token Units Included</li>
              </ul>
            </div>
            <button
              type="button"
              disabled={Boolean(processingKey)}
              onClick={() => handleCheckout({ itemKey: 'creator_pro', amount: 199, description: 'Creator Pro Plan (₹199/mo)' })}
              className="w-full py-2.5 bg-purple-600 hover:bg-purple-500 text-white rounded-xl text-xs font-black transition-all shadow-md shadow-purple-600/30 disabled:opacity-50 cursor-pointer"
            >
              {activePlan === 'creator_pro'
                ? 'Active Plan ✅ (Renew ₹199)'
                : processingKey === 'creator_pro'
                  ? 'Opening Razorpay...'
                  : 'Activate Creator Pro (₹199)'}
            </button>
          </div>

          {/* Instagram Reels Catalog Pro Plan */}
          <div className="bg-gradient-to-br from-[#1a1408] to-[#111] border-2 border-amber-500/80 rounded-2xl p-6 relative overflow-hidden flex flex-col justify-between shadow-xl shadow-amber-500/10">
            <div className="absolute top-2 right-2 bg-gradient-to-r from-amber-500 to-orange-500 text-black font-black text-[9px] px-2 py-0.5 rounded-md uppercase">
              E-Commerce 🔥
            </div>
            <div>
              <div className="flex justify-between items-start mb-3">
                <div>
                  <span className="text-[10px] font-black text-amber-400 uppercase tracking-wider bg-amber-950/60 px-2.5 py-0.5 rounded-full border border-amber-500/30">
                    Catalog &amp; Orders
                  </span>
                  <h3 className="text-lg font-bold text-white mt-1">🛍️ Reels Catalog Pro</h3>
                </div>
              </div>
              <div className="text-xl font-black text-amber-300 font-mono mb-2">
                ₹349 <span className="text-xs font-normal text-gray-400">/mo</span>
              </div>
              <p className="text-xs text-gray-400 mb-4">Tag 4+ products per Reel, send DM carousels &amp; collect UPI/WhatsApp orders.</p>
              <ul className="text-xs space-y-1.5 mb-6 text-gray-300">
                <li className="flex items-center gap-2">✓ Unlimited Catalog &amp; CSV Upload</li>
                <li className="flex items-center gap-2">✓ <strong>Reel-to-Catalog 4-Product Tagging</strong></li>
                <li className="flex items-center gap-2">✓ <strong>1-Click Direct UPI &amp; WhatsApp Order</strong></li>
                <li className="flex items-center gap-2">✓ +500 AI Token Units Included</li>
              </ul>
            </div>
            <button
              type="button"
              disabled={Boolean(processingKey)}
              onClick={() => handleCheckout({ itemKey: 'catalog_pro', amount: 349, description: 'Reels Catalog Pro Plan (₹349/mo)' })}
              className="w-full py-2.5 bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-black rounded-xl text-xs font-black transition-all shadow-md shadow-amber-500/20 disabled:opacity-50 cursor-pointer"
            >
              {activePlan === 'catalog_pro'
                ? 'Active Plan ✅ (Renew ₹349)'
                : processingKey === 'catalog_pro'
                  ? 'Opening Razorpay...'
                  : 'Activate Catalog Pro (₹349)'}
            </button>
          </div>

          {/* Google 5-Star Review & Smart Card Plan */}
          <div className="bg-[#111] border border-gray-800 hover:border-emerald-500/40 transition-all rounded-2xl p-6 flex flex-col justify-between">
            <div>
              <div className="flex justify-between items-start mb-3">
                <div>
                  <span className="text-[10px] font-black text-emerald-400 uppercase tracking-wider bg-emerald-950/60 px-2.5 py-0.5 rounded-full border border-emerald-500/30">
                    Local Business
                  </span>
                  <h3 className="text-lg font-bold text-white mt-1">🌟 Google Review + NFC</h3>
                </div>
                <span className="text-lg font-black text-emerald-300 font-mono">
                  ₹149 <span className="text-xs font-normal text-gray-400">/mo</span>
                </span>
              </div>
              <p className="text-xs text-gray-400 mb-4">1-Tap Google Review Booster + Smart Digital NFC Business Card.</p>
              <ul className="text-xs space-y-1.5 mb-6 text-gray-300">
                <li className="flex items-center gap-2">✓ 1-Tap 5-Star Google Review Booster QR</li>
                <li className="flex items-center gap-2">✓ Smart Digital Business Card (/card/:id)</li>
                <li className="flex items-center gap-2">✓ Direct WhatsApp Order &amp; Location Link</li>
                <li className="flex items-center gap-2">✓ +100 AI Token Units Included</li>
              </ul>
            </div>
            <button
              type="button"
              disabled={Boolean(processingKey)}
              onClick={() => handleCheckout({ itemKey: 'review_nfc', amount: 149, description: 'Google Review + NFC Plan (₹149/mo)' })}
              className="w-full py-2.5 bg-emerald-950/80 hover:bg-emerald-900 border border-emerald-500/40 text-emerald-300 rounded-xl text-xs font-black transition-colors disabled:opacity-50 cursor-pointer"
            >
              {activePlan === 'review_nfc'
                ? 'Active Plan ✅ (Renew ₹149)'
                : processingKey === 'review_nfc'
                  ? 'Opening Razorpay...'
                  : 'Activate Review Booster (₹149)'}
            </button>
          </div>
        </div>
      </div>

      {/* Transactions Table */}
      <h2 className="text-xl font-bold text-white mb-6">Transaction History</h2>
      <div className="bg-[#111111] border border-gray-800 rounded-2xl shadow-2xl overflow-x-auto">
        <table className="w-full text-left border-collapse whitespace-nowrap">
          <thead>
            <tr className="bg-[#1a1a1a] text-gray-400 border-b border-gray-800 text-sm uppercase tracking-wider">
              <th className="p-5 font-semibold">Date</th>
              <th className="p-5 font-semibold">Description</th>
              <th className="p-5 font-semibold text-right">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-800">
            {loading ? (
              <tr>
                <td colSpan="3" className="text-center p-8 text-gray-500">
                  Loading transactions...
                </td>
              </tr>
            ) : transactions.length === 0 ? (
              <tr>
                <td colSpan="3" className="text-center p-8 text-gray-500">
                  No transactions yet.
                </td>
              </tr>
            ) : (
              transactions.map((tx) => (
                <tr key={tx.id} className="hover:bg-gray-900/50 transition-colors">
                  <td className="p-5 text-gray-400">{tx.date}</td>
                  <td className="p-5 font-medium text-gray-200">{tx.description}</td>
                  <td className={`p-5 font-bold text-right ${tx.amount >= 0 ? 'text-green-400' : 'text-rose-400'}`}>
                    {tx.amount >= 0 ? '+' : '-'}₹{Math.abs(tx.amount || 0).toFixed(2)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
