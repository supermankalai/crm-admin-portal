import { Pressable, ScrollView, View } from "react-native";
import { addDays, type DateString } from "@fitcrm/shared/domain/dates";
import { Text } from "@/components/text";
import { useBrand } from "@/hooks/use-brand";

const WEEKDAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Today", "Tomorrow", then "Fri 9 Jan": the day as people say it. */
export function dayName(day: DateString, today: DateString): { top: string; bottom: string; spoken: string } {
  const d = new Date(`${day}T00:00:00Z`);
  const date = `${d.getUTCDate()} ${MONTH[d.getUTCMonth()]}`;
  if (day === today) return { top: "Today", bottom: date, spoken: `Today, ${date}` };
  if (day === addDays(today, 1)) return { top: "Tomorrow", bottom: date, spoken: `Tomorrow, ${date}` };
  return { top: WEEKDAY[d.getUTCDay()], bottom: date, spoken: `${WEEKDAY[d.getUTCDay()]} ${date}` };
}

/** A scrolling row of days to pick one: the chosen day is in the gym colour. */
export function DayStrip({ label, from, days, value, onChange }: { label: string; from: DateString; days: number; value: DateString; onChange: (d: DateString) => void }) {
  const { fill, onFill } = useBrand();
  const today = from;
  const list = Array.from({ length: days }, (_, i) => addDays(from, i));
  return (
    <View className="gap-1.5">
      <Text className="text-[13px] font-medium text-muted">{label}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2 pr-2" accessibilityRole="radiogroup" accessibilityLabel={label}>
        {list.map((d) => {
          const on = d === value;
          const n = dayName(d, today);
          return (
            <Pressable
              key={d}
              testID={`day-${d}`}
              accessibilityRole="radio"
              accessibilityLabel={n.spoken}
              accessibilityState={{ selected: on, checked: on }}
              onPress={() => onChange(d)}
              className={`min-h-14 min-w-[74px] items-center justify-center rounded-2xl px-3 ${on ? "" : "border border-line bg-card"}`}
              style={on ? { backgroundColor: fill } : undefined}
            >
              <Text className={`text-[13px] font-bold ${on ? "" : "text-ink"}`} style={on ? { color: onFill } : undefined}>
                {n.top}
              </Text>
              <Text className={`text-xs ${on ? "" : "text-muted"}`} style={on ? { color: onFill } : undefined}>
                {n.bottom}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}
