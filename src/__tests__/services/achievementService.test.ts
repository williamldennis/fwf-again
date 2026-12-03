import { AchievementService } from '../../services/achievementService';
import { pb, fwfApi } from '../../utils/pocketbase';

const xp = () => pb.collection('xp_transactions') as any;
const achievements = () => pb.collection('user_achievements') as any;

describe('AchievementService', () => {
  beforeEach(() => {
    AchievementService.clearCache();
    (fwfApi as jest.Mock).mockResolvedValue({ success: true });
  });

  it("only reads this user's rows, filtered on the server", async () => {
    await AchievementService.checkAndAwardAchievements('me', 'harvest_plant', {});

    for (const call of xp().getFullList.mock.calls) {
      expect(call[0].filter).toBe("user = 'me'");
    }
    for (const call of achievements().getFullList.mock.calls) {
      expect(call[0].filter).toBe("user = 'me'");
    }
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('shares one request per user across all achievements in a check', async () => {
    await AchievementService.checkAndAwardAchievements('me', 'harvest_plant', {});
    expect(xp().getFullList).toHaveBeenCalledTimes(1);
    expect(achievements().getFullList.mock.calls.length).toBeLessThanOrEqual(1);
  });

  it('counts correctly no matter how many rows other users have', async () => {
    // Before: a global perPage=200 fetch filtered in JS, so counts broke once
    // the whole app passed 200 rows.
    xp().getFullList.mockResolvedValue(
      Array.from({ length: 25 }, (_, i) => ({ id: `t${i}`, user: 'me', action_type: 'harvest_plant', context_data: {} }))
    );

    const result = await AchievementService.checkAndAwardAchievements('me', 'harvest_plant', {});

    expect(result.unlocked).toEqual(expect.arrayContaining(['first_harvest', 'harvest_25_plants']));
    expect(achievements().create).toHaveBeenCalledTimes(2);
    expect(fwfApi).toHaveBeenCalledWith('xp', expect.objectContaining({ actionType: 'achievement_unlock' }));
  });

  it('does not unlock an achievement twice', async () => {
    xp().getFullList.mockResolvedValue([{ id: 't1', user: 'me', action_type: 'harvest_plant', context_data: {} }]);
    achievements().getFullList.mockResolvedValue([{ id: 'u1', user: 'me', achievement_id: 'first_harvest' }]);

    const result = await AchievementService.checkAndAwardAchievements('me', 'harvest_plant', {});

    expect(result.unlocked).not.toContain('first_harvest');
    expect(achievements().create).not.toHaveBeenCalled();
  });
});
