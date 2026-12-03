import { hasAnySelfie, pickSelfieUrl, missingSelfieForWeather, selfieKeyForWeather } from '../../utils/selfies';
import { toDisplayWeather, resolveTimezone, getBackgroundColor } from '../../utils/weatherDisplay';

describe('selfies', () => {
  it('maps weather to selfie slots', () => {
    expect(selfieKeyForWeather('Clear')).toBe('sunny');
    expect(selfieKeyForWeather('Clouds')).toBe('cloudy');
    expect(selfieKeyForWeather('Drizzle')).toBe('rainy');
    expect(selfieKeyForWeather('Snow')).toBe('snowy');
    expect(selfieKeyForWeather('Thunderstorm')).toBe('thunderstorm');
    expect(selfieKeyForWeather(undefined)).toBe('sunny');
  });

  it('one selfie is enough to finish signup', () => {
    expect(hasAnySelfie({ selfie_rainy: 'r.jpg' })).toBe(true);
    expect(hasAnySelfie({ selfie_rainy: '' })).toBe(false);
    expect(hasAnySelfie(null)).toBe(false);
  });

  it("shows today's selfie, else any selfie", () => {
    const urls = { cloudy: 'c', rainy: 'r' };
    expect(pickSelfieUrl(urls, 'Rain')).toBe('r');
    expect(pickSelfieUrl(urls, 'Clear')).toBe('c');
    expect(pickSelfieUrl({}, 'Clear')).toBeUndefined();
  });

  it("knows when today's selfie is missing", () => {
    expect(missingSelfieForWeather({ sunny: 's' }, 'Rain')).toBe('rainy');
    expect(missingSelfieForWeather({ rainy: 'r' }, 'Rain')).toBeNull();
    expect(missingSelfieForWeather({}, undefined)).toBeNull();
  });
});

describe('weather display', () => {
  it("prefers the server's timezone", () => {
    expect(resolveTimezone({ timezone: 'Europe/London' }, 40, -74)).toBe('Europe/London');
    expect(resolveTimezone(null, 40, -74)).toBe('America/New_York'); // tz-lookup (mocked)
  });

  it('builds what the cards render', () => {
    const hourly = Array.from({ length: 30 }, (_, i) => ({ dt: i, temp: i } as any));
    const display = toDisplayWeather(
      { current: { name: 'Brooklyn' }, forecast: [], hourly, daily: [], cityName: 'Williamsburg', timezone: 'America/New_York' } as any,
      40.7,
      -73.9
    );
    expect(display.cityName).toBe('Williamsburg');
    expect(display.hourlyForGraph).toHaveLength(25);
    expect(display.backgroundColor).toBe(getBackgroundColor(12)); // luxon mocked to noon
  });
});
