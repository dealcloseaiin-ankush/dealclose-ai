const User = require('../models/userModel');
const Post = require('../models/postModel');
const aiService = require('./aiService');
const { automationQueue } = require('../workers/automationWorker');
const { getReplicateClient, extractReplicateUrl } = require('../utils/replicateHelper');

const SDXL_LIGHTNING_MODEL =
  'bytedance/sdxl-lightning-4step:5599ed30703defd1d160a25a63321b4dec97101d98b4674bcc56e41f62f35637';

const FALLBACK_SHOP_IMAGE =
  'https://images.unsplash.com/photo-1556740738-b6a63e27c4df?w=1080&q=80';

function buildLocalHashtags(businessName, category, city, area) {
  const cleanTag = (str) =>
    String(str || '')
      .replace(/[^a-zA-Z0-9]/g, '')
      .slice(0, 28);
  const tags = [
    cleanTag(businessName),
    cleanTag(city),
    cleanTag(area),
    cleanTag(category?.split(/[&/,]/)[0]),
    'LocalBusiness',
    'IndiaBusiness'
  ].filter(Boolean);
  return [...new Set(tags)].slice(0, 6).map((t) => `#${t}`).join(' ');
}

function resolveBusinessContext(user, workspaceId = 'main') {
  let ws = null;
  if (workspaceId && workspaceId !== 'main' && workspaceId !== 'main_business' && Array.isArray(user.workspaces)) {
    ws = user.workspaces.find(
      (w) => String(w._id) === String(workspaceId) || String(w.id) === String(workspaceId)
    );
  }

  const businessName = ws?.name || user.businessName || user.fullName || 'Our Store';
  const category = ws?.description || user.category || user.businessDescription || 'Local Business';
  const city = user.city || '';
  const area = user.area || '';
  const locationText = [area, city].filter(Boolean).join(', ') || ws?.address || user.brandKit?.address || 'India';
  const phone = ws?.phone || ws?.ownerPhone || user.ownerPhone || user.phone || user.brandKit?.phone || '';
  const logoUrl = ws?.logoUrl || ws?.logo || user.brandKit?.logoUrl || user.logo || user.digitalCardConfig?.avatarUrl || '';
  const products = Array.isArray(ws?.digitalCardConfig?.products) && ws.digitalCardConfig.products.length > 0
    ? ws.digitalCardConfig.products
    : (Array.isArray(user.digitalCardConfig?.products) ? user.digitalCardConfig.products : []);

  return { businessName, category, city, area, locationText, phone, logoUrl, products };
}

/**
 * Generates a real 2-Mode AI Social Post (Shop/Brand Showcase OR Product-Focused)
 * using the user's single-source Business Brain profile, Replicate image model (or uploaded product photo),
 * and Gemini/OpenAI caption writer, with optional instant publishing / scheduling.
 */
