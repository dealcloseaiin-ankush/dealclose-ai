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
