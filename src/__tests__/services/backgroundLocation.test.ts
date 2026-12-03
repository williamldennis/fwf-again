import * as Location from 'expo-location';
import { pb } from '../../utils/pocketbase';
import { WeatherService } from '../../services/weatherService';

jest.mock('expo-task-manager', () => ({
  isTaskDefined: jest.fn(() => false),
  defineTask: jest.fn(),
}));

const loc = Location as any;
// eslint-disable-next-line @typescript-eslint/no-require-imports
const bg = require('../../services/backgroundLocation');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const definedAtLoad = [...require('expo-task-manager').defineTask.mock.calls];

const at = (latitude: number, longitude: number) => ({ coords: { latitude, longitude }, timestamp: 0 });

describe('background location', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    bg.resetBackgroundLocationState();
    (pb.authStore as any).model = { id: 'u1' };
    (pb.authStore as any).isValid = true;
    loc.Accuracy = { Low: 2 };
    loc.ActivityType = { Other: 1 };
    loc.hasStartedLocationUpdatesAsync = jest.fn().mockResolvedValue(false);
    loc.startLocationUpdatesAsync = jest.fn().mockResolvedValue(undefined);
    loc.stopLocationUpdatesAsync = jest.fn().mockResolvedValue(undefined);
    loc.requestBackgroundPermissionsAsync = jest.fn().mockResolvedValue({ status: 'granted' });
    loc.getBackgroundPermissionsAsync = jest.fn().mockResolvedValue({ status: 'granted' });
    jest.spyOn(WeatherService, 'updateLocation').mockResolvedValue(null);
  });

  it('defines the task at startup', () => {
    expect(definedAtLoad).toEqual([[bg.BACKGROUND_LOCATION_TASK, expect.any(Function)]]);
  });

  it('reports the latest location, then skips moves under 1 km', async () => {
    await bg.handleBackgroundLocations([at(40.0, -74.0), at(40.7, -74.0)]);
    expect(WeatherService.updateLocation).toHaveBeenCalledWith(40.7, -74.0);

    await bg.handleBackgroundLocations([at(40.703, -74.0)]); // ~330 m
    expect(WeatherService.updateLocation).toHaveBeenCalledTimes(1);

    await bg.handleBackgroundLocations([at(40.72, -74.0)]); // ~2.2 km
    expect(WeatherService.updateLocation).toHaveBeenCalledTimes(2);
  });

  it('does nothing when signed out', async () => {
    (pb.authStore as any).isValid = false;
    await bg.handleBackgroundLocations([at(40.7, -74.0)]);
    expect(WeatherService.updateLocation).not.toHaveBeenCalled();
  });

  it('starts updates when "Always" is allowed', async () => {
    await expect(bg.requestBackgroundLocation()).resolves.toBe(true);
    expect(loc.startLocationUpdatesAsync).toHaveBeenCalledWith(
      bg.BACKGROUND_LOCATION_TASK,
      expect.objectContaining({ distanceInterval: 1000, accuracy: 2 })
    );
  });

  it('carries on quietly when "Always" is declined', async () => {
    loc.requestBackgroundPermissionsAsync.mockResolvedValue({ status: 'denied' });
    await expect(bg.requestBackgroundLocation()).resolves.toBe(false);
    expect(loc.startLocationUpdatesAsync).not.toHaveBeenCalled();
  });

  it('stops updates on sync when "Always" was turned off in Settings', async () => {
    loc.getBackgroundPermissionsAsync.mockResolvedValue({ status: 'denied' });
    loc.hasStartedLocationUpdatesAsync.mockResolvedValue(true);
    await bg.syncBackgroundLocation();
    expect(loc.stopLocationUpdatesAsync).toHaveBeenCalledWith(bg.BACKGROUND_LOCATION_TASK);
  });

  it('does not start twice', async () => {
    loc.hasStartedLocationUpdatesAsync.mockResolvedValue(true);
    await bg.syncBackgroundLocation();
    expect(loc.startLocationUpdatesAsync).not.toHaveBeenCalled();
  });
});
