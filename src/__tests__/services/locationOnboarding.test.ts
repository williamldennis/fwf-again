import * as Location from 'expo-location';
import { pb } from '../../utils/pocketbase';
import { WeatherService } from '../../services/weatherService';
import { approveLocation } from '../../services/locationOnboarding';
import * as bg from '../../services/backgroundLocation';

const loc = Location as any;

describe('approveLocation', () => {
  let update: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    (pb.authStore as any).model = { id: 'u1' };
    loc.Accuracy = { Balanced: 3 };
    loc.requestForegroundPermissionsAsync = jest.fn().mockResolvedValue({ status: 'granted' });
    loc.requestBackgroundPermissionsAsync = jest.fn();
    loc.getCurrentPositionAsync = jest.fn().mockResolvedValue({ coords: { latitude: 40.7, longitude: -74 } });
    jest.spyOn(WeatherService, 'updateLocation').mockResolvedValue(null);
    update = jest.spyOn(pb.collection('users'), 'update').mockResolvedValue({} as any);
  });

  it('seeds weather, then offers "Always" without requiring it', async () => {
    const offer = jest.spyOn(bg, 'requestBackgroundLocation').mockResolvedValue(false);
    await expect(approveLocation()).resolves.toEqual({ ok: true });
    expect(offer).toHaveBeenCalled();
    expect(WeatherService.updateLocation).toHaveBeenCalledWith(40.7, -74);
    expect(update).toHaveBeenCalledWith('u1', { location_approved: true });
  });

  it('still saves the location when the weather call fails', async () => {
    (WeatherService.updateLocation as jest.Mock).mockRejectedValue(new Error('offline'));
    await expect(approveLocation()).resolves.toEqual({ ok: true });
    expect(update).toHaveBeenCalledWith('u1', { latitude: 40.7, longitude: -74 });
  });

  it('returns an error instead of throwing when the position fails', async () => {
    loc.getCurrentPositionAsync.mockRejectedValue(new Error('Location unavailable'));
    await expect(approveLocation()).resolves.toEqual({
      ok: false,
      title: "Couldn't get your location",
      message: 'Location unavailable',
    });
  });

  it('stops when permission is denied', async () => {
    loc.requestForegroundPermissionsAsync.mockResolvedValue({ status: 'denied' });
    const result = await approveLocation();
    expect(result.ok).toBe(false);
    expect(loc.getCurrentPositionAsync).not.toHaveBeenCalled();
  });
});
