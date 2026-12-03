// Tests the real src/utils/pocketbase.ts (not the shared mock) with the
// PocketBase SDK and AsyncStorage faked.

jest.unmock('../../utils/pocketbase');

const mockStore: Record<string, string> = {};
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async (k: string) => mockStore[k] ?? null),
  setItem: jest.fn(async (k: string, v: string) => {
    mockStore[k] = v;
  }),
  removeItem: jest.fn(async (k: string) => {
    delete mockStore[k];
  }),
}));

jest.mock('expo-constants', () => ({ expoConfig: { extra: { pocketbaseUrl: 'https://pb.test' } } }));

const mockAuthRefresh = jest.fn();
jest.mock('pocketbase', () => {
  return jest.fn().mockImplementation(() => {
    const authStore: any = {
      token: '',
      model: null,
      get isValid() {
        return !!this.token && this.token !== 'expired';
      },
      save(token: string, model: any) {
        this.token = token;
        this.model = model;
      },
      clear() {
        this.token = '';
        this.model = null;
      },
      onChange: jest.fn(),
    };
    return {
      authStore,
      autoCancellation: jest.fn(),
      collection: jest.fn(() => ({ authRefresh: mockAuthRefresh })),
      send: jest.fn(),
      filter: jest.fn(),
      files: { getURL: jest.fn() },
    };
  });
});

describe('auth startup', () => {
  beforeEach(() => {
    jest.resetModules();
    for (const k of Object.keys(mockStore)) delete mockStore[k];
    mockAuthRefresh.mockReset();
  });

  it('restores the session from the device without waiting for the network', async () => {
    mockStore.pb_auth = JSON.stringify({ token: 'good', model: { id: 'me' } });
    let resolveRefresh: () => void = () => {};
    mockAuthRefresh.mockReturnValue(new Promise<void>((r) => (resolveRefresh = r)));

    const { initAuth, pb } = require('../../utils/pocketbase');
    const ok = await initAuth(); // resolves even though mockAuthRefresh is still pending

    expect(ok).toBe(true);
    expect(pb.authStore.model.id).toBe('me');
    expect(mockAuthRefresh).toHaveBeenCalledTimes(1);
    resolveRefresh();
  });

  it('only runs once however many screens ask', async () => {
    mockStore.pb_auth = JSON.stringify({ token: 'good', model: { id: 'me' } });
    mockAuthRefresh.mockResolvedValue({});
    const { initAuth } = require('../../utils/pocketbase');
    await Promise.all([initAuth(), initAuth(), initAuth()]);
    expect(mockAuthRefresh).toHaveBeenCalledTimes(1);
  });

  it('stays signed in when the refresh fails because the phone is offline', async () => {
    mockStore.pb_auth = JSON.stringify({ token: 'good', model: { id: 'me' } });
    mockAuthRefresh.mockRejectedValue(Object.assign(new Error('Network request failed'), { status: 0 }));
    const { initAuth, refreshAuthInBackground, pb } = require('../../utils/pocketbase');
    await initAuth();
    await refreshAuthInBackground(0);
    expect(pb.authStore.model?.id).toBe('me');
    expect(mockStore.pb_auth).toBeDefined();
  });

  it('signs out when the server rejects the session', async () => {
    mockStore.pb_auth = JSON.stringify({ token: 'good', model: { id: 'me' } });
    mockAuthRefresh.mockRejectedValue(Object.assign(new Error('Unauthorized'), { status: 401 }));
    const { initAuth, refreshAuthInBackground, pb } = require('../../utils/pocketbase');
    await initAuth();
    await refreshAuthInBackground(0);
    expect(pb.authStore.model).toBeNull();
    expect(mockStore.pb_auth).toBeUndefined();
  });

  it('reports signed out when there is no saved session', async () => {
    const { initAuth } = require('../../utils/pocketbase');
    expect(await initAuth()).toBe(false);
    expect(mockAuthRefresh).not.toHaveBeenCalled();
  });
});
