import { XPService } from '../../services/xpService';
import { pb, fwfApi } from '../../utils/pocketbase';

describe('XPService', () => {
  describe('levels', () => {
    it.each([
      [0, 1],
      [99, 1],
      [100, 2],
      [249, 2],
      [250, 3],
      [104700, 50],
      [999999, 50],
      [-5, 1],
    ])('%i XP is level %i', (xp, level) => {
      expect(XPService.calculateLevelFromXP(xp)).toBe(level);
    });

    it('XP to next level', () => {
      expect(XPService.calculateXPToNextLevel(1)).toBe(100);
      expect(XPService.calculateXPToNextLevel(2)).toBe(150);
      expect(XPService.calculateXPToNextLevel(50)).toBe(0);
    });
  });

  describe('awardXP', () => {
    it('awards through the atomic server route', async () => {
      (fwfApi as jest.Mock).mockResolvedValue({ success: true, newTotalXP: 110, newLevel: 2, leveledUp: true });
      const result = await XPService.awardXP('me', 10, 'plant_seed', 'Planted Rose', { plant_id: 'rose' });
      expect(fwfApi).toHaveBeenCalledWith('xp', {
        amount: 10,
        actionType: 'plant_seed',
        description: 'Planted Rose',
        context: { plant_id: 'rose' },
      });
      expect(result.leveledUp).toBe(true);
    });

    it('rejects invalid awards without a request', async () => {
      expect((await XPService.awardXP('me', 0, 'x', 'y')).success).toBe(false);
      expect((await XPService.awardXP('', 5, 'x', 'y')).success).toBe(false);
      expect(fwfApi).not.toHaveBeenCalled();
    });

    it('returns a failure instead of throwing when the request fails', async () => {
      (fwfApi as jest.Mock).mockRejectedValue(new Error('offline'));
      expect(await XPService.awardXP('me', 5, 'x', 'y')).toEqual({ success: false, error: 'offline' });
    });
  });

  describe('daily XP', () => {
    it("sends the user's local date so the server allows one per local day", async () => {
      (fwfApi as jest.Mock).mockResolvedValue({ success: true });
      await XPService.awardDailyXP('me');
      const [, body] = (fwfApi as jest.Mock).mock.calls[0];
      expect(body.actionType).toBe('daily_use');
      expect(body.amount).toBe(5);
      expect(body.localDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(body.context.date).toBe(body.localDate);
    });

    it('checks eligibility with one row, filtered on the server', async () => {
      const xp = pb.collection('xp_transactions') as any;
      xp.getList.mockResolvedValue({ items: [] });
      expect(await XPService.canReceiveDailyXP('me')).toBe(true);
      const [page, perPage, options] = xp.getList.mock.calls[0];
      expect([page, perPage]).toEqual([1, 1]);
      expect(options.filter).toContain("user = 'me' && action_type = 'daily_use' && created >= ");

      xp.getList.mockResolvedValue({ items: [{ id: 't1' }] });
      expect(await XPService.canReceiveDailyXP('me')).toBe(false);
    });
  });

  it('first XP load uses the signed-in user already on the device', async () => {
    (pb.authStore as any).model = { id: 'me', total_xp: 260, current_level: 3, xp_to_next_level: 200 } as any;
    const users = pb.collection('users') as any;
    const summary = await XPService.getUserXP('me', { useCached: true });
    expect(users.getOne).not.toHaveBeenCalled();
    expect(summary?.current_level).toBe(3);
  });
});
