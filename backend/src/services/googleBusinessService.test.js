jest.mock('googleapis', () => ({
  google: {
    auth: { OAuth2: jest.fn() },
    oauth2: jest.fn()
  }
}));
jest.mock('../models/userModel', () => ({
  findById: jest.fn(),
  updateOne: jest.fn()
}));

jest.mock('./aiService', () => ({
  generateAIResponse: jest.fn()
}));

const aiService = require('./aiService');
const googleBusinessService = require('./googleBusinessService');

describe('googleBusinessService 22-point Grexa-style audit', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('audits Ganesh Traders Sarangarh across 22 points and flags AI-autofillable vs manual gaps', async () => {
    aiService.generateAIResponse.mockRejectedValue(new Error('offline deterministic fallback'));

    const user = {
      _id: '507f1f77bcf86cd799439011',
      businessName: 'Ganesh Traders',
      category: 'Building Materials & Hardware',
      area: 'Main Road',
      city: 'Sarangarh',
      ownerPhone: '917828289433',
      digitalCardConfig: {
        products: [
          { name: 'UltraTech Cement', price: '380' },
          { name: 'Plasto UPVC Pipe', price: '240' }
        ]
      }
    };

    const ctx = googleBusinessService.buildBusinessContext(user, 'main');
    const report = await googleBusinessService.auditProfileAndGenerateFill({
      userId: user._id,
      ctx,
      placesMatch: {
        placeId: 'ChIJ_ganesh_sarangarh',
        name: 'Ganesh Traders',
        address: 'Main Road, Sarangarh, Chhattisgarh',
        rating: 4.5,
        userRatingCount: 18
      },
      localPostsCount: 0,
      socialPostsCount: 2,
      keywordInsights: {
        realGbpSearchKeywords: [{ keyword: 'cement shop sarangarh', impressions: 42 }],
        googleTrendingKeywords: ['asian paints dealer sarangarh']
      }
    });

    expect(report.total).toBe(22);
    expect(report.checks).toHaveLength(22);
    expect(report.aiSuggestions.aiDescription).toContain('Ganesh Traders');
    expect(report.aiSuggestions.seoKeywords).toEqual(
      expect.arrayContaining(['cement shop sarangarh', 'asian paints dealer sarangarh'])
    );
    expect(report.aiSuggestions.realGbpSearchKeywords).toHaveLength(1);
    expect(report.aiSuggestions.googleTrendingKeywords).toEqual(['asian paints dealer sarangarh']);
    expect(report.aiSuggestions.weeklyPostDrafts).toHaveLength(3);
    expect(report.aiSuggestions.suggestedQaPairs.length).toBeGreaterThanOrEqual(3);
    expect(report.aiAutoCompletableMissing.length).toBeGreaterThan(0);
    expect(report.manualOnlyMissing).toEqual(
      expect.arrayContaining([
        '14. Business Logo Uploaded',
        '15. Shop Front / Cover Photo'
      ])
    );

    // Local DealClose logo/cover/queued posts should NOT falsely mark live Google checks as ok
    const savedLogoUser = {
      ...user,
      brandKit: { logoUrl: 'https://cdn.example.com/logo.png' },
      digitalCardConfig: {
        ...user.digitalCardConfig,
        coverPhoto: 'https://cdn.example.com/cover.png',
        savedGbpPosts: [{ id: 'p1', summary: 'Queued post' }]
      }
    };
    const savedLogoCtx = googleBusinessService.buildBusinessContext(savedLogoUser, 'main');
    const honestReport = await googleBusinessService.auditProfileAndGenerateFill({
      userId: user._id,
      ctx: savedLogoCtx,
      localPostsCount: 0,
      socialPostsCount: 5,
      skipAiRewrite: true
    });
    const logoCheck = honestReport.checks.find((c) => c.key === 'logo_photo');
    const coverCheck = honestReport.checks.find((c) => c.key === 'cover_photo');
    const postCheck = honestReport.checks.find((c) => c.key === 'weekly_posts');
    expect(logoCheck.ok).toBe(false);
    expect(logoCheck.savedInDealClose).toBe(true);
    expect(coverCheck.ok).toBe(false);
    expect(coverCheck.savedInDealClose).toBe(true);
    expect(postCheck.ok).toBe(false);
    expect(postCheck.savedInDealClose).toBe(true);
    expect(honestReport.dealCloseReadyCompleted).toBeGreaterThan(honestReport.completed);

    // Simulate post-apply state (what applyGbpProfileFix saves to digitalCardConfig)
    const savedUser = {
      ...user,
      openingHours: report.aiSuggestions.suggestedHours,
      businessDescription: report.aiSuggestions.aiDescription,
      digitalCardConfig: {
        ...user.digitalCardConfig,
        openingHours: report.aiSuggestions.suggestedHours,
        secondaryCategories: report.aiSuggestions.secondaryCategories,
        seoKeywords: report.aiSuggestions.seoKeywords,
        suggestedServices: report.aiSuggestions.suggestedServices,
        gbpFaqs: report.aiSuggestions.suggestedQaPairs
      }
    };
    const updatedCtx = googleBusinessService.buildBusinessContext(savedUser, 'main');
    expect(updatedCtx.secondaryCategories).toEqual(report.aiSuggestions.secondaryCategories);
    expect(updatedCtx.seoKeywords).toEqual(report.aiSuggestions.seoKeywords);
    expect(updatedCtx.gbpFaqs.length).toBeGreaterThanOrEqual(3);
  });
});

