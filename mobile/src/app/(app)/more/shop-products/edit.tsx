import { useState } from "react";
import { Alert, ScrollView, View } from "react-native";
import { Text } from "@/components/text";
import { useLocalSearchParams, useRouter } from "expo-router";
import * as ImagePicker from "expo-image-picker";
import { minorToMajorInput, parseMajorToMinor } from "@fitcrm/shared/domain/money";
import { SHOP_CATEGORIES, SHOP_CATEGORY_LABELS, type ShopCategory } from "@fitcrm/shared/domain/shop";
import { shopProductSchema } from "@fitcrm/shared/validation/shop";
import { ProductPhoto } from "@/components/shop/shop-ui";
import { BandTail } from "@/components/band-header";
import { FormCard } from "@/components/blocks";
import { BrandSwitch, Button, Card, ChipGroup, FormError, Skeleton, TextField } from "@/components/ui";
import { useSession } from "@/hooks/use-session";
import { errorMessage, fieldErrorsOf } from "@/lib/errors";
import { type StaffShopProduct, useArchiveProduct, useProductPhoto, useSaveProduct, useStaffShopProducts } from "@/lib/staff-queries";

/** Add or edit a product. The photo can be added once the product is saved. */
export default function EditProductScreen() {
  const { productId } = useLocalSearchParams<{ productId?: string }>();
  const products = useStaffShopProducts();
  const existing = productId ? products.data?.products.find((p) => p.id === productId) : undefined;
  if (productId && !existing) {
    return (
      <View className="flex-1 bg-zinc-100">
        <BandTail />
        <View className="gap-3 p-4">{products.isPending ? <Skeleton className="h-40 w-full rounded-[18px]" /> : <FormError message={products.error ? errorMessage(products.error) : "This product was removed."} />}</View>
      </View>
    );
  }
  return <ProductForm key={existing?.id ?? "new"} productId={productId ?? null} existing={existing} />;
}

function ProductForm({ productId, existing }: { productId: string | null; existing: StaffShopProduct | undefined }) {
  const router = useRouter();
  const { gym } = useSession();
  const save = useSaveProduct();
  const archive = useArchiveProduct();
  const photo = useProductPhoto();

  const [name, setName] = useState(existing?.name ?? "");
  const [category, setCategory] = useState<ShopCategory>(existing?.category ?? "SUPPLEMENTS");
  const [price, setPrice] = useState(existing ? minorToMajorInput(existing.priceMinor) : "");
  const [options, setOptions] = useState(existing?.options.join(", ") ?? "");
  const [description, setDescription] = useState(existing?.description ?? "");
  const [inStock, setInStock] = useState(existing?.inStock ?? true);
  const [isVisible, setIsVisible] = useState(existing?.isVisible ?? true);
  const [localError, setLocalError] = useState<string | null>(null);

  const errors = fieldErrorsOf(save.error);

  const onSave = () => {
    setLocalError(null);
    const priceMinor = parseMajorToMinor(price);
    const parsed = shopProductSchema.safeParse({
      name,
      category,
      priceMinor: priceMinor ?? 0,
      options: options.split(",").map((o) => o.trim()).filter(Boolean),
      description,
      inStock,
      isVisible,
    });
    if (!parsed.success) return setLocalError(parsed.error.issues[0]?.message ?? "Check the details");
    save.mutate(
      { productId, body: parsed.data },
      { onSuccess: (r) => (productId ? router.back() : router.replace({ pathname: "/more/shop-products/edit", params: { productId: r.id } })) },
    );
  };

  const choosePhoto = async (source: "camera" | "library") => {
    if (!productId) return;
    const perm = source === "camera" ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return Alert.alert("Permission needed", source === "camera" ? "Allow camera access to take a product photo." : "Allow photo access to choose a product photo.");
    const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 0.8, exif: false, allowsEditing: true, aspect: [1, 1] };
    const result = source === "camera" ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
    if (result.canceled || !result.assets[0]) return;
    photo.mutate({ productId, uri: result.assets[0].uri });
  };

  const confirmArchive = () =>
    productId &&
    Alert.alert("Remove this product?", "Members won't see it any more. Past orders keep their details.", [
      { text: "Keep", style: "cancel" },
      { text: "Remove", style: "destructive", onPress: () => archive.mutate(productId, { onSuccess: () => router.back() }) },
    ]);

  return (
    <ScrollView className="flex-1 bg-zinc-100" contentContainerClassName="pb-10" keyboardShouldPersistTaps="handled">
      <BandTail />
      <View className="gap-3.5 p-4">
        {existing ? (
          <Card className="flex-row items-center gap-3.5 rounded-[18px]">
            <ProductPhoto product={existing} size="small" />
            <View className="flex-1 gap-2">
              <Button compact label="Take photo" variant="soft" icon="camera-outline" loading={photo.isPending} onPress={() => void choosePhoto("camera")} />
              <Button compact label="Choose photo" variant="soft" icon="image-outline" onPress={() => void choosePhoto("library")} />
            </View>
          </Card>
        ) : (
          <Text className="text-sm text-zinc-600">You can add a photo after saving.</Text>
        )}
        {photo.error ? <FormError message={errorMessage(photo.error)} /> : null}

        <FormCard icon="pricetag" topic="shop" title="Details">
          <TextField label="Name" value={name} onChangeText={setName} maxLength={80} error={errors.name} />
          <ChipGroup label="Category" options={SHOP_CATEGORIES.map((c) => ({ value: c, label: SHOP_CATEGORY_LABELS[c] }))} value={category} onChange={setCategory} />
          <TextField label={`Price (${gym?.currency ?? "INR"}, tax included)`} value={price} onChangeText={setPrice} keyboardType="decimal-pad" error={errors.priceMinor} />
          <TextField label="Flavours or sizes (optional)" hint="Separate with commas, e.g. Chocolate, Vanilla" value={options} onChangeText={setOptions} error={errors.options} />
          <TextField label="Description (optional)" value={description} onChangeText={setDescription} maxLength={500} multiline error={errors.description} />
        </FormCard>
        <Card className="gap-1.5 rounded-[18px] p-3">
          <View className="flex-row items-center justify-between rounded-xl bg-zinc-100 py-1 pl-3 pr-1.5">
            <Text className="text-[15px] font-medium text-zinc-900">In stock</Text>
            <BrandSwitch accessibilityLabel="In stock" value={inStock} onValueChange={setInStock} />
          </View>
          <View className="flex-row items-center justify-between rounded-xl bg-zinc-100 py-1 pl-3 pr-1.5">
            <Text className="text-[15px] font-medium text-zinc-900">Visible to members</Text>
            <BrandSwitch accessibilityLabel="Visible to members" value={isVisible} onValueChange={setIsVisible} />
          </View>
        </Card>

        <FormError message={localError ?? (save.error ? errorMessage(save.error) : null)} />
        <Button label="Save product" loading={save.isPending} onPress={onSave} disabled={!gym?.access.writable} />
        {productId ? <Button label="Remove product" variant="danger" loading={archive.isPending} onPress={confirmArchive} /> : null}
        {archive.error ? <FormError message={errorMessage(archive.error)} /> : null}
      </View>
    </ScrollView>
  );
}
