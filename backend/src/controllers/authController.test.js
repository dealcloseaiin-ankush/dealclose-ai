// File: c:\Users\Lenovo1\Desktop\ai-calling-agent\backend\src\controllers\authController.test.js

process.env.JWT_SECRET = 'test_jwt_secret_key_for_jest_12345';

// Sabse pehle, jin cheezon ko mock karna hai, unhe import karein
const User = require('../models/userModel');
const Flow = require('../models/flowModel');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');

// 'jest.mock()' ka istemaal karke hum models ko mock kar rahe hain
// Isse asli database calls nahi honge
jest.mock('../models/userModel');
jest.mock('../models/flowModel');
jest.mock('jsonwebtoken');
jest.mock('bcryptjs');
jest.mock('axios');
const axios = require('axios');
const { register, login, supabaseAuth, googleAuthUrl, googleDirectAuth } = require('./authController');

describe('Auth Controller - Register', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('should register a new user successfully', async () => {
    const mockReq = {
      body: {
        fullName: 'Test User',
        email: 'test@example.com',
        password: 'password123',
        businessName: 'Test Business',
        businessDescription: 'A test business for testing purposes.'
      }
    };

    // Mock response object banayein jismein status aur json functions hon
    const mockRes = {
      status: jest.fn().mockReturnThis(), // .status(201)
      json: jest.fn()                    // .json({ ... })
    };

    // 2. Apne models ke functions ko mock karein
    // Batayein ki jab User.findOne call ho, to null return kare (user exist nahi karta)
    User.findOne.mockResolvedValue(null);

    // Batayein ki jab User.create call ho, to ek naya user object return kare
    const mockUser = { _id: 'mockUserId', ...mockReq.body };
    User.create.mockResolvedValue(mockUser);

    // Batayein ki jab Flow.create call ho, to kuch bhi na kare (void function)
    Flow.create.mockResolvedValue({});

    // Batayein ki jab jwt.sign call ho, to ek nakli token return kare
    jwt.sign.mockReturnValue('mock-jwt-token');

    // 3. Apne controller function ko call karein
    await register(mockReq, mockRes);

    // 4. Check karein ki sab kuch sahi se call hua ya nahi
    expect(User.findOne).toHaveBeenCalledWith({ email: 'test@example.com' });
    expect(User.create).toHaveBeenCalledWith(expect.objectContaining({ email: 'test@example.com' }));
    expect(Flow.create).toHaveBeenCalled(); // Check karein ki Magic Onboarding chala
    expect(mockRes.status).toHaveBeenCalledWith(201);
    expect(mockRes.json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: true,
        token: 'mock-jwt-token',
        user: mockUser
      })
    );
  });

  it('should return an error if the user already exists', async () => {
    const mockReq = {
      body: { email: 'existing@example.com', password: 'password123' }
    };
    const mockRes = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn()
    };

    // Is test mein, batayein ki User.findOne ek user object return karega
    User.findOne.mockResolvedValue({ email: 'existing@example.com' });

    await register(mockReq, mockRes);

    // Check karein ki "user already exists" wala error aaya
    expect(User.create).not.toHaveBeenCalled(); // User.create call nahi hona chahiye
    expect(mockRes.status).toHaveBeenCalledWith(400);
    expect(mockRes.json).toHaveBeenCalledWith({
      success: false,
      message: 'Email is already registered. Please login.'
    });
  });
});

