import { GrowthService } from '../../services/growthService';
import { TimeCalculationService } from '../../services/timeCalculationService';
import { Plant } from '../../types/garden';

// Weather-driven growth: the server banks growth_hours (as of growth_updated_at)
// at the garden owner's weather; the phone adds time since then at the owner's
// current weather.
describe('weather-driven growth', () => {
  const sunflower: Plant = {
    id: 'p1',
    name: 'Sunflower',
    growth_time_hours: 10,
    weather_bonus: { sunny: 2, cloudy: 1, rainy: 0.5 },
    image_path: 'sunflower',
    harvest_points: 10,
    planting_cost: 0,
    created_at: '2026-01-01T00:00:00Z',
  };

  const now = new Date('2026-12-03T12:00:00Z');
  const hoursAgo = (h: number) => new Date(now.getTime() - h * 3600000).toISOString().replace('T', ' ');

  it('adds time since the last sync at the current weather bonus', () => {
    const planted = { planted_at: hoursAgo(10), growth_hours: 4, growth_updated_at: hoursAgo(1) } as any;
    expect(GrowthService.getGrowthHours(planted, sunflower, 'Clear', now)).toBeCloseTo(6); // 4 + 1h * 2
    expect(GrowthService.getGrowthHours(planted, sunflower, 'Rain', now)).toBeCloseTo(4.5); // 4 + 1h * 0.5
  });

  it('does not re-apply today\'s weather to time already banked', () => {
    // Grew 3h in the rain (banked 1.5), sun just came out.
    const planted = { planted_at: hoursAgo(3), growth_hours: 1.5, growth_updated_at: hoursAgo(0) } as any;
    const calc = GrowthService.calculateGrowthStage(planted, sunflower, 'Clear', now);
    expect(calc.progress).toBe(15); // not 3h * 2 = 60%
  });

  it('falls back to elapsed time at current weather for plants without banked growth', () => {
    const planted = { planted_at: hoursAgo(3) } as any;
    expect(GrowthService.getGrowthHours(planted, sunflower, 'Clear', now)).toBeCloseTo(6);
  });

  it('keeps a server-mature plant ready even if the weather turns', () => {
    const planted = { planted_at: hoursAgo(5), growth_hours: 10, growth_updated_at: hoursAgo(0), is_mature: true } as any;
    const calc = GrowthService.calculateGrowthStage(planted, sunflower, 'Rain', now);
    expect(calc.stage).toBe(5);
    expect(calc.progress).toBe(100);
  });

  it('estimates time left from banked growth at the current weather', () => {
    const planted = { planted_at: hoursAgo(4), growth_hours: 6, growth_updated_at: new Date().toISOString() } as any;
    // 4 growth-hours left; sunny doubles speed -> ~2 real hours
    expect(TimeCalculationService.getTimeToMaturity(planted, sunflower, 'Clear')).toBeCloseTo(2, 1);
    expect(TimeCalculationService.getTimeToMaturity(planted, sunflower, 'Rain')).toBeCloseTo(8, 1);
  });

  it('projects future growth for the widget timeline', () => {
    const planted = { planted_at: hoursAgo(1), growth_hours: 2, growth_updated_at: hoursAgo(0) } as any;
    const inFourHours = new Date(now.getTime() + 4 * 3600000);
    const calc = GrowthService.calculateGrowthStage(planted, sunflower, 'Clear', inFourHours);
    expect(calc.stage).toBe(5); // 2 + 4h * 2 = 10
  });
});
