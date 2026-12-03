import { useEffect } from 'react';
import { AppState, AppStateStatus } from 'react-native';
import { refreshAuthInBackground } from '../utils/pocketbase';

/**
 * Keep the session fresh when the app returns to the foreground.
 * Throttled (at most every 10 minutes) and never logs the user out on a
 * network error; see refreshAuthInBackground.
 */
export function useSessionRefresh() {
  useEffect(() => {
    const handleAppStateChange = (nextAppState: AppStateStatus) => {
      if (nextAppState === 'active') {
        refreshAuthInBackground();
      }
    };

    const subscription = AppState.addEventListener('change', handleAppStateChange);

    return () => {
      subscription?.remove();
    };
  }, []);
}
