const MediaAsset = require('../models/mediaAssetModel');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { uploadToCloudinary } = require('../services/cloudinaryService');
const { hasValidReplicateToken, getReplicateClient, extractReplicateUrl } = require('../utils/replicateHelper');
const aiService = require('../services/aiService');

// Resolve FFmpeg binary (Bundled via @ffmpeg-installer/ffmpeg or system PATH)
let ffmpegPath = 'ffmpeg';
try {
  const ffmpegInstaller = require('@ffmpeg-installer/ffmpeg');
  if (ffmpegInstaller && ffmpegInstaller.path) {
    ffmpegPath = ffmpegInstaller.path;
  }
} catch (e) {
  console.warn('[Video Studio] @ffmpeg-installer not found, defaulting to system ffmpeg');
}

// Ensure temp video storage directory exists
const UPLOADS_DIR = path.join(__dirname, '../../uploads/videos');
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

// --- AI API HELPER FUNCTIONS ---

// Helper function to run Replicate AI Models
const runReplicateModel = async (modelVersion, inputParams) => {
  if (!hasValidReplicateToken()) {
    throw new Error("REPLICATE_API_TOKEN is missing or placeholder in .env file");
  }
  const token = process.env.REPLICATE_API_TOKEN.trim();

  // 1. Start the prediction
  let response = await fetch("https://api.replicate.com/v1/predictions", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ version: modelVersion, input: inputParams })
  });
  let prediction = await response.json();

  if (prediction.error) throw new Error(prediction.error);

  // 2. Poll the API until the generation is complete
  while (prediction.status === "starting" || prediction.status === "processing") {
    await new Promise(resolve => setTimeout(resolve, 2000)); // Wait 2 seconds
    const pollResponse = await fetch(prediction.urls.get, {
      headers: { "Authorization": `Bearer ${token}` }
    });
    prediction = await pollResponse.json();
  }

  if (prediction.status === "failed") throw new Error("AI Generation failed on Replicate.");
  return prediction.output;
};

// --- NEW PIPELINE CONTROLLERS ---

