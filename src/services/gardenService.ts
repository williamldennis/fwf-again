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
     * Plant a seed. The server checks the pot is free, charges the planting
     * cost and logs the activity in one transaction.
     * Returns the new planted plant (with its plant expanded) and the
     * planter's new points total.
     */
    static async plantSeed({ friendId, slotIdx, plantId, availablePlants }: {
        friendId: string;
        slotIdx: number;
        plantId: string;
        userId?: string;
        availablePlants: any[];
    }) {
        try {
            const result = await fwfApi<{ plantedPlant: any; points: number }>("plant", {
                gardenOwnerId: friendId,
                slot: slotIdx,
                plantId,
            });
            return {
                points: result.points,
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
     * harvested, awards the points and logs the activity in one transaction.
     */
    static async harvestPlant(plantedPlantId: string) {
        try {
            return await fwfApi<{ points: number; harvestPoints: number; plantName: string }>("harvest", {
                plantedPlantId,
            });
        } catch (err: any) {
            throw new Error(err?.response?.message || err?.message || "Failed to harvest");
        }
    }

    static async refreshUserPoints(userId: string) {
        try {
            const profile = await pb.collection("users").getOne(userId);
            return profile?.points || 0;
        } catch (error) {
            return 0;
        }
    }
}
