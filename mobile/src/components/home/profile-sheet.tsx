import { Alert, Linking, Modal, Pressable, View } from "react-native";
import { Text } from "@/components/text";
import * as ImagePicker from "expo-image-picker";
import Ionicons from "@expo/vector-icons/Ionicons";
import { GENDER_LABELS, GENDERS, type Gender } from "@fitcrm/shared/domain/gender";
import { Button } from "@/components/ui";
import { useBrand } from "@/hooks/use-brand";
import { errorMessage } from "@/lib/errors";
import { useSetGender, useUploadProfilePhoto } from "@/lib/member-queries";

/**
 * Opened from the + on the member card: take or choose a profile photo (square, location data
 * removed by the server), and say your gender, which picks the default picture when there's no photo.
 */
export function ProfileSheet({ open, gender, onClose }: { open: boolean; gender: Gender | null; onClose: () => void }) {
  const { brand, onBrand } = useBrand();
  const upload = useUploadProfilePhoto();
  const setGender = useSetGender();

  const pick = async (source: "camera" | "library") => {
    const perm = source === "camera" ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert("Permission needed", `Allow access to your ${source === "camera" ? "camera" : "photos"} in Settings to set a profile photo.`, [
        { text: "Not now", style: "cancel" },
        { text: "Open Settings", onPress: () => void Linking.openSettings() },
      ]);
      return;
    }
    const options: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 0.8, exif: false, allowsEditing: true, aspect: [1, 1] };
    const result = source === "camera" ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
    if (result.canceled || !result.assets[0]) return;
    upload.mutate(result.assets[0].uri, {
      onSuccess: onClose,
      onError: (e) => Alert.alert("That photo didn't upload", errorMessage(e)),
    });
  };

  const choose = (g: Gender) =>
    setGender.mutate(g === gender ? null : g, { onError: (e) => Alert.alert("That didn't save", errorMessage(e)) });

  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable accessibilityLabel="Close" onPress={onClose} className="flex-1 bg-zinc-900/55" />
      <View className="gap-4 rounded-t-[28px] bg-white p-5 pb-10">
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" className="-mt-2 mb-1 h-1 w-10 self-center rounded-full bg-zinc-300" />
        <Text accessibilityRole="header" className="text-[21px] font-bold text-zinc-900">
          Profile photo
        </Text>
        <View className="gap-2">
          <Button label="Take photo" variant="secondary" icon="camera-outline" loading={upload.isPending} onPress={() => void pick("camera")} />
          <Button label="Choose from library" variant="secondary" icon="images-outline" disabled={upload.isPending} onPress={() => void pick("library")} />
        </View>
        <View className="gap-2">
          <Text className="text-[15px] font-bold text-zinc-900">I am</Text>
          <Text className="text-sm text-zinc-500">Picks your picture when you haven&apos;t added a photo.</Text>
          <View className="flex-row gap-2">
            {GENDERS.map((g) => {
              const selected = g === gender;
              return (
                <Pressable
                  key={g}
                  accessibilityRole="button"
                  accessibilityLabel={GENDER_LABELS[g]}
                  accessibilityState={{ selected }}
                  onPress={() => choose(g)}
                  style={selected ? { backgroundColor: brand, borderColor: brand } : undefined}
                  className="min-h-11 flex-1 flex-row items-center justify-center gap-1 rounded-full border border-zinc-200 bg-zinc-100 px-3"
                >
                  {selected ? <Ionicons name="checkmark" size={16} color={onBrand} /> : null}
                  <Text style={selected ? { color: onBrand } : undefined} className="text-base font-medium text-zinc-900">
                    {GENDER_LABELS[g]}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
        <Button label="Done" variant="ghost" onPress={onClose} />
      </View>
    </Modal>
  );
}