exports.generateBusinessAiPost = async ({
  userId,
  workspaceId = 'main',
  mode = 'shop',
  productName = '',
  productPrice = '',
  productImageUrl = '',
  useUploadedImage = true,
  offerText = '',
  customPrompt = '',
  language = 'Hinglish',
  platforms = ['instagram', 'facebook'],
  autoPublish = false,
  autoSchedule = false,
  scheduledAt = null
}) => {
  const user = await User.findById(userId).lean();
  if (!user) throw new Error('User not found');

  const ctx = resolveBusinessContext(user, workspaceId);
  const cleanMode = mode === 'product' ? 'product' : 'shop';

  let matchedProduct = null;
  if (cleanMode === 'product') {
    if (productName) {
      matchedProduct = ctx.products.find(
        (p) => String(p.name || '').toLowerCase() === String(productName).trim().toLowerCase()
      );
    }
    if (!matchedProduct && ctx.products.length > 0 && !productName) {
      matchedProduct = ctx.products[0];
    }
  }

  const finalProductName = String(productName || matchedProduct?.name || '').trim();
  const finalProductPrice = String(productPrice || matchedProduct?.price || '').trim();
  const savedProductImg = String(productImageUrl || matchedProduct?.image || '').trim();

  let imageUrl = '';
  let imageSource = 'fallback';

  // Use uploaded/saved product photo when available for product-focused posts
  if (cleanMode === 'product' && useUploadedImage !== false && /^https?:\/\//i.test(savedProductImg)) {
    imageUrl = savedProductImg;
    imageSource = 'product_photo';
  } else if (cleanMode === 'shop' && /^https?:\/\//i.test(productImageUrl) && useUploadedImage === true) {
    imageUrl = productImageUrl.trim();
    imageSource = 'shop_photo';
  }

  // Generate creative image via Replicate SDXL Lightning if no uploaded photo was kept
  if (!imageUrl) {
    const replicate = getReplicateClient();
    const visualPrompt =
      cleanMode === 'product'
        ? `Commercial high-resolution product advertisement poster photo of ${finalProductName || ctx.category}, sold by ${ctx.businessName} in ${ctx.locationText}, ${customPrompt || 'clean studio lighting, authentic Indian retail product presentation, vibrant crisp photography, 8k'}`
        : `Modern inviting commercial storefront and brand banner photography for ${ctx.businessName}, ${ctx.category} in ${ctx.locationText}, ${customPrompt || 'warm professional lighting, trustworthy Indian business showroom, ultra realistic commercial photography, 8k'}`;

    if (replicate) {
      try {
        const output = await replicate.run(SDXL_LIGHTNING_MODEL, { input: { prompt: visualPrompt } });
        const generatedUrl = extractReplicateUrl(output);
        if (generatedUrl) {
          imageUrl = generatedUrl;
          imageSource = 'replicate_ai';
        }
      } catch (repErr) {
        console.warn('[AI Studio Generator] Replicate warning:', repErr.message);
      }
    }
  }

  if (!imageUrl) {
    imageUrl = ctx.logoUrl || FALLBACK_SHOP_IMAGE;
    imageSource = ctx.logoUrl ? 'brand_logo' : 'stock_fallback';
  }

  // Build authentic caption via AI (with deterministic fallback)
  const hashtags = buildLocalHashtags(ctx.businessName, ctx.category, ctx.city, ctx.area);
  const topNames = ctx.products.map((p) => p.name).filter(Boolean).slice(0, 4).join(', ');
  const aiSystem = `You are an expert Indian social media copywriter writing for "${ctx.businessName}" (${ctx.category}) located in ${ctx.locationText}. Reply ONLY with the final post caption + hashtags, no triple backticks, no placeholder brackets like [Name]. Never invent fake % discounts unless explicitly provided in Offer Details.`;

  const userPrompt =
    cleanMode === 'product'
      ? `Write a high-converting Instagram & Facebook ${language} post caption for PRODUCT: "${finalProductName || ctx.category}"${finalProductPrice ? ` (Price: ${finalProductPrice})` : ''}.
Shop: ${ctx.businessName}, Location: ${ctx.locationText}${ctx.phone ? `, Phone/WhatsApp: ${ctx.phone}` : ''}.
Offer Details: ${offerText || 'Genuine quality & ready stock available'}.
Extra instructions: ${customPrompt || 'Short punchy hook, bullet highlights, strong DM/Comment CTA'}.
Include local hashtags: ${hashtags}`
      : `Write a high-converting Instagram & Facebook ${language} Dukaan / Brand Showcase post caption for "${ctx.businessName}" (${ctx.category}) in ${ctx.locationText}.
Top products/services: ${topNames || ctx.category}.
Offer Details: ${offerText || 'Trusted service & best rates in town'}.
Contact: ${ctx.phone || 'DM us'}.
Extra instructions: ${customPrompt || 'Build local trust, invite store visits & DM inquiries'}.
Include local hashtags: ${hashtags}`;

  let caption = '';
  try {
    caption = await aiService.generateAIResponse(userPrompt, aiSystem, 'instagram', userId);
    caption = String(caption || '').replace(/```[a-z]*\n?/gi, '').replace(/```/g, '').trim();
  } catch (aiErr) {
    console.warn('[AI Studio Generator] AI text fallback:', aiErr.message);
  }

  if (!caption) {
    if (cleanMode === 'product') {
      caption = `✨ ${finalProductName || ctx.category}${finalProductPrice ? ` — ${finalProductPrice}` : ''}\n\n🏪 ${ctx.businessName} (${ctx.locationText})\n${offerText ? `🎁 ${offerText}\n` : ''}✅ Genuine Quality • Fast Service${ctx.phone ? `\n📲 WhatsApp / Call: ${ctx.phone}` : ''}\n\n💬 Rate & details ke liye comment karein "PRICE" ya DM bhejein!\n\n${hashtags}`;
    } else {
      caption = `🏪 Welcome to ${ctx.businessName} — ${ctx.locationText}!\n\n${topNames ? `🔥 Top Items: ${topNames}\n` : ''}✅ ${ctx.category}\n${offerText ? `🎁 ${offerText}\n` : ''}${ctx.phone ? `📞 Call / WhatsApp: ${ctx.phone}\n` : ''}\nAaj hi visit karein ya DM me message bhejein! 👇\n\n${hashtags}`;
    }
  }

  let savedPost = null;
  if (autoPublish || autoSchedule) {
    const parsedTime = scheduledAt ? new Date(scheduledAt) : new Date(Date.now() + 5 * 60 * 1000);
    const targetSchedule = autoPublish ? new Date() : (Number.isNaN(parsedTime.getTime()) ? new Date(Date.now() + 3600000) : parsedTime);
    const normalizedPlatforms = Array.isArray(platforms) && platforms.length > 0 ? platforms : ['instagram', 'facebook'];

    savedPost = await Post.create({
      userId,
      workspaceId: workspaceId || 'main',
      caption,
      mediaUrls: [{ url: imageUrl, type: 'IMAGE' }],
      platforms: normalizedPlatforms,
      status: 'scheduled',
      scheduledAt: targetSchedule
    });

    const delayMs = autoPublish ? 0 : Math.max(0, targetSchedule.getTime() - Date.now());
    await automationQueue.add(
      'publish_scheduled_post',
      { postId: savedPost._id, userId: savedPost.userId },
      { delay: delayMs, removeOnComplete: true, removeOnFail: false }
    );
  }

  return {
    mode: cleanMode,
    imageUrl,
    imageSource,
    caption,
    hashtags,
    productName: finalProductName,
    post: savedPost,
    businessContext: {
      businessName: ctx.businessName,
      category: ctx.category,
      city: ctx.city,
      area: ctx.area
    }
  };
};
