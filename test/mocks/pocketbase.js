// Shared PocketBase mock for Jest (wired up in jest.setup.js).
//
// pb.collection(name) returns the SAME mock object for a given name, so a test
// can do `pb.collection('planted_plants').getFullList.mockResolvedValue([...])`
// and then assert on the filter the code sent. resetPocketBaseMock() restores
// defaults between tests.

const collections = {};
const authChangeListeners = new Set();

function makeCollection() {
  return {
    getOne: jest.fn().mockResolvedValue({ id: 'test-id' }),
    getList: jest.fn().mockResolvedValue({ items: [], totalItems: 0, totalPages: 0, page: 1 }),
    getFullList: jest.fn().mockResolvedValue([]),
    getFirstListItem: jest.fn().mockRejectedValue(Object.assign(new Error('not found'), { status: 404 })),
    create: jest.fn().mockResolvedValue({ id: 'new-id' }),
    update: jest.fn().mockResolvedValue({ id: 'test-id' }),
    delete: jest.fn().mockResolvedValue(true),
    authRefresh: jest.fn().mockResolvedValue({}),
    authWithPassword: jest.fn().mockResolvedValue({}),
    subscribe: jest.fn().mockResolvedValue(jest.fn().mockResolvedValue(undefined)),
    unsubscribe: jest.fn().mockResolvedValue(undefined),
  };
}

// Mirrors the SDK: substitutes {:name} placeholders with quoted values.
function filter(expr, params = {}) {
  return expr.replace(/\{:(\w+)\}/g, (_, key) => {
    const value = params[key];
    if (typeof value === 'number' || typeof value === 'boolean') return String(value);
    if (value === null || value === undefined) return 'null';
    return `'${String(value).replace(/'/g, "\\'")}'`;
  });
}

const pb = {
  authStore: {
    isValid: true,
    model: { id: 'test-user-id' },
    token: 'test-token',
    save: jest.fn(),
    clear: jest.fn(),
    onChange: jest.fn((cb) => {
      authChangeListeners.add(cb);
      return () => authChangeListeners.delete(cb);
    }),
  },
  collection: jest.fn((name) => {
    if (!collections[name]) collections[name] = makeCollection();
    return collections[name];
  }),
  filter: jest.fn(filter),
  send: jest.fn().mockResolvedValue({}),
  files: {
    getURL: jest.fn((record, file) => `https://pb.test/api/files/${record.collectionId || record.collectionName}/${record.id}/${file}`),
  },
  realtime: { isConnected: false },
};

const fwfApi = jest.fn().mockResolvedValue({});

function resetPocketBaseMock() {
  for (const key of Object.keys(collections)) delete collections[key];
  authChangeListeners.clear();
  pb.authStore.isValid = true;
  pb.authStore.model = { id: 'test-user-id' };
  pb.authStore.token = 'test-token';
  pb.realtime.isConnected = false;
  pb.collection.mockClear();
  pb.filter.mockClear();
  pb.files.getURL.mockClear();
  pb.authStore.save.mockClear();
  pb.authStore.clear.mockClear();
  pb.send.mockReset().mockResolvedValue({});
  fwfApi.mockReset().mockResolvedValue({});
}

/** Simulate the SDK updating the signed-in user (e.g. after authRefresh). */
function emitAuthChange(token, model) {
  pb.authStore.model = model;
  for (const cb of Array.from(authChangeListeners)) cb(token, model);
}

module.exports = {
  pb,
  fwfApi,
  initAuth: jest.fn().mockResolvedValue(true),
  clearAuth: jest.fn().mockResolvedValue(undefined),
  refreshAuthInBackground: jest.fn().mockResolvedValue(undefined),
  isAuthenticated: jest.fn(() => pb.authStore.isValid),
  getCurrentUserId: jest.fn(() => pb.authStore.model?.id ?? null),
  getSelfieUrls: jest.fn((record) => {
    const urls = {};
    for (const key of ['sunny', 'cloudy', 'rainy', 'snowy', 'thunderstorm']) {
      const file = record && record[`selfie_${key}`];
      if (file) urls[key] = pb.files.getURL(record, file);
    }
    return urls;
  }),
  resetPocketBaseMock,
  emitAuthChange,
};
