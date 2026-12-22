import { redirectSystemPath } from "@/app/+native-intent";

describe("system links", () => {
  it("keeps the app where it is when the payment page hands back", () => {
    expect(redirectSystemPath({ path: "fitcrm://pay-return?purchase=pu1", initial: false })).toBeNull();
    expect(redirectSystemPath({ path: "/pay-return?purchase=pu1", initial: false })).toBeNull();
    expect(redirectSystemPath({ path: "fitcrm://pay-return?purchase=pu1", initial: true })).toBe("/");
  });

  it("routes other links as usual", () => {
    expect(redirectSystemPath({ path: "/app/invite?code=abc", initial: true })).toBe("/app/invite?code=abc");
    expect(redirectSystemPath({ path: "fitcrm://pay-returned", initial: false })).toBe("fitcrm://pay-returned");
  });
});
