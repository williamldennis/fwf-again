import { pb, fwfApi } from "../utils/pocketbase";

export class GardenService {
    static async fetchAvailablePlants() {
        const plants = await pb.collection("plants").getFullList({
            sort: "name",
        });
        return plants || [];
    }

    static async fetchPlantedPlants(friendId: string) {
        const plants = await pb.collection("planted_plants").getFullList({
            filter: pb.filter("garden_owner = {:owner} && harvested_at = null", { owner: friendId }),
            expand: "plant",
            sort: "-planted_at",
        });
        return plants || [];
    }

    static async fetchAllPlantedPlantsBatch(userIds: string[]) {
        if (userIds.length === 0) return {};

        // Build filter for multiple user IDs
        const params: Record<string, string> = {};
        const idFilters = userIds
            .map((id, i) => {
                params[`id${i}`] = id;
                return `garden_owner = {:id${i}}`;
            })
            .join(" || ");
        const filter = pb.filter(`(${idFilters}) && harvested_at = null`, params);

        const allPlants = await pb.collection("planted_plants").getFullList({
            filter,
            expand: "plant",
            sort: "-planted_at",
        });

        const plantsByUser: Record<string, any[]> = {};
        allPlants?.forEach((plant) => {
            const gardenOwnerId = plant.garden_owner;
            if (!plantsByUser[gardenOwnerId]) plantsByUser[gardenOwnerId] = [];
            plantsByUser[gardenOwnerId].push(plant);
        });
        return plantsByUser;
    }

    /**
     * Growth is credited on the server now (pb_hooks/fwf_garden.pb.js): it
     * accumulates at each garden owner's weather and marks plants mature.
     * Kept as a no-op so older call sites keep working.
     */
    static async updatePlantGrowth() {
        return;
    }

    /**
     * Plant a seed (free). The server checks the plant is unlocked at the
     * planter's level and the pot exists and is empty, plants it and logs the
     * activity in one transaction. Returns the new planted plant with its
     * plant expanded for display.
     */
    static async plantSeed({ friendId, slotIdx, plantId, availablePlants }: {
        friendId: string;
        slotIdx: number;
        plantId: string;
        userId?: string;
        availablePlants: any[];
    }) {
        try {
            const result = await fwfApi<{ plantedPlant: any }>("plant", {
                gardenOwnerId: friendId,
                slot: slotIdx,
                plantId,
            });
            return {
                plantedPlant: {
                    ...result.plantedPlant,
                    expand: {
                        plant: availablePlants.find((p: any) => p.id === plantId),
                    },
                },
            };
        } catch (err: any) {
            // Surface the server's message ("This pot is already occupied.", etc.)
            throw new Error(err?.response?.message || err?.message || "Failed to plant seed");
        }
    }

    /**
     * Harvest a plant. The server confirms it's ready and not already
     * harvested, awards the XP (20 + the plant's value) and logs the activity
     * in one transaction.
     */
    static async harvestPlant(plantedPlantId: string) {
        try {
            return await fwfApi<{
                harvestXP: number;
                xp: { success: boolean; newTotalXP: number; newLevel: number; leveledUp: boolean };
                plantName: string;
            }>("harvest", {
                plantedPlantId,
            });
        } catch (err: any) {
            throw new Error(err?.response?.message || err?.message || "Failed to harvest");
        }
    }

}