exports.generateAudio = async (req, res) => {
  try {
    const { text, voiceId } = req.body;
    
    const apiKey = process.env.ELEVENLABS_API_KEY;
    if (!apiKey) throw new Error("ELEVENLABS_API_KEY is missing in .env");

    // Default voice: 'Rachel' (or use provided voiceId)
    const vId = voiceId || "21m00Tcm4TlvDq8ikWAM"; 
    
    const response = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${vId}`, {
      method: 'POST',
      headers: {
        'Accept': 'audio/mpeg',
        'xi-api-key': apiKey,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ text, model_id: "eleven_monolingual_v1", voice_settings: { stability: 0.5, similarity_boost: 0.5 } })
    });

    if (!response.ok) throw new Error("Failed to generate audio from ElevenLabs");

    // In production: Upload this buffer to AWS S3 / Supabase Storage and get the URL
    // For now, sending a fallback mock URL if storage isn't setup
    const audioUrl = "https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3"; 
    
    const asset = await MediaAsset.create({ type: 'audio', url: audioUrl, prompt: text, isPublic: true });
    res.json({ message: "Audio generated", url: audioUrl, assetId: asset._id });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

exports.generateImage = async (req, res) => {
  try {
    const { prompt } = req.body;
    if (!prompt) return res.status(400).json({ success: false, message: 'Prompt is required' });

    const replicate = getReplicateClient();
    if (!replicate) {
      return res.status(200).json({
        success: true,
        url: "https://images.unsplash.com/photo-1618331835717-801e976710b2?q=80&w=1000&auto=format&fit=crop",
        isMock: true,
        reason: 'REPLICATE_API_TOKEN missing'
      });
    }

    console.log("[Video Studio] Generating Image with Replicate (SDXL Model)...");

    // Using SDXL Lightning (Fast and cost-effective)
    const output = await replicate.run(
      "bytedance/sdxl-lightning-4step:5599ed30703defd1d160a25a63321b4dec97101d98b4674bcc56e41f62f35637",
      {
        input: {
          prompt: prompt + ", cinematic, 8k, highly detailed, professional photography"
        }
      }
    );

    const imageUrl = extractReplicateUrl(output);
    if (!imageUrl) throw new Error('Replicate returned empty image output');
    res.status(200).json({ success: true, url: imageUrl, isMock: false });
  } catch (error) {
    console.error("Image Gen Error:", error);
    // Replicate API limit exhausted fallback
    console.log("Using fallback mock image to prevent app crash...");
    res.status(200).json({
      success: true,
      url: "https://images.unsplash.com/photo-1618331835717-801e976710b2?q=80&w=1000&auto=format&fit=crop",
      isMock: true,
      reason: error?.message || 'Replicate request failed'
    });
  }
};

exports.animateImage = async (req, res) => {
  try {
    const { imageUrl, imageData } = req.body;
    const sourceImage = imageData || imageUrl;
    if (!sourceImage) return res.status(400).json({ success: false, message: 'Image URL or image data is required' });
    if (String(sourceImage).startsWith('blob:')) {
      return res.status(400).json({ success: false, message: 'Local blob URL cannot be read by Replicate cloud. Please re-upload the image.' });
    }

    const replicate = getReplicateClient();
    if (!replicate) {
      return res.status(200).json({
        success: true,
        url: "https://www.w3schools.com/html/mov_bbb.mp4",
        isMock: true,
        reason: 'REPLICATE_API_TOKEN missing'
      });
    }

    console.log("[Video Studio] Animating Image to Video (Stable Video Diffusion)...");

    const output = await replicate.run(
      "stability-ai/stable-video-diffusion:3f0457e4619daac51203dedb472816fd4af51f3149fa7a9e0b5ffcf1b8172438",
      { input: { cond_aug: 0.02, dec_add_noise: true, image: sourceImage } }
    );

    const videoUrl = extractReplicateUrl(output);
    if (!videoUrl) throw new Error('Replicate returned empty video output');
    res.status(200).json({ success: true, url: videoUrl, isMock: false });
  } catch (error) {
    console.error("Video Gen Error:", error);
    // Replicate API limit exhausted fallback
    console.log("Using fallback mock video to prevent app crash...");
    res.status(200).json({
      success: true,
      url: "https://www.w3schools.com/html/mov_bbb.mp4",
      isMock: true,
      reason: error?.message || 'Replicate request failed'
    });
  }
};

exports.generateLipSync = async (req, res) => {
  try {
    const { avatarImageUrl, script } = req.body;
    
    // Note: SadTalker requires an audio file, so ideally script should be converted to audio first.
    // Assuming frontend passes audioUrl or we generate it. Using mock audio for syntax completeness.
    const audioUrl = "https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3";

    // Call Replicate: SadTalker for Lip-Sync
    const output = await runReplicateModel(
      "3aa3dac9353cc4d6bd62a8f95957bd844003b401ca4e4a9b33baa574c549d376", // SadTalker Model ID
      { source_image: avatarImageUrl, driven_audio: audioUrl }
    );
    const videoUrl = output;
    
    // Save Avatar video as PRIVATE (isPublic: false) because it's user's personal face
    const asset = await MediaAsset.create({ type: 'avatar_video', url: videoUrl, prompt: script, isPublic: false });
    res.json({ message: "Avatar Lip-sync generated", url: videoUrl, assetId: asset._id });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

exports.getLibraryAssets = async (req, res) => {
  try {
    // Fetch all public assets that can be reused by anyone
    const assets = await MediaAsset.find({ isPublic: true }).sort({ createdAt: -1 }).limit(20);
    res.json(assets);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

exports.getVideoStatus = async (req, res) => {
  try {
    const video = await Video.findById(req.params.id);
    res.json(video);
  } catch (error) {
    res.status(404).json({ message: 'Video not found' });
  }
};

exports.createVideoFromImage = async (req, res) => {
  try {
    const { imageUrl, voiceoverText } = req.body;
    
    // Mock Video Generation
    // In real app: Use RunwayML / Stability Video API
    // And ElevenLabs for voiceover
    
    const videoId = "vid_" + Date.now();
    // Start async process...
    
    res.json({ message: "Video creation started", videoId, url: "https://sample-videos.com/video123/mp4/720/big_buck_bunny_720p_1mb.mp4" });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// --- NEW ADVANCED AI VIDEO FEATURES ---

// 1. Face Swap / Trending Video Remix
exports.swapFaceInVideo = async (req, res) => {
  try {
    const { targetVideoUrl, sourceImageUrl } = req.body;
    
    // Call Replicate: FaceSwap (Roop)
    const outputVideoUrl = await runReplicateModel(
      "9a4298548422074c3f57258c5d544497314ae4112df80d116f0d2109e843d20d", // FaceSwap Model ID
      { target: targetVideoUrl, swap_image: sourceImageUrl }
    );
    
    res.json({ message: "Face swap completed successfully", url: outputVideoUrl });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// 2. Real Auto Product Ad / 9:16 Reel Pipeline (Product Photo / Clip -> Voiceover -> FFmpeg Merge)
exports.createProductAdPipeline = async (req, res) => {
  const timestamp = Date.now();
  const tempAudioPath = path.join(UPLOADS_DIR, `tts_${timestamp}.mp3`);
  const tempImagePath = path.join(UPLOADS_DIR, `img_${timestamp}.jpg`);
  const tempVideoPath = path.join(UPLOADS_DIR, `clip_${timestamp}.mp4`);
  const finalOutputPath = path.join(UPLOADS_DIR, `final_ad_${timestamp}.mp4`);
  let uploadedTempFile = req.file?.path || null;

  try {
    const {
      brandName = 'DealClose Partner',
      productName = '',
      price = '',
      productDescription = 'Premium quality products at best discount prices',
      offerDetails = 'Special Limited Time Offer! Comment below or WhatsApp today.',
      phone = '',
      targetLanguage = 'Hinglish',
      sourceVideoUrl,
      sourceImageUrl
    } = req.body;

    console.log(`🎬 [Video Studio Pipeline] Starting Product Reel creation for: ${brandName}`);

    // --- STEP 1: Build Punchy Ad Script & Instagram Reel Caption ---
    const itemLabel = productName ? `${productName}${price ? ` sirf ${price} rupaye me` : ''}` : productDescription;
    const adScript = `${brandName} par shandar offer! ${itemLabel}. ${offerDetails}`;
    const priceTag = price ? `\n💰 Special Offer Price: ₹${String(price).replace(/[^\d.,]/g, '') || price}` : '';
    const phoneTag = phone ? `\n📲 WhatsApp / Call: ${phone}` : '';
    const generatedCaption = `🔥 ${productName || 'Special Offer'} at ${brandName}!${priceTag}\n\n✨ ${productDescription}\n🎁 ${offerDetails}${phoneTag}\n\n💬 Comment "PRICE" below aur turant DM me rate & order link paayein! 👇\n\n#${String(brandName).replace(/[^a-zA-Z0-9]/g, '') || 'Business'} #reels #trending #offer #india`;

    // --- STEP 2: Generate Voiceover via Deepgram TTS (or clean silent fallback) ---
    let hasVoiceover = false;
    const deepgramKey = process.env.DEEPGRAM_API_KEY;
    if (deepgramKey) {
      try {
        console.log(`🔊 [Video Studio] Generating Voiceover via Deepgram (${targetLanguage})...`);
        const ttsRes = await fetch('https://api.deepgram.com/v1/speak?model=aura-asteria-en&encoding=mp3', {
          method: 'POST',
          headers: {
            'Authorization': `Token ${deepgramKey}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ text: adScript })
        });
        if (ttsRes.ok) {
          const ttsBuffer = Buffer.from(await ttsRes.arrayBuffer());
          fs.writeFileSync(tempAudioPath, ttsBuffer);
          hasVoiceover = ttsBuffer.length > 500;
          console.log(`✅ [Video Studio] Voiceover generated (${ttsBuffer.length} bytes)`);
        }
      } catch (ttsErr) {
        console.warn('[Video Studio] Deepgram TTS warning, falling back to silent audio:', ttsErr.message);
      }
    }

    if (!hasVoiceover) {
      // Create a 7-second silent AAC/MP3 track so Reel MP4 always has valid audio stream
      await new Promise((resolve, reject) => {
        execFile(
          ffmpegPath,
          ['-y', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo', '-t', '7', '-q:a', '9', '-acodec', 'libmp3lame', tempAudioPath],
          { timeout: 15000 },
          (err) => (err ? reject(err) : resolve())
        );
      });
    }

    // --- STEP 3: Build 9:16 Vertical Reel (from Product Photo OR Video Clip) ---
    let inputImageFile = null;
    if (uploadedTempFile && fs.existsSync(uploadedTempFile)) {
      inputImageFile = uploadedTempFile;
    } else if (sourceImageUrl && /^https?:\/\//i.test(sourceImageUrl)) {
      const imgRes = await fetch(sourceImageUrl);
      if (imgRes.ok) {
        const imgBuf = Buffer.from(await imgRes.arrayBuffer());
        fs.writeFileSync(tempImagePath, imgBuf);
        inputImageFile = tempImagePath;
      }
    }

    if (inputImageFile) {
      console.log(`🖼️ [Video Studio] Rendering 9:16 Vertical Reel from product photo with FFmpeg...`);
      await new Promise((resolve, reject) => {
        const args = [
          '-y',
          '-loop', '1',
          '-framerate', '25',
          '-i', inputImageFile,
          '-i', tempAudioPath,
          '-filter_complex',
          '[0:v]scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280,boxblur=18:4[bg];[0:v]scale=660:960:force_original_aspect_ratio=decrease[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2,format=yuv420p[v]',
          '-map', '[v]',
          '-map', '1:a',
          '-c:v', 'libx264',
          '-preset', 'ultrafast',
          '-c:a', 'aac',
          '-shortest',
          '-movflags', '+faststart',
          finalOutputPath
        ];
        execFile(ffmpegPath, args, { timeout: 60000 }, (error, stdout, stderr) => {
          if (error) {
            console.error('[FFmpeg Image-to-Reel Error]:', stderr || error.message);
            return reject(new Error(`FFmpeg error: ${error.message}`));
          }
          resolve();
        });
      });
    } else {
      const sampleClipUrl = sourceVideoUrl || 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4';
      console.log(`🎥 [Video Studio] Downloading visual background clip...`);
      const vidRes = await fetch(sampleClipUrl);
      if (!vidRes.ok) throw new Error('Failed to download video clip background.');
      const vidBuffer = Buffer.from(await vidRes.arrayBuffer());
      fs.writeFileSync(tempVideoPath, vidBuffer);

      await new Promise((resolve, reject) => {
        const args = [
          '-y',
          '-stream_loop', '-1',
          '-i', tempVideoPath,
          '-i', tempAudioPath,
          '-c:v', 'libx264',
          '-preset', 'ultrafast',
          '-c:a', 'aac',
          '-shortest',
          '-pix_fmt', 'yuv420p',
          '-movflags', '+faststart',
          finalOutputPath
        ];
        execFile(ffmpegPath, args, { timeout: 60000 }, (error, stdout, stderr) => {
          if (error) {
            console.error('[FFmpeg Clip Merge Error]:', stderr || error.message);
            return reject(new Error(`FFmpeg error: ${error.message}`));
          }
          resolve();
        });
      });
    }

    console.log(`✅ [Video Studio] FFmpeg Reel created at: ${finalOutputPath}`);

    // --- STEP 4: Upload to Cloudinary (if real keys set) or build absolute HTTPS URL ---
    let finalPublicUrl = '';
    const hasRealCloudinary =
      process.env.CLOUDINARY_CLOUD_NAME &&
      !process.env.CLOUDINARY_CLOUD_NAME.includes('your_') &&
      process.env.CLOUDINARY_API_KEY &&
      !process.env.CLOUDINARY_API_KEY.includes('your_');

    if (hasRealCloudinary) {
      try {
        console.log(`☁️ [Video Studio] Uploading final MP4 to Cloudinary...`);
        const cloudUpload = await uploadToCloudinary(finalOutputPath, 'dealclose_videos');
        finalPublicUrl = cloudUpload.secure_url || cloudUpload.url;
      } catch (cErr) {
        console.warn(`[Cloudinary Warning] Upload failed, using public static URL:`, cErr.message);
      }
    }

    if (!finalPublicUrl) {
      const host = req.get('host') || 'dealclose-ai.onrender.com';
      const proto = host.includes('localhost') ? 'http' : 'https';
      finalPublicUrl = `${proto}://${host}/uploads/videos/final_ad_${timestamp}.mp4`;
    }

    await MediaAsset.create({
      type: 'product_ad_video',
      url: finalPublicUrl,
      prompt: adScript,
      isPublic: true
    }).catch(err => console.warn('[MediaAsset save skipped]:', err.message));

    try {
      if (fs.existsSync(tempAudioPath)) fs.unlinkSync(tempAudioPath);
      if (fs.existsSync(tempImagePath)) fs.unlinkSync(tempImagePath);
      if (fs.existsSync(tempVideoPath)) fs.unlinkSync(tempVideoPath);
      if (uploadedTempFile && fs.existsSync(uploadedTempFile)) fs.unlinkSync(uploadedTempFile);
    } catch (cleanErr) {}

    return res.status(200).json({
      success: true,
      message: 'AI Product Reel Video generated successfully!',
      url: finalPublicUrl,
      script: adScript,
      caption: generatedCaption,
      brandName
    });

  } catch (error) {
    console.error('❌ [Video Studio Pipeline Error]:', error);

    try {
      if (fs.existsSync(tempAudioPath)) fs.unlinkSync(tempAudioPath);
      if (fs.existsSync(tempImagePath)) fs.unlinkSync(tempImagePath);
      if (fs.existsSync(tempVideoPath)) fs.unlinkSync(tempVideoPath);
      if (fs.existsSync(finalOutputPath)) fs.unlinkSync(finalOutputPath);
      if (uploadedTempFile && fs.existsSync(uploadedTempFile)) fs.unlinkSync(uploadedTempFile);
    } catch (e) {}

    return res.status(500).json({
      success: false,
      message: error.message || 'Failed to generate product ad video'
    });
  }
};

// 🧩 Split 1 Combined Script / Prompt into Image Prompt, Video Reaction/Motion, Voiceover & Caption
exports.distributeScript = async (req, res) => {
  try {
    const rawText = String(req.body?.rawText || '').trim();
    const businessName = String(req.body?.businessName || 'My Business').trim();
    const userId = req.user?._id || req.user?.id || null;

    if (!rawText) {
      return res.status(400).json({ success: false, message: 'Kripya apna combined script ya prompt text paste karein.' });
    }

    const systemPrompt = `You are a video production prompt splitter for ${businessName}.
The user will paste ONE combined text containing character look, background, reaction/expressions, camera motion, voiceover dialogue, or caption ideas.
Split it cleanly into 4 separate production-ready fields. Return ONLY valid JSON (no markdown code fences) with these exact keys:
{
  "imagePrompt": "Visual English prompt describing the character, outfit, product, setting, and lighting for the starting image frame (photorealistic, 8k)",
  "videoMotionPrompt": "Visual English motion & facial reaction prompt describing expressions, hand gestures, product reveal, and camera movement",
  "voiceoverScript": "Only the exact spoken Hindi/Hinglish/English dialogue lines to be spoken aloud (no brackets, no character labels)",
  "captionHashtags": "Ready-to-post engaging social caption in Hinglish/English with emojis and 4-6 relevant hashtags"
}`;

    let parsed = null;
    try {
      const aiReply = await aiService.generateDashboardAssistantResponse(rawText, systemPrompt, userId);
      const replyStr = typeof aiReply === 'string' ? aiReply : (aiReply?.content || '');
      const cleaned = replyStr.replace(/```json\n?/gi, '').replace(/```\n?/g, '').trim();
      const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        parsed = JSON.parse(jsonMatch[0]);
      }
    } catch (aiErr) {
      console.warn('[Video distributeScript AI fallback]:', aiErr.message);
    }

    // Smart deterministic fallback if AI key isn't active or JSON failed
    if (!parsed || !parsed.imagePrompt) {
      const voMatch = rawText.match(/(?:voice\s*over|vo|dialogue|audio|bolna|script)\s*[:\-]\s*([^\n]+)/i);
      const charMatch = rawText.match(/(?:character|look|scene|visual|image|background|model)\s*[:\-]\s*([^\n]+)/i);
      const reactMatch = rawText.match(/(?:reaction|expression|motion|camera|action|video)\s*[:\-]\s*([^\n]+)/i);
      const capMatch = rawText.match(/(?:caption|hashtag|offer|post)\s*[:\-]\s*([^\n]+)/i);

      parsed = {
        imagePrompt: charMatch?.[1]?.trim() || `Photorealistic commercial showcase for ${businessName}, ${rawText.slice(0, 220)}, studio lighting, 8k`,
        videoMotionPrompt: reactMatch?.[1]?.trim() || `Natural confident presenter reaction, subtle camera zoom-in, smooth commercial motion`,
        voiceoverScript: voMatch?.[1]?.trim() || rawText.replace(/\[[^\]]*\]/g, '').trim(),
        captionHashtags: capMatch?.[1]?.trim() || `✨ ${businessName} Special!\n${rawText.slice(0, 140)}\n\n#DealCloseAI #BusinessReels #Trending`
      };
    }

    return res.status(200).json({
      success: true,
      distributed: {
        imagePrompt: String(parsed.imagePrompt || '').trim(),
        videoMotionPrompt: String(parsed.videoMotionPrompt || '').trim(),
        voiceoverScript: String(parsed.voiceoverScript || '').trim(),
        captionHashtags: String(parsed.captionHashtags || '').trim()
      }
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message || 'Failed to split script.' });
  }
};