describe('Auth Controller - Login', () => {

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('should login a user successfully with a correct password', async () => {
    // 1. Test Data
    const mockReq = {
      body: { email: 'test@example.com', password: 'password123' }
    };
    const mockRes = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn()
    };
    const mockUser = {
      _id: 'mockUserId',
      email: 'test@example.com',
      password: '$2a$hashedPassword123', // Use a bcrypt-like prefix
      role: 'owner',
      save: jest.fn().mockResolvedValue(this) // Mock the save function
    };

    // 2. Mocking dependencies
    User.findOne.mockResolvedValue(mockUser);
    bcrypt.compare.mockResolvedValue(true); // Password match ho gaya
    jwt.sign.mockReturnValue('mock-jwt-token');
    Flow.findOne.mockResolvedValue(null); // Maan lo ki default flow nahi hai

    // 3. Call the function
    await login(mockReq, mockRes);

    // 4. Assertions
    expect(User.findOne).toHaveBeenCalledWith({ email: 'test@example.com' });
    expect(bcrypt.compare).toHaveBeenCalledWith('password123', '$2a$hashedPassword123');
    expect(mockRes.status).toHaveBeenCalledWith(200);
    expect(mockRes.json).toHaveBeenCalledWith(expect.objectContaining({
      success: true,
      token: 'mock-jwt-token'
    }));
  });

  it('should auto-register a new user via Smart Auth without pre-hashing password', async () => {
    const mockReq = {
      body: { email: 'nouser@example.com', password: 'password123' }
    };
    const mockRes = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn()
    };
    const createdUser = {
      _id: 'newUserId',
      email: 'nouser@example.com',
      fullName: 'nouser',
      role: 'owner'
    };

    User.findOne.mockResolvedValue(null);
    User.create.mockResolvedValue(createdUser);
    Flow.findOne.mockResolvedValue(null);
    Flow.create.mockResolvedValue({});
    jwt.sign.mockReturnValue('new-user-jwt-token');

    await login(mockReq, mockRes);

    expect(User.create).toHaveBeenCalledWith(expect.objectContaining({
      email: 'nouser@example.com',
      password: 'password123',
      role: 'owner'
    }));
    expect(mockRes.status).toHaveBeenCalledWith(200);
    expect(mockRes.json).toHaveBeenCalledWith(expect.objectContaining({
      success: true,
      token: 'new-user-jwt-token'
    }));
  });

  it('should auto-link a password for a Google-origin user whose supabaseId was bcrypt-hashed', async () => {
    const mockReq = {
      body: { email: 'googleuser@example.com', password: 'myNewPassword123' }
    };
    const mockRes = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn()
    };
    const mockUser = {
      _id: 'googleUserId',
      email: 'googleuser@example.com',
      supabaseId: 'supabase-uid-123',
      password: '$2b$10$hashedSupabaseUidDummy',
      role: 'owner'
    };

    User.findOne.mockResolvedValue(mockUser);
    bcrypt.compare
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);
    bcrypt.hash.mockResolvedValue('$2b$10$newlyLinkedPasswordHash');
    User.updateOne.mockResolvedValue({ modifiedCount: 1 });
    Flow.findOne.mockResolvedValue(null);
    jwt.sign.mockReturnValue('linked-jwt-token');

    await login(mockReq, mockRes);

    expect(User.updateOne).toHaveBeenCalledWith(
      { _id: 'googleUserId' },
      { $set: { password: '$2b$10$newlyLinkedPasswordHash' } }
    );
    expect(mockRes.status).toHaveBeenCalledWith(200);
    expect(mockRes.json).toHaveBeenCalledWith(expect.objectContaining({
      success: true,
      token: 'linked-jwt-token'
    }));
  });

  it('should return 401 for an invalid password', async () => {
    const mockReq = {
      body: { email: 'test@example.com', password: 'wrongpassword' }
    };
    const mockRes = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn()
    };
    const mockUser = {
      _id: 'mockUserId',
      email: 'test@example.com',
      password: '$2a$hashedPassword123', // Use a bcrypt-like prefix
      role: 'owner',
      save: jest.fn().mockResolvedValue(this) // Mock the save function
    };

    User.findOne.mockResolvedValue(mockUser);
    bcrypt.compare.mockResolvedValue(false); // Password match nahi hua

    await login(mockReq, mockRes);

    expect(mockRes.status).toHaveBeenCalledWith(401);
    expect(mockRes.json).toHaveBeenCalledWith({
      success: false,
      message: 'Invalid Password. Please check your credentials or click "Forgot / Set Password".'
    });
  });

  it('should login a user with a legacy $2y$ bcrypt hash', async () => {
    const mockReq = {
      body: { email: 'LEGACY@example.com ', password: 'password123' }
    };
    const mockRes = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn()
    };
    const mockUser = {
      _id: 'legacyUserId',
      email: 'legacy@example.com',
      password: '$2y$10$legacyHashedPassword',
      role: 'owner',
      save: jest.fn().mockResolvedValue(this)
    };

    User.findOne.mockResolvedValue(mockUser);
    bcrypt.compare.mockResolvedValue(true);
    jwt.sign.mockReturnValue('legacy-jwt-token');
    Flow.findOne.mockResolvedValue(null);

    await login(mockReq, mockRes);

    expect(User.findOne).toHaveBeenCalledWith({ email: 'legacy@example.com' });
    expect(bcrypt.compare).toHaveBeenCalledWith('password123', '$2b$10$legacyHashedPassword');
    expect(mockRes.status).toHaveBeenCalledWith(200);
    expect(mockRes.json).toHaveBeenCalledWith(expect.objectContaining({
      success: true,
      token: 'legacy-jwt-token'
    }));
  });
});

