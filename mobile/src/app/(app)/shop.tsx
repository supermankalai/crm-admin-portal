import { Screen } from "@/components/screen";
import ShopScreen from "./more/shop/index";

/** The Shop tab (members of gyms with the shop on show): the same catalogue as More → Gym shop. */
export default function ShopTab() {
  return (
    <Screen title="Shop" scroll={false} padded={false}>
      <ShopScreen />
    </Screen>
  );
}
