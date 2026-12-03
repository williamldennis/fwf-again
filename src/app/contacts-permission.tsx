import { useState } from 'react';
import { View, Text, Button, Alert, Image, TouchableOpacity, StyleSheet } from 'react-native';
import { router } from 'expo-router';
import * as Contacts from 'expo-contacts';
import { pb } from '../utils/pocketbase';
import { ContactsService } from '../services/contactsService';
// Resolved by Metro to contacts@3x.png
// eslint-disable-next-line import/no-unresolved
import contactsImg from '../../assets/images/contacts.png';

export default function ContactsPermission() {
    const [loading, setLoading] = useState(false);
    const [progress, setProgress] = useState(0);

    const handleApprove = async () => {
        setLoading(true);
        setProgress(0);
        const { status } = await Contacts.requestPermissionsAsync();
        if (status === 'granted') {
            const user = pb.authStore.model;
            if (!user) {
                Alert.alert('Could not get user info.');
                setLoading(false);
                return;
            }

            // Normalizes numbers and uploads them in a single request.
            setProgress(30);
            const result = await ContactsService.refreshContacts();
            if (!result.success) {
                console.warn('[Contacts] Upload issue:', result.error);
            }
            setProgress(100);

            // Mark contacts approved
            await pb.collection('users').update(user.id, {
                contacts_approved: true,
            });

            router.replace('/location-permission');
        } else {
            Alert.alert('Permission denied', 'You need to allow contacts access to continue.');
        }
        setLoading(false);
    };

    return (
        <View style={styles.container}>
            <Image source={contactsImg} style={styles.emojiImg} resizeMode="contain" />
            <Text style={styles.label}>Access your contacts</Text>
            <Text style={styles.subtext}>This is how we connect you with friends.</Text>
            <TouchableOpacity
                style={[styles.button, loading && { opacity: 0.2 }]}
                onPress={handleApprove}
                disabled={loading}
                activeOpacity={0.8}
            >
                <Text style={styles.buttonText}>{loading ? `Uploading... ${progress}%` : 'Approve'}</Text>
            </TouchableOpacity>
        </View>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        padding: 16,
        backgroundColor: '#F3F6FB',
    },
    emojiImg: {
        width: 200,
        height: 200,
        marginBottom: 12,
    },
    label: {
        fontSize: 22,
        fontWeight: '600',
        marginBottom: 8,
        color: '#222',
    },
    subtext: {
        fontSize: 15,
        color: '#555',
        marginBottom: 16,
        textAlign: 'center',
    },
    button: {
        backgroundColor: '#007AFF',
        borderRadius: 24,
        paddingVertical: 14,
        alignItems: 'center',
        width: '100%',
        maxWidth: 340,
        shadowColor: '#007AFF',
        shadowOpacity: 0.12,
        shadowRadius: 8,
        shadowOffset: { width: 0, height: 2 },
        marginBottom: 24,
    },
    buttonText: {
        color: '#fff',
        fontSize: 18,
        fontWeight: 'bold',
    },
});
