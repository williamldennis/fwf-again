// Planting and harvesting are limited to your own garden or a friend's.

(globalThis as any).$os = { getenv: () => '' };
(globalThis as any).$http = { send: jest.fn() };
(globalThis as any).DynamicModel = function (this: any, shape: any) {
  Object.assign(this, shape);
};
(globalThis as any).arrayOf = () => [] as any[];
// eslint-disable-next-line @typescript-eslint/no-require-imports
const fwf = require('../../../pb_hooks/lib/fwf.js');

function appReturning(rows: any[]) {
  const query = {
    bind: jest.fn().mockReturnThis(),
    all: jest.fn((out: any[]) => out.push(...rows)),
  };
  return { app: { db: () => ({ newQuery: jest.fn(() => query) }) }, query };
}

describe('canTendGarden', () => {
  it('allows your own garden without a query', () => {
    const { app, query } = appReturning([]);
    expect(fwf.canTendGarden(app, 'u1', 'u1')).toBe(true);
    expect(query.all).not.toHaveBeenCalled();
  });

  it('allows a friend', () => {
    const { app, query } = appReturning([{ id: 'c1' }]);
    expect(fwf.canTendGarden(app, 'u1', 'u2')).toBe(true);
    expect(query.bind).toHaveBeenCalledWith({ a: 'u1', b: 'u2' });
  });

  it('refuses a stranger', () => {
    const { app } = appReturning([]);
    expect(fwf.canTendGarden(app, 'u1', 'u9')).toBe(false);
  });

  it('refuses missing ids', () => {
    const { app } = appReturning([{ id: 'c1' }]);
    expect(fwf.canTendGarden(app, '', 'u2')).toBe(false);
    expect(fwf.canTendGarden(app, 'u1', '')).toBe(false);
  });
});
