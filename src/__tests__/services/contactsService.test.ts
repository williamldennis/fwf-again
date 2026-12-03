import * as Contacts from 'expo-contacts';
import { ContactsService } from '../../services/contactsService';
import { pb, fwfApi } from '../../utils/pocketbase';

describe('ContactsService', () => {
  it('loads friends in one request with selfie URLs and a city fallback', async () => {
    (fwfApi as jest.Mock).mockResolvedValue({
      collectionId: '_pb_users_auth_',
      friends: [
        { id: 'bob', full_name: 'Bob', contact_name: 'Bobby', city_name: 'Brooklyn', selfie_rainy: 'r.jpg' },
        { id: 'cat', full_name: 'Cat', contact_name: '', city_name: '' },
      ],
    });

    const friends = await ContactsService.fetchFriends();

    expect(fwfApi).toHaveBeenCalledTimes(1);
    expect(fwfApi).toHaveBeenCalledWith('friends');
    expect(friends[0]).toMatchObject({ contact_name: 'Bobby', city_name: 'Brooklyn' });
    expect(friends[0].selfie_urls.rainy).toContain('/bob/r.jpg');
    expect(friends[1]).toMatchObject({ contact_name: 'Cat', city_name: 'Unknown' });
  });

  it('uploads normalized contacts in one request', async () => {
    (pb.authStore as any).model = { id: 'me', country_code: 'US' } as any;
    (Contacts.getContactsAsync as jest.Mock) = jest.fn().mockResolvedValue({
      data: [
        { name: 'Bob', phoneNumbers: [{ number: '(555) 000-0002' }] },
        { name: 'No Number', phoneNumbers: [] },
      ],
    });

    const result = await ContactsService.refreshContacts();

    expect(result.success).toBe(true);
    expect(fwfApi).toHaveBeenCalledTimes(1);
    const [route, body] = (fwfApi as jest.Mock).mock.calls[0];
    expect(route).toBe('contacts');
    expect(body.deviceCount).toBe(2);
    expect(body.contacts).toEqual([{ phone: '+1234567890', name: 'Bob' }]);
  });

  it('reports a failed upload', async () => {
    (pb.authStore as any).model = { id: 'me' } as any;
    (Contacts.getContactsAsync as jest.Mock) = jest.fn().mockResolvedValue({
      data: [{ name: 'Bob', phoneNumbers: [{ number: '555' }] }],
    });
    (fwfApi as jest.Mock).mockRejectedValue(new Error('offline'));

    const result = await ContactsService.refreshContacts();

    expect(result.success).toBe(false);
    expect(result.error).toMatch(/internet/i);
  });
});
