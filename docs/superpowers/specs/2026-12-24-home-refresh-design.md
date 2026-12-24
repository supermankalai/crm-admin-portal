# Member app: Home refresh, light theme, profile photo

Date: 2026-12-24. Status: approved by the owner ("ok go with light theme, start building").

## Why

The owner looked at the member Home screen on a real phone and found it poor:
- the dark theme looks bad;
- the shop is only a link, though it has products to show;
- the member card is text only, and has a "Check-in card" button nobody needs.

Tapping **More** after opening Studio from Home also landed on Studio instead of the More menu.

## Goals

1. **Light theme always.** The app ignores the phone's dark mode and always uses the light palette that already exists (`dark:` variants stop applying). Studio, which was dark-only, gets the light look too: white and soft-grey backgrounds, dark text, brand-colour accents. The video player stays black behind the video.
2. **Member card**
   - A round profile photo on the left. A small **+** badge on it opens the phone's photo picker, and the chosen picture becomes the member's profile photo.
   - With no photo, an avatar based on gender: male, female, or neutral when not set.
   - Name, member number, plan name, days left, visits and next class stay.
   - The **Check-in card** button is removed. **Renew plan** stays.
3. **Shop on Home.** When the gym shop is on (`gym.shop`), Home shows a horizontal row of up to 10 products: photo, name, price, and an add button (out-of-stock items say so), followed by a full-width **Gym shop** button. This replaces the old "Gym shop" link card. With no products, the section is hidden.
4. **Gender.** Members get an optional gender: MALE, FEMALE or OTHER. The front desk sets it on the web member form (new and edit), and the member can change it in the app from the same sheet the **+** opens ("Choose photo", then Male / Female / Other). It is used only for the default avatar.
5. **More tab bug.** Tapping the More tab always shows the More menu; Studio and other screens opened inside More are popped when the tab loses focus.

## Non-goals

Forgot password (dropped by the owner), gender used for anything but the avatar, member editing other profile fields, removing the check-in card screen itself (it stays reachable from wherever else it is linked).

## Decisions

- **Member photo upload** goes through a new member endpoint, `POST /member/profile/photo`. It takes JPEG, PNG or WebP up to 8 MB; metadata is stripped the same way as progress photos, and the same image checks run. The old photo file is removed. It reuses the `MEMBER_PHOTO` file kind and `Member.photoFileId`, so staff see the same photo on the web.
- **Who uploaded it:** `FileAsset.uploadedById` becomes optional. Member uploads leave it empty; the audit log records the member.
- **Database access:** members can't update member rows under RLS. SECURITY DEFINER functions run inside a member action and touch only the current member: `member_set_own_photo` inserts the file row and repoints the member's photo, and `member_set_own_gender` sets the gender. The gender is changed with `PATCH /member/profile`.
- **Photo link:** the membership card response gains `photoUrl`, a signed 5-minute path like progress photos (null when no photo), and `gender`.
- **Avatars:** bundled vector illustrations (no network), one each for male, female and neutral.
- **Light only:** `userInterfaceStyle: "light"` in app config, plus forcing NativeWind's colour scheme to light at start-up. This needs a new APK.

## Builder's calls

Exact sizes and spacing, avatar drawings, how many products show (up to 10), and the empty, loading and error states for each section, following the existing Home patterns (each section loads and fails on its own).
