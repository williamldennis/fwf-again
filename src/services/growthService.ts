import { Plant, PlantedPlant, GrowthCalculation, GrowthStage } from '../types/garden';
import { TimeCalculationService } from './timeCalculationService';
import { getNormalizedWeatherKey } from '../utils/weatherUtils';

export class GrowthService {
  /**
   * Calculate the weather bonus multiplier for a plant based on current weather
   */
  static getWeatherBonus(plant: Plant, weatherCondition: string): number {
    // Handle undefined plant or weather_bonus
    if (!plant || !plant.weather_bonus) {
      return 1.0;
    }

    // Check if this is a known weather condition
    const knownConditions = ['Clear', 'Clouds', 'Rain', 'Drizzle', 'Mist', 'Fog', 'Haze', 'Snow', 'Thunderstorm'];
    const isKnownCondition = knownConditions.some(condition =>
      condition.toLowerCase() === weatherCondition.toLowerCase()
    );

    if (!isKnownCondition) {
      // Return 1.0 for unknown weather conditions
      return 1.0;
    }

    // Use the single source of truth for weather condition mapping
    const normalizedKey = getNormalizedWeatherKey(weatherCondition);

    // Map normalized key to plant weather bonus
    const weatherMapping: Record<string, 'sunny' | 'cloudy' | 'rainy'> = {
      'sunny': 'sunny',
      'cloudy': 'cloudy',
      'rainy': 'rainy'
    };

    const mappedKey = weatherMapping[normalizedKey];

    if (mappedKey && plant.weather_bonus[mappedKey] !== undefined) {
      return plant.weather_bonus[mappedKey];
    }

    // Default to 1.0 if weather not found or not mapped
    return 1.0;
  }

  /**
   * Growth-hours a plant has banked by `at` (default now).
   *
   * The server keeps a running total (growth_hours as of growth_updated_at),
   * crediting each stretch of time at the garden owner's weather during it.
   * On the phone we add the time since the last sync at the owner's CURRENT
   * weather, so the garden visibly speeds up or slows down as the weather
   * changes without ever jumping backwards.
   *
   * Plants from before growth tracking existed fall back to the original model
   * (all elapsed time at the current weather).
   */
  static getGrowthHours(
    plantedPlant: Partial<PlantedPlant> & { growth_hours?: number; growth_updated_at?: string },
    plant: Plant,
    weatherCondition: string,
    at?: Date
  ): number {
    const bonus = this.getWeatherBonus(plant, weatherCondition || '');
    const syncedAt = plantedPlant?.growth_updated_at;
    const banked = plantedPlant?.growth_hours;

    if (syncedAt && typeof banked === 'number' && isFinite(banked)) {
      const sinceSync = TimeCalculationService.getHoursBetween(syncedAt, at ?? new Date());
      return banked + sinceSync * bonus;
    }

    const plantedAt = plantedPlant?.planted_at || '';
    const elapsed = at
      ? TimeCalculationService.getHoursBetween(plantedAt, at)
      : TimeCalculationService.getTimeElapsedHours(plantedAt);
    return elapsed * bonus;
  }

  /**
   * Calculate the current growth stage and progress for a plant
   */
  static calculateGrowthStage(
    plantedPlant: PlantedPlant,
    plant: Plant,
    friendWeather: string,
    at?: Date
  ): GrowthCalculation {
    const totalGrowthHours = plant?.growth_time_hours || 24;
    const growthHours = this.getGrowthHours(plantedPlant, plant, friendWeather, at);

    // The server marks plants mature once they've banked enough growth;
    // never show a mature plant as un-ripening if the weather turns.
    const serverMature = (plantedPlant as any)?.is_mature === true;

    // Calculate progress percentage (0-100)
    const progress = serverMature ? 100 : Math.min(100, (growthHours / totalGrowthHours) * 100);

    // Determine current stage based on progress
    let stage: GrowthStage = 1;
    let shouldAdvance = false;

    if (progress >= 0) stage = 2; // Dirt (immediate after planting)
    if (progress >= 20) stage = 3; // Sprout
    if (progress >= 40) stage = 4; // Adolescent
    if (progress >= 100) stage = 5; // Mature (only at 100% - ready to harvest)

    // Check if plant should advance to next stage
    const nextStageProgress = this.getStageProgress((stage + 1) as GrowthStage);

    if (progress >= nextStageProgress && stage < 5) {
      shouldAdvance = true;
    }

    return {
      stage,
      progress: Math.round(progress), // Whole percentages
      shouldAdvance
    };
  }

