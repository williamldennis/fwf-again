import { useState, useRef, useEffect } from "react";
import {
    View,
    Text,
    Alert,
    StyleSheet,
    Pressable,
    TextInput,
    InteractionManager,
    ActivityIndicator,
    Image,
    KeyboardAvoidingView,
    Platform,
} from "react-native";
import { pb } from "../utils/pocketbase";
import { router } from "expo-router";
import PhoneInput, { PhoneInputProps } from "react-native-phone-number-input";
import type { ComponentType } from "react";
// Resolved by Metro to phone@3x.png
// eslint-disable-next-line import/no-unresolved
import phoneImg from "../../assets/images/phone.png";

// Type assertion to fix the constructor signature issue
const TypedPhoneInput = PhoneInput as unknown as ComponentType<PhoneInputProps>;

export default function PhoneNumberAdd() {
    const [phone, setPhone] = useState("");
    const [formattedPhone, setFormattedPhone] = useState("");
    const [countryCode, setCountryCode] = useState("US");
    const [loading, setLoading] = useState(false);
    const [isValid, setIsValid] = useState(false);
    const phoneInput = useRef<PhoneInput>(null);
    const textInputRef = useRef<TextInput>(null);
    const canContinue = isValid && !loading;

    // Focus after the screen's push animation finishes. autoFocus fires
    // mid-transition, so the keyboard and the layout jump as it settles.
    useEffect(() => {
        const task = InteractionManager.runAfterInteractions(() => {
            textInputRef.current?.focus();
        });
        return () => task.cancel();
    }, []);

    const handleSave = async () => {
        if (!isValid) {
            Alert.alert("Please enter a valid phone number.");
            return;
        }
        setLoading(true);

        const user = pb.authStore.model;
        if (!user) {
            Alert.alert("Could not get user info.");
            setLoading(false);
            return;
        }

        try {
            await pb.collection("users").update(user.id, {
                phone_number: formattedPhone,
                country_code: countryCode,
            });
            router.replace("/name-input");
        } catch (error: any) {
            // The server keeps one account per number (unique index).
            const code = error?.response?.data?.phone_number?.code;
            if (code === "validation_not_unique") {
                Alert.alert(
                    "Number already in use",
                    "This phone number is on another Fair Weather Friends account. Sign in to that account instead, or use a different number."
                );
            } else {
                Alert.alert("Couldn't save your phone number", error?.message || "Please try again.");
            }
        }
        setLoading(false);
    };

    return (
        <KeyboardAvoidingView
            style={{ flex: 1 }}
            behavior={Platform.OS === "ios" ? "padding" : "height"}
            keyboardVerticalOffset={Platform.OS === "ios" ? 0 : 0}
        >
            <View style={styles.container}>
                <Image
                    source={phoneImg}
                    style={styles.emojiImg}
                    resizeMode="contain"
                />
                <Text style={styles.label}>Enter your phone number</Text>
                <Text style={styles.subtext}>
                    {" "}
                    We&apos;ll use this to connect you with friends.
                </Text>
                {/* @ts-ignore - Library has incompatible constructor signature */}
                <PhoneInput
                    ref={phoneInput}
                    defaultCode="US"
                    onChangeCountry={(country: { cca2: string }) =>
                        setCountryCode(country.cca2)
                    }
                    layout="second"
                    onChangeText={setPhone}
                    onChangeFormattedText={(text) => {
                        setFormattedPhone(text);
                        setIsValid(
                            phoneInput.current?.isValidNumber(text) ?? false
                        );
                    }}
                    containerStyle={styles.phoneInputContainer}
                    textContainerStyle={styles.phoneInputTextContainer}
                    textInputProps={{
                        ref: textInputRef,
                        placeholder: "Phone number",
                        keyboardType: "phone-pad",
                    } as any}
                    textInputStyle={{ fontSize: 17, color: "#222" }}
                    codeTextStyle={{ fontSize: 17, color: "#222" }}
                    flagButtonStyle={{ borderRadius: 12 }}
                />
                <Text style={styles.helperText}>
                    {isValid ? "✓ Valid number" : "Enter a valid phone number"}
                </Text>
                <Pressable
                    style={({ pressed }) => [
                        styles.button,
                        !canContinue && styles.buttonDisabled,
                        pressed && canContinue && { opacity: 0.8 },
                    ]}
                    onPress={handleSave}
                    disabled={!canContinue}
                >
                    {loading ? (
                        <ActivityIndicator color="#fff" />
                    ) : (
                        <Text style={styles.buttonText}>Continue</Text>
                    )}
                </Pressable>
            </View>
        </KeyboardAvoidingView>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
        justifyContent: "flex-end",
        alignItems: "center",
        padding: 16,
        backgroundColor: "#F3F6FB",
    },
    emojiImg: {
        width: 200,
        height: 200,
        marginBottom: 12,
    },
    label: {
        fontSize: 22,
        fontWeight: "600",
        marginBottom: 8,
        color: "#222",
    },
    subtext: {
        fontSize: 15,
        color: "#555",
        marginBottom: 16,
        textAlign: "center",
    },
    phoneInputContainer: {
        width: "100%",
        maxWidth: 340,
        borderRadius: 16,
        backgroundColor: "#fff",
        marginBottom: 12,
        borderWidth: 1,
        borderColor: "#ddd",
    },
    phoneInputTextContainer: {
        borderRadius: 16,
        backgroundColor: "#fff",
    },
    helperText: {
        color: "#888",
        fontSize: 13,
        marginBottom: 8,
        textAlign: "center",
    },
    button: {
        backgroundColor: "#007AFF",
        borderRadius: 24,
        paddingVertical: 14,
        alignItems: "center",
        width: "100%",
        maxWidth: 340,
        shadowColor: "#007AFF",
        shadowOpacity: 0.12,
        shadowRadius: 8,
        shadowOffset: { width: 0, height: 2 },
        marginBottom: 24,
    },
    buttonDisabled: {
        backgroundColor: "#A9C9F5",
        shadowOpacity: 0,
    },
    buttonText: {
        color: "#fff",
        fontSize: 18,
        fontWeight: "bold",
    },
});
