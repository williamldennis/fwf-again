import { renderHook, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useWeatherData } from '../../hooks/useWeatherData';
import { fwfApi } from '../../utils/pocketbase';

jest.mock('@react-native-async-storage/async-storage', () => {
  const mockStore: Record<string, string> = {};
  return {
    __store: mockStore,
    getItem: jest.fn(async (k: string) => mockStore[k] ?? null),
    setItem: jest.fn(async (k: string, v: string) => {
      mockStore[k] = v;
    }),
  };
});

const weather = (city: string, main: string) => ({
  current: { name: city, main: { temp: 60 }, weather: [{ main, icon: '01d' }] },
  forecast: [],
  hourly: [],
  daily: [],
  cityName: city,
  timezone: 'America/New_York',
  fetchedAt: '2026-12-03 12:00:00.000Z',
});

describe('useWeatherData', () => {
  beforeEach(() => {
    const store = (AsyncStorage as any).__store;
    for (const k of Object.keys(store)) delete store[k];
  });

  it('gets weather with one server request (no OpenWeather from the phone)', async () => {
    (fwfApi as jest.Mock).mockResolvedValue({ weather: weather('Brooklyn', 'Rain') });

    const { result } = renderHook(() => useWeatherData(40.71, -73.95, 'me'));

    await waitFor(() => expect(result.current.cityName).toBe('Brooklyn'));
    expect(fwfApi).toHaveBeenCalledTimes(1);
    expect(fwfApi).toHaveBeenCalledWith('location', { latitude: 40.71, longitude: -73.95 });
    expect(result.current.weather.weather[0].main).toBe('Rain');
    expect(result.current.timezone).toBe('America/New_York');
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('shows the weather saved on the device first, then the fresh copy', async () => {
    (AsyncStorage as any).__store.weather_last_v2 = JSON.stringify({
      userId: 'me',
      key: '40.71,-73.95',
      weather: weather('Saved City', 'Clouds'),
    });
    let resolveServer: (v: any) => void = () => {};
    (fwfApi as jest.Mock).mockReturnValue(new Promise((r) => (resolveServer = r)));

    const { result } = renderHook(() => useWeatherData(40.71, -73.95, 'me'));

    await waitFor(() => expect(result.current.cityName).toBe('Saved City'));
    expect(result.current.loading).toBe(false);

    resolveServer({ weather: weather('Fresh City', 'Clear') });
    await waitFor(() => expect(result.current.cityName).toBe('Fresh City'));
  });

  it("ignores another user's saved weather", async () => {
    (AsyncStorage as any).__store.weather_last_v2 = JSON.stringify({
      userId: 'someone-else',
      key: '40.71,-73.95',
      weather: weather('Not Mine', 'Clouds'),
    });
    (fwfApi as jest.Mock).mockResolvedValue({ weather: weather('Mine', 'Clear') });

    const { result } = renderHook(() => useWeatherData(40.71, -73.95, 'me'));

    await waitFor(() => expect(result.current.cityName).toBe('Mine'));
  });

  it('shows an error only when there is nothing to show', async () => {
    (fwfApi as jest.Mock).mockRejectedValue(new Error('offline'));
    const { result } = renderHook(() => useWeatherData(40.71, -73.95, 'me'));
    await waitFor(() => expect(result.current.error).toMatch(/offline/));
    expect(result.current.loading).toBe(false);
  });
});
