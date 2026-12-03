import { ActivityService, mergeActivities, isFromSomeoneElse } from '../../services/activityService';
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

      expect(options.expand).toBe('garden_owner'); // live items show the garden owner's name too

      callback({
        action: 'create',
        record: {
          id: 'a9', garden_owner: 'bob', actor: 'me', activity_type: 'planted', plant_name: 'Rose',
          created: '2026-12-03 10:00:00Z',
          expand: { garden_owner: { id: 'bob', collectionId: 'users', full_name: 'Bob', selfie_rainy: 'r.jpg' } },
        },
      });
      callback({ action: 'update', record: { id: 'a9' } });
      expect(onActivity).toHaveBeenCalledTimes(1);
      expect(onActivity.mock.calls[0][0]).toMatchObject({ garden_owner_name: 'Bob', plant_name: 'Rose' });

      sub.unsubscribe();
      expect(unsubscribeFn).toHaveBeenCalled();
      expect(activities().unsubscribe).not.toHaveBeenCalled(); // never tears down other screens' subscriptions
    } finally {
      (globalThis as any).EventSource = original;
    }
  });

  describe('red dot', () => {
    it('lights when a friend acted after you last looked (PocketBase timestamps)', async () => {
      activities().getList.mockResolvedValue({ items: [{ id: 'a1', created: '2026-12-03 10:00:00.000Z' }] });
      expect(await ActivityService.hasUnseenActivity('me', '2026-12-03 09:00:00.000Z')).toBe(true);
      expect(await ActivityService.hasUnseenActivity('me', '2026-12-03 10:00:00.000Z')).toBe(false);
      expect(await ActivityService.hasUnseenActivity('me', null)).toBe(true);
    });

    it('stays off with no activity from friends', async () => {
      activities().getList.mockResolvedValue({ items: [] });
      expect(await ActivityService.hasUnseenActivity('me', null)).toBe(false);
    });

    it("marks seen up to the newest item's server time, not the phone clock", async () => {
      const users = pb.collection('users') as any;
      await ActivityService.setLastCheckedActivityAt('me', '2026-12-03 10:00:00.000Z');
      expect(users.update).toHaveBeenCalledWith('me', { last_checked_activity_at: '2026-12-03T10:00:00.000Z' });
    });

    it('only counts what friends did in your garden', () => {
      expect(isFromSomeoneElse({ garden_owner: 'me', actor: 'bob' } as any, 'me')).toBe(true);
      expect(isFromSomeoneElse({ garden_owner: 'me', actor: 'me' } as any, 'me')).toBe(false);
      expect(isFromSomeoneElse({ garden_owner: 'bob', actor: 'me' } as any, 'me')).toBe(false);
    });
  });

  it('merges live and paged items newest first without repeats', () => {
    const a = (id: string, created: string) => ({ id, created } as any);
    const merged = mergeActivities(
      [a('3', '2026-12-03 12:00:00Z'), a('2', '2026-12-03 11:00:00Z')],
      [a('2', '2026-12-03 11:00:00Z'), a('1', '2026-12-03 10:00:00Z')]
    );
    expect(merged.map((x) => x.id)).toEqual(['3', '2', '1']);
  });
});
