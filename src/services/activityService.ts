import { pb } from "../utils/pocketbase";
import { subscribeToRecords } from "./realtime";
import { parsePocketBaseDate } from "../utils/time";

export interface GardenActivity {
  id: string;
  garden_owner: string;
  actor: string;
  activity_type: 'planted' | 'harvested';
  plant: string;
  planted_plant?: string;
  plant_name: string;
  actor_name: string;
  garden_owner_name?: string;
  garden_owner_selfie?: string;  // URL to garden owner's selfie photo
  created: string;  // Timestamp from PocketBase
}

export interface ActivityLogResponse {
  success: boolean;
  activities?: GardenActivity[];
  error?: string;
  hasMore?: boolean;
}


/**
 * A garden_activities record (with garden_owner expanded) -> what the log
 * shows. Used for both the paged list and live updates so they look the same.
 */
export function toGardenActivity(item: any): GardenActivity {
  const owner = item.expand?.garden_owner;
  const selfieField = owner && (owner.selfie_sunny || owner.selfie_cloudy || owner.selfie_rainy || owner.selfie_snowy || owner.selfie_thunderstorm);
  return {
    id: item.id,
    garden_owner: item.garden_owner,
    actor: item.actor,
    activity_type: item.activity_type,
    plant: item.plant,
    planted_plant: item.planted_plant,
    plant_name: item.plant_name,
    actor_name: item.actor_name,
    garden_owner_name: owner?.full_name || undefined,
    garden_owner_selfie: selfieField ? pb.files.getURL(owner, selfieField) : undefined,
    created: item.created,
  };
}

/** Newest first, no repeats (live updates and paging can overlap). */
export function mergeActivities(...lists: GardenActivity[][]): GardenActivity[] {
  const seen = new Set<string>();
  const merged: GardenActivity[] = [];
  for (const list of lists) {
    for (const a of list) {
      if (!a?.id || seen.has(a.id)) continue;
      seen.add(a.id);
      merged.push(a);
    }
  }
  return merged.sort((a, b) => (parsePocketBaseDate(b.created) ?? 0) - (parsePocketBaseDate(a.created) ?? 0));
}

/** Something a friend did in your garden (what the red dot is for). */
export function isFromSomeoneElse(activity: GardenActivity, userId: string): boolean {
  return activity.garden_owner === userId && activity.actor !== userId;
}

export class ActivityService {
  /**
   * When someone else last did something in this user's garden (one row,
   * filtered and sorted on the server), or null.
   */
  static async getLatestActivityTimestamp(gardenOwnerId: string): Promise<string | null> {
    try {
      const result = await pb.collection('garden_activities').getList(1, 1, {
        filter: pb.filter('garden_owner = {:owner} && actor != {:owner}', { owner: gardenOwnerId }),
        sort: '-created',
        fields: 'id,created',
        skipTotal: true,
      });
      return result.items.length > 0 ? result.items[0].created : null;
    } catch (error: any) {
      console.warn('[ActivityService] Could not fetch latest activity:', error?.message);
      return null;
    }
  }

  /**
   * Remember that the user has seen their activity up to `newestSeen`.
   */
  static async setLastCheckedActivityAt(userId: string, newestSeen?: string | null): Promise<void> {
    // Prefer the newest activity's server timestamp: comparing the server's
    // `created` against the phone's clock made the red dot miss activity when
    // the phone ran fast.
    const seenMs = parsePocketBaseDate(newestSeen);
    const value = seenMs !== null ? new Date(seenMs).toISOString() : new Date().toISOString();
    try {
      await pb.collection('users').update(userId, { last_checked_activity_at: value });
    } catch (error) {
      console.warn('[ActivityService] Could not save last checked time:', error);
    }
  }

  /**
   * True when someone else did something in this user's garden after they
   * last opened the log.
   */
  static async hasUnseenActivity(userId: string, lastCheckedAt: string | null | undefined): Promise<boolean> {
    const latest = parsePocketBaseDate(await this.getLatestActivityTimestamp(userId));
    if (latest === null) return false;
    const lastChecked = parsePocketBaseDate(lastCheckedAt);
    return lastChecked === null || latest > lastChecked;
  }

  /**
   * Get activities for a user's garden with pagination
   */
  static async getGardenActivities(
    gardenOwnerId: string,
    page: number = 0,
    limit: number = 25
  ): Promise<ActivityLogResponse> {
    try {
      console.log(`[ActivityService] Fetching activities for garden:`, {
        gardenOwnerId,
        page,
        limit,
      });

      // One request: this user's activity (in their garden or by them),
      // newest first, paged on the server, with each garden owner expanded
      // for their name and selfie.
      const result = await pb.collection('garden_activities').getList(page + 1, limit, {
        filter: pb.filter('garden_owner = {:id} || actor = {:id}', { id: gardenOwnerId }),
        sort: '-created',
        expand: 'garden_owner',
      });

      if (result.items.length === 0) {
        return {
          success: true,
          activities: [],
          hasMore: false,
        };
      }

      const activities: GardenActivity[] = result.items.map(toGardenActivity);

      const hasMore = result.totalPages > (page + 1);

      console.log(`[ActivityService] Fetched ${activities.length} activities, hasMore: ${hasMore}`);

      return {
        success: true,
        activities,
        hasMore,
      };
    } catch (error) {
      console.error('[ActivityService] Exception fetching activities:', error);
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }

  /**
   * Live activity for a user's garden (and things they did), filtered on the
   * server. Each caller gets its own subscription; call the returned
   * unsubscribe() to remove only that one.
   */
  static subscribeToActivities(
    gardenOwnerId: string,
    onActivity: (activity: GardenActivity) => void
  ) {
    const unsubscribe = subscribeToRecords<any>(
      'garden_activities',
      pb.filter('garden_owner = {:id} || actor = {:id}', { id: gardenOwnerId }),
      (action, record) => {
        if (action !== 'create') return;
        onActivity(toGardenActivity(record));
      },
      { expand: 'garden_owner' }
    );
    return { unsubscribe };
  }

}
