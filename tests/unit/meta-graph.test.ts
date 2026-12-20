import { describe, expect, it } from "vitest";
import { capiJson } from "@/server/meta/graph";

describe("capiJson", () => {
  it("writes a long Meta lead id as an exact JSON number", () => {
    const json = capiJson([{ event_name: "lead", event_time: 1, action_source: "system_generated", user_data: { lead_id: "1234567890123456789" }, custom_data: { event_source: "crm", lead_event_source: "GymPilot" } }]);
    expect(json).toContain('"lead_id":1234567890123456789}');
    expect(Number("1234567890123456789").toString()).not.toBe("1234567890123456789"); // why it isn't Number()
  });
});
