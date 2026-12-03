import { useState } from "react";
import {
    View,
    Text,
    Alert,
    ActivityIndicator,
    TouchableOpacity,
    Image,
} from "react-native";
import { router } from "expo-router";
import { approveLocation } from "../services/locationOnboarding";
import locationImg from "../../assets/images/location.png";

export default function LocationPermission() {
    const [loading, setLoading] = useState(false);

    const handleApprove = async () => {
        setLoading(true);
        const result = await approveLocation();
        setLoading(false);
        if (result.ok) {
            router.replace("/selfie");
        } else {
            Alert.alert(result.title, result.message);
        }
    };

    return (
        <View
            style={{
                flex: 1,
                justifyContent: "center",
                alignItems: "center",
                backgroundColor: "#F3F6FB",
                padding: 24,
            }}
        >
            <Image
                source={locationImg}
                style={{ width: 200, height: 200, marginBottom: 12 }}
                resizeMode="contain"
            />
            <Text
                style={{
                    fontSize: 22,
                    fontWeight: "600",
                    textAlign: "center",
                    marginBottom: 16,
                    color: "#222",
                }}
            >
                We need access to your location
            </Text>
            <Text
                style={{
                    fontSize: 16,
                    textAlign: "center",
                    color: "#555",
                    marginBottom: 32,
                }}
            >
                This shows your local weather. Choose “Always” next if you want your garden to follow your weather when you travel. It&apos;s optional.
            </Text>
            <TouchableOpacity
                onPress={handleApprove}
                disabled={loading}
                style={{
                    backgroundColor: "#007AFF",
                    borderRadius: 24,
                    paddingVertical: 14,
                    paddingHorizontal: 48,
                    alignItems: "center",
                    width: "100%",
                    maxWidth: 320,
                    shadowColor: "#007AFF",
                    shadowOpacity: 0.15,
                    shadowRadius: 8,
                    shadowOffset: { width: 0, height: 2 },
                }}
            >
                {loading ? (
                    <ActivityIndicator color="#fff" />
                ) : (
                    <Text
                        style={{
                            color: "#fff",
                            fontSize: 18,
                            fontWeight: "bold",
                        }}
                    >
                        Allow Location
                    </Text>
                )}
            </TouchableOpacity>
        </View>
    );
}
