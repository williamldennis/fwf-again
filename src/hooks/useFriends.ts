import { useEffect, useState, useCallback, useRef } from 'react';
import { ContactsService, Friend } from '../services/contactsService';
import { subscribeToRecords } from '../services/realtime';
import { pb, getSelfieUrls } from '../utils/pocketbase';
import AsyncStorage from '@react-native-async-storage/async-storage';

export interface UseFriendsResult {
  friends: Friend[];
  refreshFriends: () => Promise<void>;
  refreshContacts: () => Promise<{ success: boolean; contactCount: number; error?: string }>;
  loading: boolean;
  error: string | null;
}

export function useFriends(userId: string | null): UseFriendsResult {
  const [friends, setFriends] = useState<Friend[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const FRIENDS_CACHE_KEY = userId ? `friends_${userId}` : null;
  const lastSerializedRef = useRef<string>("");

  // Fetch friends data
  const fetchFriendsData = useCallback(async (userId: string) => {
    console.log("[Friends] 👥 Starting friends fetch...");

    try {
      const freshFriends = await ContactsService.fetchFriends();
      console.log(`[Friends] ✅ Friends loaded: ${freshFriends.length}`);

      // Only replace state when something changed, so screens keyed on the
      // friends list (gardens, card order) don't refetch or re-render for nothing.
      const serialized = JSON.stringify(freshFriends);
      if (serialized !== lastSerializedRef.current) {
        lastSerializedRef.current = serialized;
        setFriends(freshFriends);
      }
      // Save to AsyncStorage cache
      if (FRIENDS_CACHE_KEY) {
        try {
          await AsyncStorage.setItem(FRIENDS_CACHE_KEY, lastSerializedRef.current);
          console.log("[Friends] 💾 Friends cached to AsyncStorage");
        } catch (cacheErr) {
          console.warn("[Friends] ⚠️ Failed to cache friends:", cacheErr);
        }
      }
      console.log("[Friends] ✅ Friends data loaded successfully");
    } catch (err) {
      console.error("[Friends] ❌ Friends fetch error:", err);
      const errorMessage = err instanceof Error ? err.message : "Unknown error";
      setError(`Failed to fetch friends: ${errorMessage}`);
      // Don't throw - friends failure shouldn't break the app
    }
  }, [FRIENDS_CACHE_KEY]);

  // Refresh friends data
  const refreshFriends = useCallback(async (): Promise<void> => {
    if (!userId) return;

    console.log("[Friends] 🔄 Refreshing friends data...");

    setLoading(true);
    setError(null);

    try {
      await fetchFriendsData(userId);
      console.log("[Friends] ✅ Friends refresh completed!");
    } catch (err) {
      console.error("[Friends] ❌ Friends refresh error:", err);
      const errorMessage = err instanceof Error ? err.message : "Unknown error";
      setError(`Friends refresh failed: ${errorMessage}`);
    } finally {
      setLoading(false);
    }
  }, [userId, fetchFriendsData]);

  // Refresh contacts from device
  const refreshContacts = useCallback(async (): Promise<{ success: boolean; contactCount: number; error?: string }> => {
    if (!userId) {
      return { success: false, contactCount: 0, error: "No user ID provided" };
    }

    console.log("[Friends] 📱 Refreshing contacts from device...");

    try {
      const result = await ContactsService.refreshContacts();

      if (result.success) {
        console.log(`[Friends] ✅ Contacts refreshed: ${result.contactCount} contacts`);
        // Refresh friends data after contacts are updated
        await refreshFriends();
      } else {
        console.error("[Friends] ❌ Contacts refresh failed:", result.error);
      }

      return result;
    } catch (err) {
      console.error("[Friends] ❌ Contacts refresh error:", err);
      const errorMessage = err instanceof Error ? err.message : "Unknown error";
      return { success: false, contactCount: 0, error: errorMessage };
    }
  }, [userId, refreshFriends]);

  // Initial friends fetch with cache
  useEffect(() => {
    if (!userId) {
      setFriends([]);
      setLoading(false);
      setError(null);
      return;
    }

    console.log("[Friends] 🚀 Initial friends fetch with cache...");
    let cancelled = false;

    const loadCachedAndFetch = async () => {
      if (!userId) {
        setFriends([]);
        setLoading(false);
        setError(null);
        return;
      }
      setLoading(true);
      setError(null);
      // Try to load cached friends first
      if (FRIENDS_CACHE_KEY) {
        try {
          const cached = await AsyncStorage.getItem(FRIENDS_CACHE_KEY);
          if (cached) {
            const parsed = JSON.parse(cached);
            if (!cancelled) {
              lastSerializedRef.current = cached;
              setFriends(parsed);
              console.log("[Friends] 🚀 Loaded cached friends from AsyncStorage");
            }
          }
        } catch (cacheErr) {
          console.warn("[Friends] ⚠️ Failed to load cached friends:", cacheErr);
        }
      }
      // fetch fresh friends from DB
      await fetchFriendsData(userId);
      if (!cancelled) setLoading(false);
    };
    loadCachedAndFetch();
    return () => {
      cancelled = true;
    };
  }, [userId, fetchFriendsData, FRIENDS_CACHE_KEY]);

  // Live updates to friends' weather, city, level and selfies (e.g. when the
  // server refreshes their weather), without refetching the list.
  const friendIdsKey = friends.map(f => f.id).sort().join(',');
  useEffect(() => {
    const ids = friendIdsKey.split(',').filter(Boolean);
    if (ids.length === 0) return;
    const params: Record<string, string> = {};
    const filter = pb.filter(
      ids.map((id, i) => { params[`id${i}`] = id; return `id = {:id${i}}`; }).join(' || '),
      params
    );
    return subscribeToRecords<any>('users', filter, (action, record) => {
      if (action !== 'update') return;
      setFriends(prev => prev.map(f => f.id !== record.id ? f : {
        ...f,
        full_name: record.full_name ?? f.full_name,
        weather_temp: record.weather_temp ?? f.weather_temp,
        weather_condition: record.weather_condition ?? f.weather_condition,
        weather_icon: record.weather_icon ?? f.weather_icon,
        weather_updated_at: record.weather_updated_at ?? f.weather_updated_at,
        city_name: record.city_name || f.city_name,
        latitude: record.latitude ?? f.latitude,
        longitude: record.longitude ?? f.longitude,
        current_level: record.current_level ?? f.current_level,
        total_xp: record.total_xp ?? f.total_xp,
        points: record.points ?? f.points,
        selfie_urls: Object.keys(getSelfieUrls(record)).length > 0 ? getSelfieUrls(record) : f.selfie_urls,
      }));
    }, {
      fields: 'id,collectionId,full_name,weather_temp,weather_condition,weather_icon,weather_updated_at,city_name,latitude,longitude,current_level,total_xp,points,selfie_sunny,selfie_cloudy,selfie_rainy,selfie_snowy,selfie_thunderstorm',
    });
  }, [friendIdsKey]);

  return {
    friends,
    refreshFriends,
    refreshContacts,
    loading,
    error,
  };
}

export default useFriends; 