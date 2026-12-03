import { renderHook, act, waitFor } from '@testing-library/react-native';
import { useGardenData } from '../../hooks/useGardenData';
import { pb } from '../../utils/pocketbase';

const planted = () => pb.collection('planted_plants') as any;

describe('useGardenData', () => {
  beforeEach(() => {
    planted().getFullList.mockResolvedValue([
      { id: 'p1', garden_owner: 'me', expand: { plant: { id: 'rose' } } },
      { id: 'p2', garden_owner: 'bob' },
    ]);
  });

  it('loads all gardens in one request', async () => {
    const { result } = renderHook(() => useGardenData('me', [{ id: 'bob' }]));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(planted().getFullList).toHaveBeenCalledTimes(1);
    expect(result.current.plantedPlants.me).toHaveLength(1);
    expect(result.current.plantedPlants.bob).toHaveLength(1);
  });

  it("doesn't refetch when friends' details change, only when the set of friends does", async () => {
    const { result, rerender } = renderHook((props: { friends: any[] }) => useGardenData('me', props.friends), {
      initialProps: { friends: [{ id: 'bob', weather_condition: 'Rain' }] as any[] },
    });
    await waitFor(() => expect(result.current.loading).toBe(false));

    rerender({ friends: [{ id: 'bob', weather_condition: 'Clear' }] }); // same friend, new weather
    await act(async () => {});
    expect(planted().getFullList).toHaveBeenCalledTimes(1);

    rerender({ friends: [{ id: 'bob' }, { id: 'cat' }] }); // new friend
    await waitFor(() => expect(planted().getFullList).toHaveBeenCalledTimes(2));
  });

  it('updates the screen locally after planting and harvesting', async () => {
    const { result } = renderHook(() => useGardenData('me', []));
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => result.current.upsertPlant('me', { id: 'p9', garden_owner: 'me' }));
    expect(result.current.plantedPlants.me.map((p: any) => p.id)).toEqual(['p9', 'p1']);

    // An update without the expanded plant keeps the one we already have
    act(() => result.current.upsertPlant('me', { id: 'p1', garden_owner: 'me', growth_hours: 3 }));
    const p1 = result.current.plantedPlants.me.find((p: any) => p.id === 'p1');
    expect(p1.growth_hours).toBe(3);
    expect(p1.expand.plant.id).toBe('rose');

    act(() => result.current.removePlant('me', 'p9'));
    expect(result.current.plantedPlants.me.map((p: any) => p.id)).toEqual(['p1']);
    expect(planted().getFullList).toHaveBeenCalledTimes(1);
  });
});
