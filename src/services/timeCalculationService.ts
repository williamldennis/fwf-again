import { Plant, PlantedPlant } from '../types/garden';
import { GrowthService } from './growthService';

export class TimeCalculationService {
  /**
   * Hours between a PocketBase timestamp and `to` (default now), never negative.
   */
  static getHoursBetween(from: string, to: Date = new Date()): number {
    if (!from) {
      return 0;
    }

    // PocketBase timestamps look like "2026-07-03 19:33:20.123Z"
    const fromDate = new Date(String(from).replace(' ', 'T'));
    if (isNaN(fromDate.getTime())) {
      return 0;
    }

    return Math.max(0, (to.getTime() - fromDate.getTime()) / (1000 * 60 * 60));
  }

  /**
   * Calculate time elapsed since planting in hours
   */
  static getTimeElapsedHours(plantedAt: string): number {
    return this.getHoursBetween(plantedAt);
  }

  /**
   * Real hours left until a plant is ready, if the current weather holds.
   * Accepts the planted_plants record (preferred: uses banked growth) or, for
   * older callers, just its planted_at timestamp.
   */
  static getTimeToMaturity(
    plantedPlantOrPlantedAt: string | PlantedPlant | Record<string, any>,
    plant: Plant,
    friendWeather: string
  ): number {
    if (!plant || !plant.growth_time_hours) {
      return 0;
    }

    const plantedPlant =
      typeof plantedPlantOrPlantedAt === 'string'
        ? { planted_at: plantedPlantOrPlantedAt }
        : plantedPlantOrPlantedAt;

    if ((plantedPlant as any)?.is_mature === true) {
      return 0;
    }

    const weatherBonus = GrowthService.getWeatherBonus(plant, friendWeather);
    // Same model as GrowthService.getGrowthHours: banked growth from the server
    // plus time since the last sync at the current weather.
    const banked = (plantedPlant as any)?.growth_hours;
    const syncedAt = (plantedPlant as any)?.growth_updated_at;
    const grown =
      syncedAt && typeof banked === 'number' && isFinite(banked)
        ? banked + this.getHoursBetween(syncedAt) * weatherBonus
        : this.getTimeElapsedHours((plantedPlant as any)?.planted_at || '') * weatherBonus;
    const remainingGrowth = plant.growth_time_hours - grown;

    return Math.max(0, remainingGrowth / weatherBonus);
  }

  /**
   * Calculate time to maturity for a planted plant (with joined data)
   */
  static getTimeToMaturityForPlantedPlant(
    plantedPlant: PlantedPlant,
    plant: Plant,
    friendWeather: string
  ): number {
    return this.getTimeToMaturity(plantedPlant, plant, friendWeather);
  }

  /**
   * Get formatted time string (e.g., "2 hours", "1 day")
   */
  static getFormattedTimeToMaturity(
    plantedAt: string | PlantedPlant | Record<string, any>,
    plant: Plant,
    friendWeather: string
  ): string {
    const timeToMaturity = this.getTimeToMaturity(plantedAt, plant, friendWeather);
    
    if (timeToMaturity <= 0) {
      return "Ready to harvest!";
    }
    
    if (timeToMaturity >= 24) {
      const days = Math.floor(timeToMaturity / 24);
      return `${days} day${days > 1 ? 's' : ''}`;
    }
    
    return `${Math.ceil(timeToMaturity)} hours`;
  }

  /**
   * Get formatted time since planted
   */
  static getFormattedTimeSincePlanted(plantedAt: string): string {
    const hoursElapsed = this.getTimeElapsedHours(plantedAt);
    
    if (hoursElapsed < 1) {
      return "just planted";
    } else if (hoursElapsed >= 24) {
      const days = Math.floor(hoursElapsed / 24);
      return `${days} day${days > 1 ? 's' : ''}`;
    } else {
      return `${Math.floor(hoursElapsed)} hour${Math.floor(hoursElapsed) > 1 ? 's' : ''}`;
    }
  }
} 