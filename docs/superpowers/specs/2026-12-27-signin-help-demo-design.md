# Sign-in page: About, Help and Book a demo

Date: 2026-12-27. Branch: `feat/signin-help-demo` (on top of `fix/login-short`).

## Why

The sign-in page is the first thing a gym owner sees at gympilot.aatralx.com. Today it only lets
existing staff sign in or ask for a free trial. The owner asked for "content above the sign-in card":
what GymPilot is, a way to book a demo, and help, "for new users visiting this page".

## Decisions (the owner's)

- **Book a demo is a request form** that saves each request, shows it to platform admins and emails
  the team. It is not a WhatsApp or email link.
- **Contact email: info@aatralx.com** on the Help page and the demo page. No phone number.

## What gets built

1. **Top bar** (`PublicNav`) above the sign-in card, on every screen size: *About GymPilot*, *Help*
   and a *Book a demo* button. The same bar (with the GymPilot mark and a *Sign in* link) heads the
   new public pages.
2. **/about**: what GymPilot does, in plain words, grouped (front desk, money, classes and training,
   members' app, growing the gym, for owners), who it is for, and who makes it (Aatralx
   Technologies, Thanjavur; Udyam registration). Ends with *Book a demo* and *Request a free trial*.
3. **/help**: common questions as an expandable list (getting started, staff sign-in problems,
   members and the app, attendance devices, online payments, data privacy, deleting an account),
   then how to reach us: info@aatralx.com.
4. **/demo**: a short form (name, gym name, phone, email, city, best time to call, an optional note).
   On success: "Thanks. We'll call you to fix a time." Rate limited per network (5 an hour).
5. **Demo requests in the platform admin**: a new *Demo requests* tab (count of new ones) listing
   requests with *New* / *Contacted* chips; a platform admin marks one contacted (or back to new).
6. **Email**: the team is told at `TRIAL_REQUEST_NOTIFY_EMAIL` (already used for trial requests; no
   email if unset). The requester gets "We've got your demo request". Both best effort: the request
   is saved either way.

## Data and security

- New table `DemoRequest` (status `NEW` | `CONTACTED`), RLS forced: platform admins read and update;
  nobody else. Visitors create rows only through a `SECURITY DEFINER` function
  `demo_request_create(...)`, like `trial_request_create`. Check constraints bound every field.
- Platform audit entries: `demo_request.create`, `demo_request.contacted`, `demo_request.reopened`.
- No member data on any public page; the copy names features only.

## Non-goals

- Calendar booking or picking a slot; WhatsApp; a phone number.
- Changing the free trial flow.
- Notes or assignment on demo requests (the trial request notes stay as they are).

## Tests

- Unit: the demo request schema (required fields, phone and email shape, the best-time choices,
  trimming, the note's length).
- Integration: a visitor's request is saved and only platform admins see it; owners of gyms see
  nothing; marking contacted and back; counts.
