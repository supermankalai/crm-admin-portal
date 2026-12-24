import { fireEvent, render, screen } from "@testing-library/react-native";
import { Avatar } from "@/components/home/avatar";

jest.mock("expo-image", () => {
  const { View } = jest.requireActual("react-native");
  return { Image: (props: Record<string, unknown>) => <View {...props} /> };
});

/**
 * The photo link is short-lived and the membership answer is kept on the phone, so an old link can
 * come back from the cache (reopening later, or offline). Then the member sees their drawn avatar,
 * never an empty circle.
 */
describe("Avatar", () => {
  it("shows the photo when there is one", async () => {
    await render(<Avatar photoUrl="/api/mobile/v1/files/f1?s=x" gender="FEMALE" />);
    expect(screen.getByTestId("avatar-photo")).toBeTruthy();
  });

  it("falls back to the drawn avatar when the photo can't load", async () => {
    await render(<Avatar photoUrl="/api/mobile/v1/files/f1?s=expired" gender="FEMALE" />);
    await fireEvent(screen.getByTestId("avatar-photo"), "error", { error: "404" });
    expect(await screen.findByTestId("avatar-female")).toBeTruthy();
    expect(screen.queryByTestId("avatar-photo")).toBeNull();
  });

  it("tries again when a new photo link arrives", async () => {
    const view = await render(<Avatar photoUrl="/api/mobile/v1/files/f1?s=expired" gender={null} />);
    await fireEvent(screen.getByTestId("avatar-photo"), "error", { error: "404" });
    await screen.findByTestId("avatar-neutral");
    await view.rerender(<Avatar photoUrl="/api/mobile/v1/files/f1?s=fresh" gender={null} />);
    expect(await screen.findByTestId("avatar-photo")).toBeTruthy();
  });
});
