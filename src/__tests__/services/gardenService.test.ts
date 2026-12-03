import { GardenService } from '../../services/gardenService';
import { pb, fwfApi } from '../../utils/pocketbase';

const planted = () => pb.collection('planted_plants') as any;

describe('GardenService', () => {
  describe('fetchAllPlantedPlantsBatch', () => {
    it('fetches every garden in one filtered request and groups by owner', async () => {
      planted().getFullList.mockResolvedValue([
        { id: 'p1', garden_owner: 'me' },
        { id: 'p2', garden_owner: 'friend' },
        { id: 'p3', garden_owner: 'me' },
      ]);

      const result = await GardenService.fetchAllPlantedPlantsBatch(['me', 'friend']);

      expect(planted().getFullList).toHaveBeenCalledTimes(1);
      const { filter, expand } = planted().getFullList.mock.calls[0][0];
      expect(filter).toBe("(garden_owner = 'me' || garden_owner = 'friend') && harvested_at = null");
      expect(expand).toBe('plant');
      expect(result.me.map((p: any) => p.id)).toEqual(['p1', 'p3']);
      expect(result.friend.map((p: any) => p.id)).toEqual(['p2']);
    });

    it('makes no request when there are no gardens', async () => {
      expect(await GardenService.fetchAllPlantedPlantsBatch([])).toEqual({});
      expect(planted().getFullList).not.toHaveBeenCalled();
    });

    it('escapes ids in the filter', async () => {
      await GardenService.fetchAllPlantedPlantsBatch(["x' || '1'='1"]);
      const { filter } = planted().getFullList.mock.calls[0][0];
      expect(filter).toContain("garden_owner = 'x\\' || \\'1\\'=\\'1'");
    });
  });

  describe('plantSeed', () => {
    it('plants through the server route and attaches the plant for display', async () => {
      (fwfApi as jest.Mock).mockResolvedValue({ plantedPlant: { id: 'pp1', slot: 2 }, points: 80 });
      const rose = { id: 'rose', name: 'Rose' };

      const result = await GardenService.plantSeed({
        friendId: 'friend',
        slotIdx: 2,
        plantId: 'rose',
        availablePlants: [rose],
      });

      expect(fwfApi).toHaveBeenCalledWith('plant', { gardenOwnerId: 'friend', slot: 2, plantId: 'rose' });
      expect(result.points).toBe(80);
      expect(result.plantedPlant.expand.plant).toBe(rose);
    });

    it("surfaces the server's message", async () => {
      (fwfApi as jest.Mock).mockRejectedValue({ response: { message: 'This pot is already occupied.' } });
      await expect(
        GardenService.plantSeed({ friendId: 'f', slotIdx: 0, plantId: 'p', availablePlants: [] })
      ).rejects.toThrow('This pot is already occupied.');
    });
  });

  describe('harvestPlant', () => {
    it('harvests through the server route', async () => {
      (fwfApi as jest.Mock).mockResolvedValue({ points: 130, harvestPoints: 30, plantName: 'Rose' });
      const result = await GardenService.harvestPlant('pp1');
      expect(fwfApi).toHaveBeenCalledWith('harvest', { plantedPlantId: 'pp1' });
      expect(result).toEqual({ points: 130, harvestPoints: 30, plantName: 'Rose' });
    });

    it("surfaces the server's message", async () => {
      (fwfApi as jest.Mock).mockRejectedValue({ response: { message: "This plant isn't ready to harvest yet." } });
      await expect(GardenService.harvestPlant('pp1')).rejects.toThrow("isn't ready");
    });
  });

  it('no longer recalculates growth on the phone', async () => {
    await GardenService.updatePlantGrowth();
    expect(pb.collection).not.toHaveBeenCalled();
  });
});
