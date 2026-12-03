import * as Contacts from "expo-contacts";
import { parsePhoneNumberFromString, CountryCode } from "libphonenumber-js";
import { pb, getSelfieUrls, fwfApi } from "../utils/pocketbase";
import { WeatherService } from "./weatherService";

export interface Contact {
    contact_phone: string;
    contact_name: string;
}

export interface Friend {
    id: string;
    phone_number: string;
    full_name?: string;
    weather_temp: number;
    weather_condition: string;
    weather_icon: string;
    weather_updated_at: string;
    latitude: number;
    longitude: number;
    selfie_urls: any;
    points: number;
    current_level: number;
    total_xp: number;
    contact_name: string;
    city_name: string;
}

export class ContactsService {
    /**
     * Refresh contacts from device and save to database
     */
    static async refreshContacts(): Promise<{ success: boolean; contactCount: number; error?: string }> {
        try {
            const user = pb.authStore.model;
            if (!user) {
                return { success: false, contactCount: 0, error: "Could not get user info." };
            }

            // Country code for normalizing local numbers (default to 'US')
            const userCountryCode = ((user as any).country_code || "US") as CountryCode;

            // Get contacts from device
            let contacts;
            try {
                const contactsResult = await Contacts.getContactsAsync({
                    fields: [
                        Contacts.Fields.PhoneNumbers,
                        Contacts.Fields.Name,
                    ],
                });
                contacts = contactsResult.data;
            } catch (contactsError) {
                return {
                    success: false,
                    contactCount: 0,
                    error: "Could not access contacts. Please check your permissions."
                };
            }

            if (!contacts || contacts.length === 0) {
                return { success: false, contactCount: 0, error: "No contacts found on your device." };
            }

            // Process contacts and normalize phone numbers
            const rows = this.processContacts(contacts, userCountryCode);
            console.log(`Processing ${rows.length} valid phone numbers from ${contacts.length} contacts`);

            // Save to database (one request; the server replaces the list atomically)
            const saveResult = await this.saveContactsToDatabase(rows, contacts.length);
            if (!saveResult.success) {
                return { success: false, contactCount: 0, error: saveResult.error };
            }

            return { success: true, contactCount: contacts.length };
        } catch (error) {
            return {
                success: false,
                contactCount: 0,
                error: "Failed to refresh contacts. Please try again."
            };
        }
    }

    /**
     * Process contacts and normalize phone numbers to E.164 format
     */
    private static processContacts(contacts: any[], userCountryCode: CountryCode): Contact[] {
        const rows: Contact[] = [];

        contacts.forEach((contact) => {
            (contact.phoneNumbers || []).forEach((pn: any) => {
                if (pn.number) {
                    // Normalize to E.164 using libphonenumber-js
                    let e164 = null;
                    try {
                        const phoneNumber = parsePhoneNumberFromString(
                            pn.number,
                            userCountryCode
                        );
                        if (phoneNumber && phoneNumber.isValid()) {
                            e164 = phoneNumber.number; // E.164 format
                        }
                    } catch (e) {
                        // Ignore invalid numbers
                    }
                    if (e164) {
                        rows.push({
                            contact_phone: e164,
                            contact_name: contact.name,
                        });
                    }
                }
            });
        });

        return rows;
    }

    /**
     * Replace the user's saved contacts on the server in one request.
     */
    private static async saveContactsToDatabase(contacts: Contact[], deviceCount: number): Promise<{ success: boolean; error?: string }> {
        try {
            await fwfApi("contacts", {
                contacts: contacts.map((c) => ({ phone: c.contact_phone, name: c.contact_name })),
                deviceCount,
            });
            return { success: true };
        } catch (dbError) {
            console.error("[Contacts] Error saving contacts:", dbError);
            return {
                success: false,
                error: "Failed to save contacts. Please check your internet connection and try again."
            };
        }
    }

    /**
     * Fetch the user's friends: saved contacts who are also on the app.
     *
     * One request. Each friend's weather comes from their own user record, which
     * their app (and the server's weather cron) keeps current, so there's no
     * per-friend weather or city lookup here.
     */
    static async fetchFriends(): Promise<Friend[]> {
        const response = await fwfApi<{ collectionId: string; friends: any[] }>("friends");
        const collectionId = response.collectionId;

        const friends: Friend[] = (response.friends || []).map((f) => ({
            ...f,
            selfie_urls: getSelfieUrls({ ...f, collectionId, collectionName: "users" }),
            contact_name: f.contact_name || f.full_name || "Unknown",
            city_name: f.city_name || "",
        }));

        // Friends whose app hasn't saved a city yet: look it up from the shared
        // city cache, in parallel.
        await Promise.all(
            friends
                .filter((f) => !f.city_name && f.latitude && f.longitude)
                .map(async (f) => {
                    try {
                        const cached = await WeatherService.getCachedCityFromCoords(f.latitude, f.longitude);
                        f.city_name = cached.success && cached.city ? cached.city : "Unknown";
                    } catch {
                        f.city_name = "Unknown";
                    }
                })
        );

        return friends.map((f) => ({ ...f, city_name: f.city_name || "Unknown" }));
    }
}
