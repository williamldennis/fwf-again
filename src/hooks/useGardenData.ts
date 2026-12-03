import { useEffect, useState, useCallback, useRef, useMemo } from 'react';
import { AppState } from 'react-native';
import { GardenService } from '../services/gardenService';

export interface UseGardenDataResult {
  plantedPlants: Record<string, any[]>;
  updateSingleGarden: (gardenOwnerId: string) => Promise<void>;
  /** Put a just-planted plant on screen without refetching. */
  upsertPlant: (gardenOwnerId: string, plantedPlant: any) => void;
  /** Take a just-harvested plant off screen without refetching. */
  removePlant: (gardenOwnerId: string, plantedPlantId: string) => void;
  updateAllGardens: () => Promise<void>;
  /**
   * Kept for compatibility: growth is now credited on the server (see
   * pb_hooks/fwf_garden.pb.js) and drawn on the phone from each plant's banked
   * growth plus the owner's current weather, so this just refreshes gardens.
   */
  updateGrowth: () => Promise<void>;
  loading: boolean;
  error: string | null;
}

const FOREGROUND_REFRESH_MS = 60 * 1000;

export function useGardenData(userId: string | null, friends: { id: string }[] = []): UseGardenDataResult {
  const [plantedPlants, setPlantedPlants] = useState<Record<string, any[]>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const lastFetchRef = useRef(0);
  const inFlightRef = useRef<{ key: string; promise: Promise<void> } | null>(null);

  // Gardens only depend on WHICH friends there are, not on their weather or
  // points, so key the fetch on the id list.
  const friendIdsKey = useMemo(
    () => friends.map(f => f.id).sort().join(','),
    [friends]
  );
  const userIds = useMemo(
    () => (userId ? [userId, ...friendIdsKey.split(',').filter(Boolean)] : []),
    [userId, friendIdsKey]
  );
  const userIdsRef = useRef(userIds);
  userIdsRef.current = userIds;

  // Fetch all gardens (user + friends) in one request
  const fetchAllGardens = useCallback(async () => {
    const ids = userIdsRef.current;
    if (ids.length === 0) {
      setLoading(false);
      return;
    }
    // Share an identical request that's already running.
    const key = ids.join(',');
    if (inFlightRef.current?.key === key) return inFlightRef.current.promise;

    const entry: { key: string; promise: Promise<void> } = { key, promise: Promise.resolve() };
    entry.promise = (async () => {
      setError(null);
      try {
        const data = await GardenService.fetchAllPlantedPlantsBatch(ids);
        setPlantedPlants(data);
        lastFetchRef.current = Date.now();
      } catch (err) {
        const errorMessage = err instanceof Error ? err.message : 'Unknown error';
        setError(`Failed to fetch gardens: ${errorMessage}`);
      } finally {
        setLoading(false);
        if (inFlightRef.current === entry) inFlightRef.current = null;
      }
    })();
    inFlightRef.current = entry;
    return entry.promise;
  }, []);

  // Fetch a single garden
  const updateSingleGarden = useCallback(async (gardenOwnerId: string) => {
    setError(null);
    try {
      const plants = await GardenService.fetchPlantedPlants(gardenOwnerId);
      setPlantedPlants(prev => ({ ...prev, [gardenOwnerId]: plants }));
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Unknown error';
      setError(`Failed to update garden: ${errorMessage}`);
    }
  }, []);

  const upsertPlant = useCallback((gardenOwnerId: string, plantedPlant: any) => {
    setPlantedPlants(prev => {
      const others = (prev[gardenOwnerId] || []).filter(p => p.id !== plantedPlant.id);
      return { ...prev, [gardenOwnerId]: [plantedPlant, ...others] };
    });
  }, []);

  const removePlant = useCallback((gardenOwnerId: string, plantedPlantId: string) => {
    setPlantedPlants(prev => ({
      ...prev,
      [gardenOwnerId]: (prev[gardenOwnerId] || []).filter(p => p.id !== plantedPlantId),
    }));
  }, []);

  const updateAllGardens = fetchAllGardens;
  const updateGrowth = fetchAllGardens;

  // Initial fetch, and again when the set of friends changes
  useEffect(() => {
    if (!userId) {
      setLoading(false);
      setPlantedPlants({});
      return;
    }
    fetchAllGardens();
  }, [userId, friendIdsKey, fetchAllGardens]);

  // Pick up friends' planting/harvesting and server-side growth when the app
  // comes back to the foreground.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextAppState) => {
      if (
        nextAppState === 'active' &&
        Date.now() - lastFetchRef.current > FOREGROUND_REFRESH_MS
      ) {
        fetchAllGardens();
      }
    });
    return () => subscription?.remove();
  }, [fetchAllGardens]);

  return {
    plantedPlants,
    updateSingleGarden,
    upsertPlant,
    removePlant,
    updateAllGardens,
    updateGrowth,
    loading,
    error,
  };
}

export default useGardenData;