describe('googleBusinessService Anti-Ban Post Guard', () => {
  it('sanitizes Instagram hashtags, @mentions, links, and phone numbers from GBP posts', () => {
    const rawIgCaption = 'Mega Paint & Cement Offer at Ganesh Traders! Visit us at https://dealcloseai.in or call +91 94255-74230. Link in bio! #AsianPaints #Sarangarh #Hardware @dealcloseai';
    const result = googleBusinessService.sanitizeAndValidateGbpPost(rawIgCaption);

    expect(result.allowed).toBe(true);
    expect(result.cleanedSummary).not.toContain('#AsianPaints');
    expect(result.cleanedSummary).not.toContain('@dealcloseai');
    expect(result.cleanedSummary).not.toContain('https://');
    expect(result.cleanedSummary).not.toContain('94255');
    expect(result.warnings.length).toBeGreaterThanOrEqual(3);
  });

  it('blocks bannable gambling, counterfeit, or keyword-stuffed GBP posts before hitting Google API', () => {
    const risky = googleBusinessService.sanitizeAndValidateGbpPost(
      'Best shop near me best hardware near me! First copy brands & free cash lottery offer!'
    );

    expect(risky.allowed).toBe(false);
    expect(risky.reasons.length).toBeGreaterThanOrEqual(2);
  });
});

