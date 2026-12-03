import { renderHook, waitFor } from '@testing-library/react-native';
import { useAuth } from '../../hooks/useAuth';
import { pb, initAuth } from '../../utils/pocketbase';

jest.mock('../../services/analyticsService', () => ({
  analytics: { identify: jest.fn(), reset: jest.fn(), track: jest.fn() },
}));

describe('useAuth', () => {
  it('uses the live session, not the app-launch result, after signing up', async () => {
    // The app launched signed out, so the one-time session restore said false...
    (initAuth as jest.Mock).mockResolvedValue(false);
    // ...then the user signed up, so the auth store now holds them.
    (pb.authStore as any).isValid = true;
    (pb.authStore as any).model = { id: 'new-user' };

    const { result } = renderHook(() => useAuth());

    await waitFor(() => expect(result.current.currentUserId).toBe('new-user'));
  });

  it('is signed out when there is no session', async () => {
    (initAuth as jest.Mock).mockResolvedValue(false);
    (pb.authStore as any).isValid = false;
    (pb.authStore as any).model = null;

    const { result } = renderHook(() => useAuth());

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.currentUserId).toBeNull();
  });
});