  /**
   * Get the progress threshold for a specific stage
   */
  private static getStageProgress(stage: GrowthStage): number {
    switch (stage) {
      case 1: return 0;   // Empty pot (not used anymore)
      case 2: return 0;   // Dirt (immediate after planting)
      case 3: return 20;  // Sprout
      case 4: return 40;  // Adolescent
      case 5: return 100; // Mature (only at 100% - ready to harvest)
      default: return 0;
    }
  }

  /**
   * Check if a plant is mature
   */
  static isPlantMature(plantedPlant: PlantedPlant, plant: Plant, friendWeather: string): boolean {
    const calculation = this.calculateGrowthStage(plantedPlant, plant, friendWeather);
    const isMature = calculation.stage === 5 && calculation.progress >= 100;
    
    return isMature;
  }

  /**
   * Get the next stage for a plant
   */
  static getNextStage(currentStage: GrowthStage): GrowthStage {
    if (currentStage >= 5) return 5;
    return (currentStage + 1) as GrowthStage;
  }

  /**
   * Calculate growth for all plants in a garden
   */
  static calculateGardenGrowth(
    plantedPlants: PlantedPlant[],
    plants: Plant[],
    friendWeather: string
  ): { plantedPlant: PlantedPlant; newStage: GrowthStage; isMature: boolean }[] {
    const plantMap = new Map(plants.map(p => [p.id, p]));
    const updates: { plantedPlant: PlantedPlant; newStage: GrowthStage; isMature: boolean }[] = [];
    
    for (const plantedPlant of plantedPlants) {
      const plant = plantMap.get(plantedPlant.plant_id);
      if (!plant) continue;
      
      const calculation = this.calculateGrowthStage(plantedPlant, plant, friendWeather);
      const isMature = this.isPlantMature(plantedPlant, plant, friendWeather);
      
      if (calculation.shouldAdvance || isMature) {
        updates.push({
          plantedPlant,
          newStage: calculation.shouldAdvance ? this.getNextStage(calculation.stage) : calculation.stage,
          isMature
        });
      }
    }
    
    return updates;
  }

  /**
   * Get weather description for plant preferences
   */
  static getWeatherPreferenceDescription(plant: Plant): string {
    const bonuses = plant.weather_bonus;
    const maxBonus = Math.max(bonuses.sunny, bonuses.cloudy, bonuses.rainy);
    
    if (maxBonus === bonuses.sunny) return "Loves sunny weather";
    if (maxBonus === bonuses.rainy) return "Loves rainy weather";
    if (maxBonus === bonuses.cloudy) return "Loves cloudy weather";
    
    return "Grows in any weather";
  }

  /**
   * Get growth time description
   */
  static getGrowthTimeDescription(growthTimeHours: number): string {
    if (growthTimeHours <= 2) return "Fast growing";
    if (growthTimeHours <= 4) return "Medium growth";
    return "Slow growing";
  }

  /**
   * Validate plant data
   */
  static validatePlant(plant: Plant): boolean {
    return !!(
      plant.id &&
      plant.name &&
      plant.growth_time_hours > 0 &&
      plant.weather_bonus &&
      plant.image_path
    );
  }

  /**
   * Validate planted plant data
   */
  static validatePlantedPlant(plantedPlant: PlantedPlant): boolean {
    return !!(
      plantedPlant.id &&
      plantedPlant.garden_owner_id &&
      plantedPlant.planter_id &&
      plantedPlant.plant_id &&
      plantedPlant.current_stage >= 1 &&
      plantedPlant.current_stage <= 5
    );
  }
} 