describe('googleBusinessService Phase 1 Rank Command HUD', () => {
  it('computes photo/post recency, unreplied reviews, rank signals, and AI vs Owner smart tasks', () => {
    const oldPhotoDate = new Date(Date.now() - 45 * 24 * 60 * 60 * 1000).toISOString();
    const oldPostDate = new Date(Date.now() - 12 * 24 * 60 * 60 * 1000).toISOString();

    const hud = googleBusinessService.buildRankCommandSummary({
      ctx: {
        businessName: 'Ganesh Traders',
        category: 'Paint & Hardware Store',
        address: 'Main Road, Sarangarh',
        phone: '9425574230',
        website: 'https://dealcloseai.in/card/1',
        googlePlaceId: 'ChIJ_ganesh',
        googleRating: 4.4,
        googleReviewCount: 7
      },
      mediaSummary: {
        totalPhotos: 3,
        lastPhotoUploadedAt: oldPhotoDate,
        daysSinceLastPhoto: 45,
        samplePhotos: []
      },
      localPosts: [{ createTime: oldPostDate, summary: 'Old post' }],
      reviewsSummary: {
        averageRating: 4.5,
        totalReviewCount: 7,
        reviews: [
          { reviewId: 'r1', starRating: 'FIVE', comment: 'Good shop' },
          { reviewId: 'r2', starRating: 'FIVE', comment: 'Nice', reviewReply: { comment: 'Thanks' } }
        ]
      },
      perfMetrics: {
        metricsAvailable: true,
        periodDays: 30,
        views30d: 1240,
        mapsViews30d: 840,
        searchViews30d: 400,
        calls30d: 32,
        websiteClicks30d: 18,
        directions30d: 45
      },
      audit: {
        score: 68,
        checks: [
          { key: 'description', aiAutoFill: true, ok: false, label: '4. SEO Business Description', value: 'Short' },
          { key: 'logo_photo', aiAutoFill: false, ok: false, label: '14. Business Logo Uploaded', value: 'Missing' }
        ]
      },
      apiStatus: {
        placesApiActive: true,
        gbpInfoApiActive: true,
        gbpPerformanceApiActive: true,
        gbpReviewsPostsActive: true,
        warnings: []
      }
    });

    expect(hud.profileMirror.daysSinceLastPhoto).toBeGreaterThanOrEqual(44);
    expect(hud.profileMirror.daysSinceLastPost).toBeGreaterThanOrEqual(11);
    expect(hud.profileMirror.unrepliedReviewsCount).toBe(1);
    expect(hud.rankSignals.views30d).toBe(1240);
    expect(hud.rankSignals.calls30d).toBe(32);
    expect(hud.rankSignals.directions30d).toBe(45);
    expect(hud.liveApiStatus.gbpPerformanceApiActive).toBe(true);
    expect(hud.smartTasks.ownerActionTasks.some((t) => t.key === 'photo_freshness')).toBe(true);
    expect(hud.smartTasks.aiAutoTasks.some((t) => t.key === 'pending_review_replies')).toBe(true);
    expect(hud.smartTasks.aiAutoTasks.some((t) => t.key === 'post_recency')).toBe(true);
  });
});

describe('googleBusinessService Phase 2 Competitors, Map Rank & Citations', () => {
  it('benchmarks local competitors, computes Top-3 rank likelihood, and builds directory citations tracker', () => {
    const res = googleBusinessService.buildPhase2CompetitorsAndRank({
      ctx: {
        businessName: 'Ganesh Traders',
        category: 'Hardware Store',
        address: 'Sarangarh, Chhattisgarh',
        description: 'Hardware store and Asian Paints dealer in Sarangarh',
        googlePlaceId: 'ChIJ_self',
        googleRating: 2.3,
        googleReviewCount: 3,
        seoKeywords: ['hardware near me', 'Asian Paints dealer sarangarh']
      },
      competitorPlaces: [
        { placeId: 'ChIJ_self', name: 'Ganesh Traders', rating: 2.3, userRatingCount: 3 },
        { placeId: 'ChIJ_c1', name: 'Mittal Hardware Sarangarh', rating: 4.4, userRatingCount: 28, address: 'Sarangarh' },
        { placeId: 'ChIJ_c2', name: 'Mahesh Hardware', rating: 4.1, userRatingCount: 15, address: 'Sarangarh' }
      ]
    });

    expect(res.competitors).toHaveLength(2);
    expect(res.competitors[0].name).toBe('Mittal Hardware Sarangarh');
    expect(res.competitors[0].reviewsDiff).toBe(25);
    expect(res.selfBenchmark.reviewsNeededForTopSpot).toBe(27);
    expect(res.keywordRankEstimates).toHaveLength(2);
    expect(res.keywordRankEstimates[1].relevancePct).toBeGreaterThanOrEqual(50);
    expect(res.citations.length).toBeGreaterThanOrEqual(6);
    expect(res.citations.find((c) => c.key === 'google_maps').listed).toBe(true);
  });
});
