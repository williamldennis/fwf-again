import { useEffect, useState, useCallback } from 'react';
import { pb, getSelfieUrls } from '../utils/pocketbase';
import * as Location from 'expo-location';

export interface UserProfile {
  selfieUrls: Record<string, string> | null;
  points: number;
  latitude: number | null;
  longitude: number | null;
  lastCheckedActivityAt?: string | null;
}

export interface UseUserProfileResult {
  profile: UserProfile | null;
  // Separate loading states for better UX
  weatherLoading: boolean;
  profileLoading: boolean;
  updatePoints: (knownPoints?: number) => Promise<number>;
  updateProfile: (updates: Partial<UserProfile>) => Promise<void>;
  refreshProfile: () => Promise<void>;
  loading: boolean;
  error: string | null;
}

export function useUserProfile(userId: string | null): UseUserProfileResult {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [weatherLoading, setWeatherLoading] = useState(true);
  const [profileLoading, setProfileLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Fast location fetch for weather (highest priority)
  const fetchLocationForWeather = useCallback(async (userId: string) => {
    console.log("[Profile] Fast location fetch for weather...");
    setWeatherLoading(true);

    try {
      const { status } = await Location.getForegroundPermissionsAsync();
      if (status !== "granted") {
        console.log("[Profile] Location permission not granted");
        setWeatherLoading(false);
        return { latitude: null, longitude: null };
      }

      // A recent last-known position is instant; a fresh GPS fix can take
      // several seconds. Weather only needs ~1km accuracy.
      const lastKnown = await Location.getLastKnownPositionAsync({
        maxAge: 15 * 60 * 1000,
        requiredAccuracy: 3000,
      }).catch(() => null);
      const location =
        lastKnown ??
        (await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        }));

      setWeatherLoading(false);
      return {
        latitude: location.coords.latitude,
        longitude: location.coords.longitude,
      };
    } catch (err) {
      console.warn("[Profile] Location fetch error:", err);
      setWeatherLoading(false);
      return { latitude: null, longitude: null };
    }
  }, []);

  // Full profile fetch (background, lower priority)
  const fetchFullProfile = useCallback(async (userId: string) => {
    console.log("[Profile] Fetching full profile (background)...");
    setProfileLoading(true);

    try {
      // The signed-in user's record is already on the device (restored at
      // startup and kept fresh by the background auth refresh), so only hit
      // the network if it's missing.
      const cached = pb.authStore.model;
      const profileData =
        cached && cached.id === userId ? cached : await pb.collection("users").getOne(userId);

      console.log(`[Profile] Full profile loaded: points=${profileData?.points || 0}`);

      // Set the complete profile data, but preserve fresh location if available
      setProfile(prev => {
        // Get selfie URLs from PocketBase file fields
        const selfieUrls = getSelfieUrls(profileData);
        const userProfile: UserProfile = {
          selfieUrls: Object.keys(selfieUrls).length > 0 ? selfieUrls : null,
          points: profileData.points || 0,
          // Preserve fresh location if we have it, otherwise use database location
          latitude: prev?.latitude || profileData.latitude,
          longitude: prev?.longitude || profileData.longitude,
          lastCheckedActivityAt: profileData.last_checked_activity_at || null,
        };
        return userProfile;
      });

      setProfileLoading(false);
    } catch (err) {
      console.error("[Profile] Full profile fetch error:", err);
      setProfileLoading(false);
      // Don't throw - this is background loading
    }
  }, []);

  // Update user points (used after harvesting)
  const updatePoints = useCallback(async (knownPoints?: number): Promise<number> => {
    if (!userId) {
      throw new Error("No user ID provided");
    }

    // The server routes return the new total; skip the extra request then.
    if (typeof knownPoints === "number") {
      setProfile(prev => prev ? { ...prev, points: knownPoints } : null);
      return knownPoints;
    }

    console.log("[Profile] Updating user points...");

    try {
      const profileData = await pb.collection("users").getOne(userId);

      const newPoints = profileData?.points || 0;
      console.log(`[Profile] Points updated: ${newPoints}`);

      // Update local state
      setProfile(prev => prev ? { ...prev, points: newPoints } : null);

      return newPoints;
    } catch (err) {
      console.error("[Profile] Points update error:", err);
      throw err;
    }
  }, [userId]);

  // Update profile data
  const updateProfile = useCallback(async (updates: Partial<UserProfile>): Promise<void> => {
    if (!userId) {
      throw new Error("No user ID provided");
    }

    console.log("[Profile] Updating profile...", updates);

    try {
      const updateData: any = {};

      if (updates.latitude !== undefined) updateData.latitude = updates.latitude;
      if (updates.longitude !== undefined) updateData.longitude = updates.longitude;
      if (updates.selfieUrls !== undefined) updateData.selfie_urls = updates.selfieUrls;
      if (updates.points !== undefined) updateData.points = updates.points;

      await pb.collection("users").update(userId, updateData);

      // Update local state
      setProfile(prev => prev ? { ...prev, ...updates } : null);

      console.log("[Profile] Profile updated successfully");
    } catch (err) {
      console.error("[Profile] Profile update error:", err);
      throw err;
    }
  }, [userId]);

  // Refresh profile data
  const refreshProfile = useCallback(async (): Promise<void> => {
    if (!userId) return;

    console.log("[Profile] Refreshing profile...");
    setLoading(true);
    setError(null);

    try {
      // First get fresh location
      await fetchLocationForWeather(userId);

      // Then fetch full profile (will preserve fresh location)
      await fetchFullProfile(userId);

      console.log("[Profile] Profile refresh completed!");
    } catch (err) {
      console.error("[Profile] Profile refresh error:", err);
      const errorMessage = err instanceof Error ? err.message : "Unknown error";
      setError(`Profile refresh failed: ${errorMessage}`);
    } finally {
      setLoading(false);
    }
  }, [userId, fetchLocationForWeather, fetchFullProfile]);

  // The startup profile may come from the on-device copy; when the background
  // auth refresh brings the latest record, pick up points/selfies from it.
  useEffect(() => {
    if (!userId) return;
    return pb.authStore.onChange((_token, model) => {
      if (!model || model.id !== userId) return;
      setProfile(prev => {
        if (!prev) return prev;
        const selfieUrls = getSelfieUrls(model);
        return {
          ...prev,
          points: model.points || 0,
          selfieUrls: Object.keys(selfieUrls).length > 0 ? selfieUrls : prev.selfieUrls,
          lastCheckedActivityAt: model.last_checked_activity_at || prev.lastCheckedActivityAt || null,
        };
      });
    });
  }, [userId]);

  // Initial profile fetch with parallel loading for speed
  useEffect(() => {
    if (!userId) {
      setProfile(null);
      setLoading(false);
      setWeatherLoading(false);
      setProfileLoading(false);
      setError(null);
      return;
    }

    console.log("[Profile] Initial profile fetch with PARALLEL loading...");
    setLoading(true);
    setError(null);

    // Run location and profile fetch in PARALLEL for faster loading
    Promise.all([
      fetchLocationForWeather(userId),
      fetchFullProfile(userId)
    ])
      .then(([locationResult]) => {
        // Merge fresh location into profile if available
        if (locationResult.latitude && locationResult.longitude) {
          setProfile(prev => prev ? {
            ...prev,
            latitude: locationResult.latitude,
            longitude: locationResult.longitude,
          } : {
            selfieUrls: null,
            points: 0,
            latitude: locationResult.latitude,
            longitude: locationResult.longitude,
          });
        }
        console.log("[Profile] Initial parallel fetch completed");
      })
      .catch((err) => {
        console.error("[Profile] Initial profile fetch error:", err);
        const errorMessage = err instanceof Error ? err.message : "Unknown error";
        setError(`Profile fetch failed: ${errorMessage}`);
      })
      .finally(() => {
        setLoading(false);
      });
  }, [userId, fetchLocationForWeather, fetchFullProfile]);

  return {
    profile,
    weatherLoading,
    profileLoading,
    updatePoints,
    updateProfile,
    refreshProfile,
    loading,
    error,
  };
}

export default useUserProfile;
