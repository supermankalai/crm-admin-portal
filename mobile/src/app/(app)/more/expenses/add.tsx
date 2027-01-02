import { useState } from "react";
import { Alert, Image, ScrollView, View } from "react-native";
import { useRouter } from "expo-router";
import * as ImagePicker from "expo-image-picker";
import { addDays } from "@fitcrm/shared/domain/dates";
import { EXPENSE_METHOD_LABELS, EXPENSE_METHODS, RECEIPT_REQUIRED_OVER_MINOR, type ExpenseMethod } from "@fitcrm/shared/domain/expenses";
import { parseMajorToMinor } from "@fitcrm/shared/domain/money";
import { expenseSchema } from "@fitcrm/shared/validation/expenses";
import { BandTail } from "@/components/band-header";
import { FormCard } from "@/components/blocks";
import { Text } from "@/components/text";
import { Banner, Button, Card, ChipGroup, FormError, Skeleton, TextField } from "@/components/ui";
import { useOnline } from "@/hooks/use-online";
import { useSession } from "@/hooks/use-session";
import { errorMessage, fieldErrorsOf } from "@/lib/errors";
import { useAddExpense, useExpenseForm, type ExpenseForm } from "@/lib/expense-queries";
import { date, wholeMoney } from "@/lib/format";

/** Add expense (Quick actions): amount, category, how it was paid and a photo of the bill. */
export default function AddExpenseScreen() {
  const form = useExpenseForm();
  if (!form.data) {
    return (
      <View className="flex-1 bg-page">
        <BandTail />
        <View className="gap-3 p-4">{form.isPending ? <Skeleton className="h-64 w-full rounded-[18px]" /> : <FormError message={errorMessage(form.error)} />}</View>
      </View>
    );
  }
  return <AddExpense options={form.data} />;
}

function AddExpense({ options: o }: { options: ExpenseForm }) {
  const router = useRouter();
  const { gym } = useSession();
  const online = useOnline();
  const add = useAddExpense();
  const [amount, setAmount] = useState("");
  const [categoryId, setCategoryId] = useState<string | undefined>(undefined);
  const [method, setMethod] = useState<ExpenseMethod>("UPI");
  const [day, setDay] = useState(o.today);
  const [vendor, setVendor] = useState("");
  const [title, setTitle] = useState("");
  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const [allowRepeat, setAllowRepeat] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const minor = parseMajorToMinor(amount.trim());
  const waits = !o.canManage && minor !== null && minor > o.deskLimitMinor;
  const photoNeeded = o.receiptRequired && minor !== null && minor > RECEIPT_REQUIRED_OVER_MINOR;
  const errors = fieldErrorsOf(add.error);
  const repeat = errors.allowRepeat;
  const days = [
    { value: o.today, label: "Today" },
    { value: addDays(o.today, -1), label: "Yesterday" },
    { value: addDays(o.today, -2), label: date(addDays(o.today, -2)) },
  ];

  const choosePhoto = async (source: "camera" | "library") => {
    const perm = source === "camera" ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return Alert.alert("Permission needed", source === "camera" ? "Allow camera access to photograph the bill." : "Allow photo access to choose the bill's photo.");
    const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 0.7, exif: false };
    const result = source === "camera" ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
    if (!result.canceled && result.assets[0]) setPhotoUri(result.assets[0].uri);
  };

  const onSave = () => {
    setLocalError(null);
    if (photoNeeded && !photoUri) return setLocalError("Add a photo of the bill: it's needed over ₹500.");
    const parsed = expenseSchema.safeParse({ amount, spentOn: day, categoryId: categoryId ?? "", vendor, title, method, allowRepeat });
    if (!parsed.success) return setLocalError(parsed.error.issues[0]?.message ?? "Check the details");
    add.mutate(
      { body: { amount, spentOn: day, categoryId: categoryId!, vendor, title, method, allowRepeat }, photoUri },
      {
        onSuccess: (r) => {
          if (r.photoError) Alert.alert("Saved without the photo", `The expense is saved, but the photo didn't go through: ${errorMessage(r.photoError)}`);
          else if (r.status === "PENDING") Alert.alert("Sent to the owner", "It counts once they approve it.");
          router.replace("/more/expenses");
        },
      },
    );
  };

  return (
    <ScrollView className="flex-1 bg-page" contentContainerClassName="pb-10" keyboardShouldPersistTaps="handled">
      <BandTail />
      <View className="gap-3.5 p-4">
        <FormCard title="How much">
          <TextField label="Amount (₹)" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="2500" error={errors.amount} autoFocus />
          <ChipGroup label="When" options={days} value={day} onChange={setDay} />
          <ChipGroup label="Paid with" options={EXPENSE_METHODS.map((m) => ({ value: m, label: EXPENSE_METHOD_LABELS[m] }))} value={method} onChange={setMethod} />
        </FormCard>

        <FormCard title="What for">
          <ChipGroup label="Category" options={o.categories.map((c) => ({ value: c.id as string | undefined, label: c.name }))} value={categoryId} onChange={setCategoryId} />
          {errors.categoryId ? <FormError message={errors.categoryId} /> : null}
          <TextField label="Paid to (optional)" value={vendor} onChangeText={setVendor} maxLength={80} placeholder="Landlord, TNEB, a shop" error={errors.vendor} />
          <TextField label="What for (optional)" value={title} onChangeText={setTitle} maxLength={120} placeholder="Treadmill belt repair" error={errors.title} />
        </FormCard>

        <Card className="gap-3 rounded-[18px]">
          <Text className="text-[13px] font-medium text-muted">{photoNeeded ? "Bill photo (needed over ₹500)" : "Bill photo (optional)"}</Text>
          {photoUri ? <Image source={{ uri: photoUri }} accessibilityLabel="Photo of the bill" style={{ width: "100%", height: 180, borderRadius: 14 }} resizeMode="cover" /> : null}
          <View className="flex-row gap-2">
            <View className="flex-1">
              <Button compact label={photoUri ? "Retake" : "Take photo"} variant="soft" icon="camera-outline" onPress={() => void choosePhoto("camera")} />
            </View>
            <View className="flex-1">
              <Button compact label="Choose photo" variant="soft" icon="image-outline" onPress={() => void choosePhoto("library")} />
            </View>
          </View>
        </Card>

        {waits ? (
          <Banner tone="info" icon="time-outline" inline>
            {`Over ${wholeMoney(o.deskLimitMinor, o.currency)}, the owner approves first. It counts once they do.`}
          </Banner>
        ) : null}
        {repeat ? (
          <Card className="gap-2 rounded-[18px]">
            <Banner tone="warning" icon="copy-outline" inline>
              {repeat}
            </Banner>
            <ChipGroup
              a11yLabel="Save it anyway?"
              options={[
                { value: "no", label: "Don't save" },
                { value: "yes", label: "It's a different bill" },
              ]}
              value={allowRepeat ? "yes" : "no"}
              onChange={(v) => setAllowRepeat(v === "yes")}
            />
          </Card>
        ) : null}

        <FormError message={localError ?? (add.error && !repeat ? errorMessage(add.error) : null)} />
        <Button label={waits ? "Send for approval" : "Save expense"} icon={waits ? "send-outline" : "checkmark"} loading={add.isPending} onPress={onSave} disabled={!gym?.access.writable || !online || (!!repeat && !allowRepeat)} />
        {!online ? <Text className="text-center text-sm text-muted">{"You're offline. Connect to save."}</Text> : null}
      </View>
    </ScrollView>
  );
}
