import { WeatherService } from '../../services/weatherService';
import { pb, fwfApi } from '../../utils/pocketbase';

describe('WeatherService', () => {
  it('reports location through the server (the app never calls OpenWeather)', async () => {
    const weather = { current: { name: 'Brooklyn' }, forecast: [], cityName: 'Brooklyn' };
    (fwfApi as jest.Mock).mockResolvedValue({ weather });

    const result = await WeatherService.updateLocation(40.7, -73.9);

    expect(fwfApi).toHaveBeenCalledWith('location', { latitude: 40.7, longitude: -73.9 });
    expect(result).toBe(weather);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('reads stored forecasts for several people in one request', async () => {
    (pb.send as jest.Mock).mockResolvedValue({ weather: { a: { cityName: 'A' } } });

    const result = await WeatherService.getWeatherForUsers(['a', 'b', 'a', '']);

    expect(pb.send).toHaveBeenCalledTimes(1);
    expect(pb.send).toHaveBeenCalledWith('/api/fwf/weather', { method: 'GET', query: { users: 'a,b' } });
    expect(result).toEqual({ a: { cityName: 'A' } });
  });

  it('caps a batch at 50 people and skips the request for none', async () => {
    (pb.send as jest.Mock).mockResolvedValue({ weather: {} });
    await WeatherService.getWeatherForUsers(Array.from({ length: 80 }, (_, i) => `u${i}`));
    const ids = (pb.send as jest.Mock).mock.calls[0][1].query.users.split(',');
    expect(ids).toHaveLength(50);

    (pb.send as jest.Mock).mockClear();
    expect(await WeatherService.getWeatherForUsers([])).toEqual({});
    expect(pb.send).not.toHaveBeenCalled();
  });

  it('uses a ~1km location key', () => {
    expect(WeatherService.getCacheKey(40.71234, -73.95678)).toBe('40.71,-73.96');
    expect(WeatherService.getCacheKey(40.7131, -73.9579)).toBe(WeatherService.getCacheKey(40.7149, -73.9561));
  });

  it('aggregates hourly entries into daily highs and lows', () => {
    const days = WeatherService.aggregateToFiveDay([
      { dt_txt: '2026-12-03 09:00:00', main: { temp_min: 40, temp_max: 45 }, weather: [{ icon: '02d' }] },
      { dt_txt: '2026-12-03 12:00:00', main: { temp_min: 44, temp_max: 52 }, weather: [{ icon: '01d' }] },
      { dt_txt: '2026-12-04 12:00:00', main: { temp_min: 30, temp_max: 38 }, weather: [{ icon: '13d' }] },
    ]);
    expect(days[0]).toEqual({ date: '2026-12-03', high: 52, low: 40, icon: '01d' });
    expect(days[1]).toMatchObject({ date: '2026-12-04', high: 38, low: 30 });
  });
});
