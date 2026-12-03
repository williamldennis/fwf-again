import { ActivityService } from '../../services/activityService';
import { pb } from '../../utils/pocketbase';

const activities = () => pb.collection('garden_activities') as any;

describe('ActivityService', () => {
  it('gets the newest activity by someone else as one server-filtered row', async () => {
    activities().getList.mockResolvedValue({ items: [{ id: 'a1', created: '2026-12-03 10:00:00Z' }] });

    const ts = await ActivityService.getLatestActivityTimestamp('me');

    expect(ts).toBe('2026-12-03 10:00:00Z');
    const [page, perPage, options] = activities().getList.mock.calls[0];
    expect([page, perPage]).toEqual([1, 1]);
    expect(options.filter).toBe("garden_owner = 'me' && actor != 'me'");
    expect(options.sort).toBe('-created');
  });

  it('returns null when nobody else has done anything', async () => {
    activities().getList.mockResolvedValue({ items: [] });
    expect(await ActivityService.getLatestActivityTimestamp('me')).toBeNull();
  });

  it('pages the activity log on the server with owner names from expand', async () => {
    activities().getList.mockResolvedValue({
      items: [
        {
          id: 'a1',
          garden_owner: 'friend',
          actor: 'me',
          activity_type: 'planted',
          plant: 'rose',
          plant_name: 'Rose',
          actor_name: 'Me',
          created: '2026-12-03 10:00:00Z',
          expand: { garden_owner: { id: 'friend', collectionId: 'users', full_name: 'Bob', selfie_cloudy: 'b.jpg' } },
        },
      ],
      totalPages: 3,
    });

    const result = await ActivityService.getGardenActivities('me', 1, 20);

    const [page, perPage, options] = activities().getList.mock.calls[0];
    expect([page, perPage]).toEqual([2, 20]);
    expect(options.filter).toBe("garden_owner = 'me' || actor = 'me'");
    expect(options.expand).toBe('garden_owner');
    expect(result.success).toBe(true);
    expect(result.hasMore).toBe(true);
    expect(result.activities?.[0]).toMatchObject({ garden_owner_name: 'Bob', plant_name: 'Rose' });
    expect(result.activities?.[0].garden_owner_selfie).toContain('/friend/b.jpg');
  });

  it('subscriptions are filtered on the server and removed one at a time', async () => {
    const original = (globalThis as any).EventSource;
    (globalThis as any).EventSource = function () {};
    try {
      const unsubscribeFn = jest.fn().mockResolvedValue(undefined);
      activities().subscribe.mockResolvedValue(unsubscribeFn);

      const onActivity = jest.fn();
      const sub = ActivityService.subscribeToActivities('me', onActivity);
      await Promise.resolve();

      const [topic, callback, options] = activities().subscribe.mock.calls[0];
      expect(topic).toBe('*');
      expect(options.filter).toBe("garden_owner = 'me' || actor = 'me'");

      callback({ action: 'create', record: { id: 'a9', garden_owner: 'me', actor: 'bob', activity_type: 'harvested' } });
      callback({ action: 'update', record: { id: 'a9' } });
      expect(onActivity).toHaveBeenCalledTimes(1);

      sub.unsubscribe();
      expect(unsubscribeFn).toHaveBeenCalled();
      expect(activities().unsubscribe).not.toHaveBeenCalled(); // never tears down other screens' subscriptions
    } finally {
      (globalThis as any).EventSource = original;
    }
  });
});