describe('Auth Controller - Supabase Google Login', () => {

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('should create and sync a new Google user successfully', async () => {
    const mockReq = {
      body: {
        email: 'google@example.com',
        supabaseId: 'supabase-user-id',
        name: 'Google User'
      }
    };
    const mockRes = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn()
    };
    const mockUser = {
      _id: 'mockGoogleUserId',
      email: 'google@example.com',
      fullName: 'Google User',
      role: 'owner'
    };

    User.findOne.mockResolvedValue(null);
    User.create.mockResolvedValue(mockUser);
    Flow.create.mockResolvedValue({});
    jwt.sign.mockReturnValue('mock-google-jwt-token');

    await supabaseAuth(mockReq, mockRes);

    expect(User.create).toHaveBeenCalledWith(expect.objectContaining({
      email: 'google@example.com',
      fullName: 'Google User',
      password: 'supabase-user-id'
    }));
    expect(mockRes.status).toHaveBeenCalledWith(200);
    expect(mockRes.json).toHaveBeenCalledWith(expect.objectContaining({
      success: true,
      token: 'mock-google-jwt-token',
      user: mockUser
    }));
  });

  it('should reject Google sync when required account details are missing', async () => {
    const mockReq = { body: { email: 'google@example.com' } };
    const mockRes = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn()
    };

    await supabaseAuth(mockReq, mockRes);

    expect(User.findOne).not.toHaveBeenCalled();
    expect(mockRes.status).toHaveBeenCalledWith(400);
    expect(mockRes.json).toHaveBeenCalledWith({
      success: false,
      message: 'Missing Google account details. Please try login again.'
    });
  });

  it('should recover if two Google sync requests try to create the same user', async () => {
    const mockReq = {
      body: {
        email: 'race@example.com',
        supabaseId: 'supabase-race-id',
        name: 'Race User'
      }
    };
    const mockRes = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn()
    };
    const mockUser = {
      _id: 'raceUserId',
      email: 'race@example.com',
      fullName: 'Race User',
      role: 'owner'
    };

    User.findOne
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(mockUser);
    User.create.mockRejectedValue({ code: 11000 });
    jwt.sign.mockReturnValue('race-jwt-token');

    await supabaseAuth(mockReq, mockRes);

    expect(User.findOne).toHaveBeenNthCalledWith(1, { email: 'race@example.com' });
    expect(User.findOne).toHaveBeenNthCalledWith(2, { email: 'race@example.com' });
    expect(Flow.create).not.toHaveBeenCalled();
    expect(mockRes.status).toHaveBeenCalledWith(200);
    expect(mockRes.json).toHaveBeenCalledWith(expect.objectContaining({
      success: true,
      token: 'race-jwt-token',
      user: mockUser
    }));
  });
});

describe('Auth Controller - Direct Google OAuth (No Supabase)', () => {
  const prevId = process.env.GOOGLE_CLIENT_ID;
  const prevSecret = process.env.GOOGLE_CLIENT_SECRET;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.GOOGLE_CLIENT_ID = 'test-google-client-id';
    process.env.GOOGLE_CLIENT_SECRET = 'test-google-client-secret';
  });

  afterAll(() => {
    process.env.GOOGLE_CLIENT_ID = prevId;
    process.env.GOOGLE_CLIENT_SECRET = prevSecret;
  });

  it('builds a direct Google OAuth URL targeting /login', async () => {
    const mockReq = {
      query: { redirectUri: 'https://dealcloseai.in/login', redirect: '/mobile' },
      headers: {}
    };
    const mockRes = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn()
    };

    await googleAuthUrl(mockReq, mockRes);

    expect(mockRes.status).toHaveBeenCalledWith(200);
    const payload = mockRes.json.mock.calls[0][0];
    expect(payload.success).toBe(true);
    expect(payload.redirectUri).toBe('https://dealcloseai.in/login');
    expect(payload.url).toContain('https://accounts.google.com/o/oauth2/v2/auth?');
    expect(payload.url).toContain('redirect_uri=https%3A%2F%2Fdealcloseai.in%2Flogin');
  });

  it('exchanges Google code directly, creates/finds MongoDB user, and returns JWT', async () => {
    axios.post.mockResolvedValueOnce({ data: { access_token: 'google-access-tok' } });
    axios.get.mockResolvedValueOnce({
      data: {
        sub: 'google-sub-999',
        email: 'ankush.bani@gmail.com',
        name: 'Ankush Bani',
        picture: 'https://lh3.googleusercontent.com/avatar.jpg'
      }
    });

    const mockUser = {
      _id: 'directGoogleUserId',
      email: 'ankush.bani@gmail.com',
      fullName: 'Ankush Bani',
      role: 'owner',
      supabaseId: 'google-sub-999'
    };
    User.findOne.mockResolvedValue(mockUser);
    jwt.sign.mockReturnValue('direct-jwt-token');

    const mockReq = {
      body: {
        code: '4/0AcvDMr_test_code',
        redirectUri: 'https://dealcloseai.in/login',
        state: Buffer.from(JSON.stringify({ redirect: '/mobile' })).toString('base64url')
      },
      headers: {}
    };
    const mockRes = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn()
    };

    await googleDirectAuth(mockReq, mockRes);

    expect(axios.post).toHaveBeenCalledWith(
      'https://oauth2.googleapis.com/token',
      expect.stringContaining('grant_type=authorization_code'),
      expect.any(Object)
    );
    expect(axios.get).toHaveBeenCalledWith(
      'https://www.googleapis.com/oauth2/v3/userinfo',
      expect.objectContaining({ headers: { Authorization: 'Bearer google-access-tok' } })
    );
    expect(User.findOne).toHaveBeenCalledWith({ email: 'ankush.bani@gmail.com' });
    expect(mockRes.status).toHaveBeenCalledWith(200);
    expect(mockRes.json).toHaveBeenCalledWith(expect.objectContaining({
      success: true,
      token: 'direct-jwt-token',
      user: mockUser,
      isNewUser: false,
      redirect: '/mobile'
    }));
  });
});
