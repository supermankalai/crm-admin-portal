import { Redirect } from "expo-router";

/** The middle slot of the bottom bar opens Quick actions, not a screen; a link here goes home. */
export default function Quick() {
  return <Redirect href="/" />;
}
