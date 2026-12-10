jest.mock('../models/userModel', () => ({
  findById: jest.fn(),
}));
jest.mock('../models/postModel', () => ({
  create: jest.fn(),
}));
jest.mock('./aiService', () => ({
  generateAIResponse: jest.fn(),
}));
jest.mock('../workers/automationWorker', () => ({
  automationQueue: { add: jest.fn() },
}));
jest.mock('../utils/replicateHelper', () => ({
  getReplicateClient: jest.fn(),
  extractReplicateUrl: jest.fn((out) => (Array.isArray(out) ? out[0] : out)),
}));

const User = require('../models/userModel');
const Post = require('../models/postModel');
const aiService = require('./aiService');
const { automationQueue } = require('../workers/automationWorker');
const { getReplicateClient } = require('../utils/replicateHelper');
const { generateBusinessAiPost } = require('./aiPostGeneratorService');

describe('aiPostGeneratorService (2-Mode AI Content & Auto-Posting)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    User.findById.mockReturnValue({
      lean: jest.fn().mockResolvedValue({
        _id: '507f1f77bcf86cd799439011',
        businessName: 'Ganesh Traders',
        category: 'Building Materials & Hardware',
        city: 'Sarangarh',
        area: 'Main Road',
        ownerPhone: '+917828289433',
        digitalCardConfig: {
          products: [
            { name: 'UltraTech Cement', price: '₹380', image: 'https://cdn.example.com/cement.jpg' }
          ]
        }
      })
    });
    aiService.generateAIResponse.mockResolvedValue('🔥 UltraTech Cement at Ganesh Traders Sarangarh! #GaneshTraders #Sarangarh');
    Post.create.mockResolvedValue({
      _id: 'post_123',
      userId: '507f1f77bcf86cd799439011',
      scheduledAt: new Date('2026-12-11T10:00:00Z')
    });
    automationQueue.add.mockResolvedValue(true);
  });

  it('mode=shop generates Replicate AI image, local hashtags & schedules Post', async () => {
    const mockRun = jest.fn().mockResolvedValue(['https://replicate.delivery/shop-poster.png']);
    getReplicateClient.mockReturnValue({ run: mockRun });

    const res = await generateBusinessAiPost({
      userId: '507f1f77bcf86cd799439011',
      mode: 'shop',
      autoSchedule: true,
      scheduledAt: '2026-12-11T10:00:00Z'
    });

    expect(mockRun).toHaveBeenCalledTimes(1);
    expect(res.imageUrl).toBe('https://replicate.delivery/shop-poster.png');
    expect(res.imageSource).toBe('replicate_ai');
    expect(res.hashtags).toContain('#Sarangarh');
    expect(res.hashtags).toContain('#MainRoad');
    expect(Post.create).toHaveBeenCalledTimes(1);
    expect(automationQueue.add).toHaveBeenCalledWith(
      'publish_scheduled_post',
      expect.objectContaining({ postId: 'post_123' }),
      expect.any(Object)
    );
  });

  it('mode=product reuses real uploaded product photo when present without extra Replicate charge', async () => {
    const mockRun = jest.fn();
    getReplicateClient.mockReturnValue({ run: mockRun });

    const res = await generateBusinessAiPost({
      userId: '507f1f77bcf86cd799439011',
      mode: 'product',
      productName: 'UltraTech Cement',
      useUploadedImage: true
    });

    expect(mockRun).not.toHaveBeenCalled();
    expect(res.imageUrl).toBe('https://cdn.example.com/cement.jpg');
    expect(res.imageSource).toBe('product_photo');
    expect(res.productName).toBe('UltraTech Cement');
  });
});
