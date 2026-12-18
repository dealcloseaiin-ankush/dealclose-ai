jest.mock('axios');
jest.mock('../models/leadModel', () => ({ find: jest.fn() }));

const axios = require('axios');
const metaAdsService = require('./metaAdsService');

describe('metaAdsService Hyper-Local Geo Targeting', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('uses Meta custom_locations with exact 5 km radius via geocoded coordinates (never 25km or India fallback)', async () => {
    axios.get.mockResolvedValueOnce({
      data: [{ lat: '21.5897', lon: '83.0736', display_name: 'Sarangarh, Chhattisgarh, India' }]
    });

    const geo = await metaAdsService.searchGeoLocations('meta-tok', ['Sarangarh'], {
      radiusKm: 5,
      localOnly: true
    });

    expect(geo).toEqual({
      custom_locations: [
        {
          latitude: 21.5897,
          longitude: 83.0736,
          radius: 5,
          distance_unit: 'kilometer',
          address_string: 'Sarangarh, Chhattisgarh, India'
        }
      ],
      location_types: ['home', 'recent']
    });
    expect(geo.countries).toBeUndefined();
  });

  it('blocks whole-India fallback when localOnly is true and location cannot be geocoded', async () => {
    axios.post.mockResolvedValue({ data: { places: [] } });
    axios.get.mockResolvedValue({ data: [] });

    await expect(
      metaAdsService.searchGeoLocations('meta-tok', ['UnknownVillageXYZ'], {
        radiusKm: 10,
        localOnly: true
      })
    ).rejects.toThrow(/Hyper-local 10 km targeting/i);
  });
});
