import type { z } from "zod";
import { memberContactSelfSchema, memberSchema } from "../validation/members";
import { assignPlanSchema, attendanceSchema, completeWorkoutSchema, createWorkoutPlanSchema, progressEntrySchema, progressPhotoSchema, trainerNoteSchema, trainingSessionSchema, trainingSessionUpdateSchema, workoutPlanSchema } from "../validation/fitness";
import { extendMembershipSchema, recordPaymentSchema, sellMembershipSchema, transferMembershipSchema, upgradeMembershipSchema } from "../validation/payments";
import { callOutcomeSchema, phoneEnquirySchema } from "../validation/marketing";
import { dayTypeSchema, mealLogSchema, undoMealLogSchema, waterSchema } from "../validation/diet";
import { declineFreezeSchema, freezeRequestSchema, guestPassSchema } from "../validation/guest-freeze";
import { addExpenseFromPhoneSchema, declineExpenseSchema } from "../validation/expenses";
import { startPurchaseSchema } from "../validation/online-pay";
import { cancelShopOrderSchema, collectShopOrderSchema, placeShopOrderSchema, shopCartSchema, shopProductFlagsSchema, shopProductSchema } from "../validation/shop";
import * as s from "./schemas";

/**
 * The mobile API contract: one entry per endpoint. The server uses it to validate requests and
 * shape responses, the OpenAPI document is generated from it, and the typed client is derived
 * from it — so the three can't drift apart.
 *
 * auth:
 *   none   — public (login, refresh, invite, OTP)
 *   user   — any valid access token, with or without a gym selected
 *   gym    — a gym-scoped token (staff or member)
 *   staff  — a gym-scoped token for active staff of that gym (permission checks on top)
 *   member — a gym-scoped token for a member app account in that gym
 */

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
export type AuthLevel = "none" | "user" | "gym" | "staff" | "member";

export type Endpoint = {
  method: HttpMethod;
  /** Relative to /api/mobile/v1; path params as {name}. */
  path: string;
  auth: AuthLevel;
  summary: string;
  tag: string;
  params?: z.ZodObject;
  query?: z.ZodObject;
  body?: z.ZodType;
  response: z.ZodType;
  /** Success status (default 200). */
  status?: number;
  /**
   * multipart/form-data upload: one file in `field`; the other form fields are validated with
   * `body`. The server checks the real file type from its bytes.
   */
  upload?: { field: string; maxBytes: number };
};

export const MOBILE_API_BASE = "/api/mobile/v1";

export const api = {
  // ── Auth ──
  login: { method: "POST", path: "/auth/login", auth: "none", tag: "Auth", summary: "Sign in with email or phone and password", body: s.loginRequestSchema, response: s.loginResponseSchema },
  otpRequest: { method: "POST", path: "/auth/otp/request", auth: "none", tag: "Auth", summary: "Send a one-time sign-in code (always 202, no account enumeration)", body: s.otpRequestSchema, response: s.otpRequestResponseSchema, status: 202 },
  otpVerify: { method: "POST", path: "/auth/otp/verify", auth: "none", tag: "Auth", summary: "Sign in with a one-time code", body: s.otpVerifySchema, response: s.loginResponseSchema },
  inviteLookup: { method: "POST", path: "/auth/invite/lookup", auth: "none", tag: "Auth", summary: "Check a member app invite link or front-desk code", body: s.inviteLookupRequestSchema, response: s.inviteLookupResponseSchema },
  inviteSendCode: { method: "POST", path: "/auth/invite/send-code", auth: "none", tag: "Auth", summary: "Front-desk code invites: send a 6-digit confirmation code to the invited email/phone", body: s.inviteSendCodeRequestSchema, response: s.inviteSendCodeResponseSchema },
  inviteRedeem: { method: "POST", path: "/auth/invite/redeem", auth: "none", tag: "Auth", summary: "Accept a member app invite: create an account or link an existing one", body: s.inviteRedeemRequestSchema, response: s.loginResponseSchema },
  refresh: { method: "POST", path: "/auth/refresh", auth: "none", tag: "Auth", summary: "Rotate the refresh token (reuse of an old one revokes the device session)", body: s.refreshRequestSchema, response: s.refreshResponseSchema },
  selectGym: { method: "POST", path: "/auth/select-gym", auth: "user", tag: "Auth", summary: "Get an access token scoped to one of your gyms", body: s.selectGymRequestSchema, response: s.selectGymResponseSchema },
  logout: { method: "POST", path: "/auth/logout", auth: "user", tag: "Auth", summary: "End this device session", response: s.okSchema },

  // ── Me ──
  me: { method: "GET", path: "/me", auth: "user", tag: "Me", summary: "Your profile and gyms", response: s.meResponseSchema },
  devices: { method: "GET", path: "/me/devices", auth: "user", tag: "Me", summary: "Your signed-in devices", response: s.devicesResponseSchema },
  revokeDevice: { method: "DELETE", path: "/me/devices/{deviceId}", auth: "user", tag: "Me", summary: "Sign a device out", params: s.deviceIdParamsSchema, response: s.okSchema },
  changePassword: { method: "POST", path: "/me/password", auth: "user", tag: "Me", summary: "Change your password (signs out every device)", body: s.changePasswordRequestSchema, response: s.okSchema },

  notificationPreferences: { method: "GET", path: "/me/notification-preferences", auth: "gym", tag: "Me", summary: "Which push alerts you get from this gym (the in-app list keeps everything)", response: s.preferencesResponseSchema },
  updateNotificationPreferences: { method: "PUT", path: "/me/notification-preferences", auth: "gym", tag: "Me", summary: "Turn push alert categories on or off for this gym", body: s.updatePreferencesSchema, response: s.preferencesResponseSchema },
  registerPushToken: { method: "POST", path: "/me/push-token", auth: "gym", tag: "Me", summary: "Register this device's push token (Expo, or Firebase on Android) for the selected gym", body: s.pushTokenRequestSchema, response: s.okSchema },
  removePushToken: { method: "DELETE", path: "/me/push-token", auth: "gym", tag: "Me", summary: "Stop push alerts from this gym on this device", response: s.okSchema },

  // ── Notifications & announcements ──
  notifications: { method: "GET", path: "/notifications", auth: "gym", tag: "Notifications", summary: "Your notifications in this gym, newest first", query: s.pageQuerySchema, response: s.notificationsResponseSchema },
  readNotification: { method: "POST", path: "/notifications/{notificationId}/read", auth: "gym", tag: "Notifications", summary: "Mark one of your notifications as read", params: s.notificationIdParamsSchema, response: s.okSchema },
  readAllNotifications: { method: "POST", path: "/notifications/read-all", auth: "gym", tag: "Notifications", summary: "Mark all your notifications in this gym as read", response: s.markedResponseSchema },
  announcements: { method: "GET", path: "/announcements", auth: "gym", tag: "Notifications", summary: "The gym's announcements for you (members see member and everyone announcements)", response: s.announcementsResponseSchema },

  // ── Gym ──
  gym: { method: "GET", path: "/gym", auth: "gym", tag: "Gym", summary: "The selected gym: branding, your role and permissions, subscription state", response: s.currentGymSchema },

  // ── Member app ──
  memberCard: { method: "GET", path: "/member/card", auth: "member", tag: "Member", summary: "The member's name, number and current membership", response: s.memberCardResponseSchema },
  memberMembership: { method: "GET", path: "/member/membership", auth: "member", tag: "Member", summary: "Current, upcoming and past memberships, freeze, credits and renewal reminder", response: s.memberMembershipResponseSchema },
  memberClasses: { method: "GET", path: "/member/classes", auth: "member", tag: "Member", summary: "Class timetable with spots left and your bookings (gym-local dates)", query: s.classesQuerySchema, response: s.memberClassesResponseSchema },
  memberBook: { method: "POST", path: "/member/classes/{sessionId}/book", auth: "member", tag: "Member", summary: "Book a class, or join its waitlist when full (never overbooks)", params: s.sessionIdParamsSchema, response: s.memberBookResponseSchema, status: 201 },
  memberCancelBooking: { method: "DELETE", path: "/member/bookings/{bookingId}", auth: "member", tag: "Member", summary: "Cancel your booking or leave a waitlist (within the gym's rules)", params: s.bookingIdParamsSchema, response: s.memberCancelResponseSchema },
  memberAttendance: { method: "GET", path: "/member/attendance", auth: "member", tag: "Member", summary: "Your check-in history", query: s.pageQuerySchema, response: s.attendancePageSchema },
  memberPayments: { method: "GET", path: "/member/payments", auth: "member", tag: "Member", summary: "Your payments", query: s.pageQuerySchema, response: s.paymentsPageSchema },
  memberInvoices: { method: "GET", path: "/member/invoices", auth: "member", tag: "Member", summary: "Your invoices", query: s.pageQuerySchema, response: s.invoicesPageSchema },
  memberInvoice: { method: "GET", path: "/member/invoices/{invoiceId}", auth: "member", tag: "Member", summary: "One of your invoices", params: s.invoiceIdParamsSchema, response: s.invoiceDetailSchema },
  memberWorkouts: { method: "GET", path: "/member/workouts", auth: "member", tag: "Member", summary: "Your active workout plans, with when you last did each day", response: s.memberWorkoutsResponseSchema },
  memberCompleteWorkout: { method: "POST", path: "/member/workouts/{dayId}/complete", auth: "member", tag: "Member", summary: "Mark a workout day as done (optional note for your trainers)", params: s.dayIdParamsSchema, body: completeWorkoutSchema, response: s.completeWorkoutResponseSchema, status: 201 },
  memberDiet: { method: "GET", path: "/member/diet", auth: "member", tag: "Member", summary: "Your diet plan for a day (today by default, or one of the last 7 days): meals, what you logged, water and totals", query: s.memberDietQuerySchema, response: s.memberDietResponseSchema },
  memberLogMeal: { method: "POST", path: "/member/diet/meals", auth: "member", tag: "Member", summary: "Tick a meal: as planned, swapped (to one of its swap foods) or skipped. Logging again changes it", body: mealLogSchema, response: s.okSchema },
  memberUndoMeal: { method: "POST", path: "/member/diet/meals/undo", auth: "member", tag: "Member", summary: "Untick a meal (its photo is deleted too)", body: undoMealLogSchema, response: s.okSchema },
  memberMealPhoto: { method: "POST", path: "/member/diet/meals/{mealId}/photo", auth: "member", tag: "Member", summary: "Add a photo to a ticked meal (private to you, your trainers and managers)", params: s.mealIdParamsSchema, body: s.mealPhotoBodySchema, upload: { field: "photo", maxBytes: 8 * 1024 * 1024 }, response: s.okSchema, status: 201 },
  memberDietWater: { method: "PUT", path: "/member/diet/water", auth: "member", tag: "Member", summary: "Set how many glasses of water you drank on a day", body: waterSchema, response: s.okSchema },
  memberDietDayType: { method: "PUT", path: "/member/diet/day-type", auth: "member", tag: "Member", summary: "Mark a day as a workout or rest day (rest days use the plan's rest-day meals)", body: dayTypeSchema, response: s.okSchema },
  memberDietShopping: { method: "GET", path: "/member/diet/shopping", auth: "member", tag: "Member", summary: "What to buy for the next 3 or 7 days of your plan", query: s.shoppingQuerySchema, response: s.memberShoppingResponseSchema },
  memberProgress: { method: "GET", path: "/member/progress", auth: "member", tag: "Member", summary: "Your measurements and progress photos (signed, 5-minute photo links)", response: s.memberProgressResponseSchema },
  memberSaveProgress: { method: "POST", path: "/member/progress", auth: "member", tag: "Member", summary: "Log weight and measurements for a day (replaces that day's entry)", body: progressEntrySchema, response: s.progressSavedResponseSchema, status: 201 },
  memberDeleteProgress: { method: "DELETE", path: "/member/progress/{entryId}", auth: "member", tag: "Member", summary: "Delete one of your measurement entries", params: s.entryIdParamsSchema, response: s.okSchema },
  memberUploadPhoto: { method: "POST", path: "/member/progress/photos", auth: "member", tag: "Member", summary: "Upload a progress photo (JPEG, PNG or WebP; location and other metadata are removed)", body: progressPhotoSchema, upload: { field: "photo", maxBytes: 8 * 1024 * 1024 }, response: s.photoUploadedResponseSchema, status: 201 },
  memberDeletePhoto: { method: "DELETE", path: "/member/progress/photos/{photoId}", auth: "member", tag: "Member", summary: "Delete one of your progress photos", params: s.photoIdParamsSchema, response: s.okSchema },
  memberProfile: { method: "GET", path: "/member/profile", auth: "member", tag: "Member", summary: "Your contact details, emergency contact and any account deletion request", response: s.memberProfileResponseSchema },
  memberProfilePhoto: { method: "POST", path: "/member/profile/photo", auth: "member", tag: "Member", summary: "Set your profile photo (JPEG, PNG or WebP; location and other metadata are removed)", upload: { field: "photo", maxBytes: 8 * 1024 * 1024 }, response: s.memberPhotoResponseSchema, status: 201 },
  memberProfileGender: { method: "PUT", path: "/member/profile/gender", auth: "member", tag: "Member", summary: "Set or clear your gender (only picks the app's default picture)", body: s.memberGenderSchema, response: s.memberGenderSchema },
  memberUpdateProfile: { method: "PATCH", path: "/member/profile", auth: "member", tag: "Member", summary: "Update your contact details and emergency contact (same rules as the web)", body: memberContactSelfSchema, response: s.memberProfileResponseSchema },
  memberRequestDeletion: { method: "POST", path: "/member/deletion-request", auth: "member", tag: "Member", summary: "Ask the gym to delete your app account and personal data", body: s.deletionRequestSchema, response: s.deletionRequestResponseSchema, status: 201 },
  memberTrainingSessions: { method: "GET", path: "/member/training-sessions", auth: "member", tag: "Member", summary: "Your upcoming personal training sessions", response: s.memberTrainingSessionsResponseSchema },

  // ── Home screen (member) ──
  memberHomeBanners: { method: "GET", path: "/member/home/banners", auth: "member", tag: "Home", summary: "Promo banners live today, in the gym's order", response: s.memberHomeBannersResponseSchema },
  memberHomeSummary: { method: "GET", path: "/member/home/summary", auth: "member", tag: "Home", summary: "Plan, days left, visits this month and the next booked class", response: s.memberHomeSummaryResponseSchema },
  // ── Freeze requests and guest passes (member) ──
  memberFreeze: { method: "GET", path: "/member/freeze", auth: "member", tag: "Membership", summary: "Your plan's freeze days, and a request waiting for the gym", response: s.memberFreezeInfoSchema },
  memberFreezeRequest: { method: "POST", path: "/member/freeze/requests", auth: "member", tag: "Membership", summary: "Ask the gym to freeze your plan from a day, for some days", body: freezeRequestSchema, response: s.pendingFreezeRequestSchema, status: 201 },
  memberFreezeCancel: { method: "POST", path: "/member/freeze/requests/{requestId}/cancel", auth: "member", tag: "Membership", summary: "Cancel a freeze request while it waits", params: s.freezeRequestIdParamsSchema, response: s.okResponseSchema },
  memberReferrals: { method: "GET", path: "/member/referrals", auth: "member", tag: "Membership", summary: "Guest passes left, your referral code and link, and the people you invited", response: s.memberReferralsSchema },
  memberGuestPass: { method: "POST", path: "/member/guest-passes", auth: "member", tag: "Membership", summary: "Give a friend a free visit: returns the WhatsApp message to send them", body: guestPassSchema, response: s.guestPassSentSchema, status: 201 },
  // ── Gym shop (member) ── pickup at the desk; prices always from the server
  memberOnlinePlans: { method: "GET", path: "/member/online-pay/plans", auth: "member", tag: "Payments", summary: "Plans you can buy or renew online, with prices and start days", response: s.onlinePlansResponseSchema },
  memberStartPurchase: { method: "POST", path: "/member/online-pay/purchases", auth: "member", tag: "Payments", summary: "Start paying for a plan: returns a 30-minute link to the payment page", body: startPurchaseSchema, response: s.startPurchaseResponseSchema, status: 201 },
  memberPurchase: { method: "GET", path: "/member/online-pay/purchases/{purchaseId}", auth: "member", tag: "Payments", summary: "One of your online payments (checks with Razorpay while it's open)", params: s.purchaseIdParamsSchema, response: s.purchaseStatusSchema },

  memberStudio: { method: "GET", path: "/member/studio", auth: "member", tag: "Studio", summary: "GymPilot Studio: every clip, whether you have Studio, and which clips are locked", response: s.studioCatalogSchema },
  memberStudioPlay: { method: "POST", path: "/member/studio/clips/{clipId}/play", auth: "member", tag: "Studio", summary: "A 5-minute link to play a clip (free clips for everyone; the rest need a plan that includes Studio)", params: s.studioClipParamsSchema, response: s.studioPlaySchema, status: 201 },
  memberShopCatalog: { method: "GET", path: "/member/shop/products", auth: "member", tag: "Shop", summary: "Products on show in the gym shop (out of stock included)", response: s.shopCatalogResponseSchema },
  memberShopCheckCart: { method: "POST", path: "/member/shop/cart/check", auth: "member", tag: "Shop", summary: "Check a cart: current prices, and why a line can't be ordered", body: shopCartSchema, response: s.shopCartCheckResponseSchema },
  memberShopPlaceOrder: { method: "POST", path: "/member/shop/orders", auth: "member", tag: "Shop", summary: "Place an order to collect and pay for at the front desk (max 5 open orders)", body: placeShopOrderSchema, response: s.shopOrderSchema, status: 201 },
  memberShopOrders: { method: "GET", path: "/member/shop/orders", auth: "member", tag: "Shop", summary: "Your shop orders, newest first (20 a page)", query: s.shopPageQuerySchema, response: s.shopOrdersResponseSchema },
  memberShopOrder: { method: "GET", path: "/member/shop/orders/{orderId}", auth: "member", tag: "Shop", summary: "One of your shop orders", params: s.shopOrderIdParamsSchema, response: s.shopOrderSchema },
  memberShopCancelOrder: { method: "POST", path: "/member/shop/orders/{orderId}/cancel", auth: "member", tag: "Shop", summary: "Cancel your order while it is still placed", params: s.shopOrderIdParamsSchema, response: s.shopOrderSchema },

  // ── Gym shop (staff) ── orders: owners, managers, front desk; products: owners and managers
  staffShopOrders: { method: "GET", path: "/staff/shop/orders", auth: "staff", tag: "Shop", summary: "Shop orders with counts per status; search by order number or member name", query: s.staffShopOrdersQuerySchema, response: s.staffShopOrdersResponseSchema },
  staffShopReady: { method: "POST", path: "/staff/shop/orders/{orderId}/ready", auth: "staff", tag: "Shop", summary: "Mark an order ready to collect (the member is notified)", params: s.shopOrderIdParamsSchema, response: s.shopOrderSchema },
  staffShopCollect: { method: "POST", path: "/staff/shop/orders/{orderId}/collect", auth: "staff", tag: "Shop", summary: "Mark an order collected: records an invoice and the payment", params: s.shopOrderIdParamsSchema, body: collectShopOrderSchema.omit({ orderId: true }), response: s.shopOrderSchema },
  staffShopCancel: { method: "POST", path: "/staff/shop/orders/{orderId}/cancel", auth: "staff", tag: "Shop", summary: "Cancel a placed or ready order, with an optional reason for the member", params: s.shopOrderIdParamsSchema, body: cancelShopOrderSchema.omit({ orderId: true }), response: s.shopOrderSchema },
  staffShopProducts: { method: "GET", path: "/staff/shop/products", auth: "staff", tag: "Shop", summary: "The gym's products (not archived)", response: s.staffShopProductsResponseSchema },
  staffShopSaveProduct: { method: "POST", path: "/staff/shop/products", auth: "staff", tag: "Shop", summary: "Add a product", body: shopProductSchema, response: s.shopProductSavedResponseSchema, status: 201 },
  staffShopUpdateProduct: { method: "PUT", path: "/staff/shop/products/{productId}", auth: "staff", tag: "Shop", summary: "Edit a product", params: s.productIdParamsSchema, body: shopProductSchema, response: s.shopProductSavedResponseSchema },
  staffShopProductFlags: { method: "PATCH", path: "/staff/shop/products/{productId}", auth: "staff", tag: "Shop", summary: "Switch in stock / visible to members", params: s.productIdParamsSchema, body: shopProductFlagsSchema.omit({ productId: true }), response: s.okSchema },
  staffShopArchiveProduct: { method: "DELETE", path: "/staff/shop/products/{productId}", auth: "staff", tag: "Shop", summary: "Archive a product (past orders keep their copy)", params: s.productIdParamsSchema, response: s.okSchema },
  staffShopProductPhoto: { method: "POST", path: "/staff/shop/products/{productId}/photo", auth: "staff", tag: "Shop", summary: "Replace a product's photo (JPEG, PNG or WebP, max 2 MB)", params: s.productIdParamsSchema, upload: { field: "photo", maxBytes: 2 * 1024 * 1024 }, response: s.shopPhotoSavedResponseSchema, status: 201 },

  // ── Staff ── (request bodies are the same Zod schemas the web forms use)
  staffDashboard: { method: "GET", path: "/staff/dashboard", auth: "staff", tag: "Staff", summary: "Today's figures (money only for roles that may see it)", response: s.staffDashboardResponseSchema },
  staffAlerts: { method: "GET", path: "/staff/alerts", auth: "staff", tag: "Staff", summary: "Expiring memberships, overdue payments, full classes and freeze requests", response: s.staffAlertsResponseSchema },
  staffFreezeApprove: { method: "POST", path: "/staff/freeze-requests/{requestId}/approve", auth: "staff", tag: "Staff", summary: "Approve a member's freeze request (owners and managers)", params: s.freezeRequestIdParamsSchema, response: s.freezeApprovedResponseSchema },
  staffFreezeDecline: { method: "POST", path: "/staff/freeze-requests/{requestId}/decline", auth: "staff", tag: "Staff", summary: "Decline a member's freeze request with a reason they will see", params: s.freezeRequestIdParamsSchema, body: declineFreezeSchema, response: s.okResponseSchema },
  staffMembers: { method: "GET", path: "/staff/members", auth: "staff", tag: "Staff", summary: "Search and filter members", query: s.staffMembersQuerySchema, response: s.staffMembersResponseSchema },
  staffMember: { method: "GET", path: "/staff/members/{memberId}", auth: "staff", tag: "Staff", summary: "A member's profile, status, payments and attendance", params: s.memberIdParamsSchema, response: s.staffMemberProfileSchema },
  staffCreateMember: { method: "POST", path: "/staff/members", auth: "staff", tag: "Staff", summary: "Quick member sign-up (same rules as the web)", body: memberSchema, response: s.createMemberResponseSchema, status: 201 },
  staffPlans: { method: "GET", path: "/staff/plans", auth: "staff", tag: "Staff", summary: "Active membership plans for selling, with their offers (and, for a member, new member or renewal)", query: s.staffPlansQuerySchema, response: s.staffPlansResponseSchema },
  staffSellMembership: { method: "POST", path: "/staff/memberships/sell", auth: "staff", tag: "Staff", summary: "Sell or renew a membership with an optional payment", body: sellMembershipSchema, response: s.sellResponseSchema, status: 201 },
  staffRecordPayment: { method: "POST", path: "/staff/payments", auth: "staff", tag: "Staff", summary: "Record a payment against an open invoice", body: recordPaymentSchema, response: s.recordPaymentResponseSchema, status: 201 },
  staffCheckIns: { method: "GET", path: "/staff/check-ins", auth: "staff", tag: "Staff", summary: "The door log for one day: every check-in, let in or turned away, newest first", query: s.staffCheckInsQuerySchema, response: s.staffCheckInsResponseSchema },
  staffDues: { method: "GET", path: "/staff/dues", auth: "staff", tag: "Staff", summary: "Pending payments: everyone who still owes money, with totals", query: s.staffDuesQuerySchema, response: s.staffDuesResponseSchema },
  staffUpgradeOptions: { method: "GET", path: "/staff/memberships/{membershipId}/upgrade", auth: "staff", tag: "Staff", summary: "Plans a membership can be upgraded to, and what each way of counting the money gives", params: s.membershipIdParamsSchema, response: s.staffUpgradeOptionsSchema },
  staffExtendOptions: { method: "GET", path: "/staff/memberships/{membershipId}/extend", auth: "staff", tag: "Staff", summary: "Offers and custom rules for adding extra time to a membership", params: s.membershipIdParamsSchema, response: s.staffExtendOptionsSchema },
  staffExtend: { method: "POST", path: "/staff/memberships/extend", auth: "staff", tag: "Staff", summary: "Add extra time to a membership (same rules as the web)", body: extendMembershipSchema, response: s.staffExtendResponseSchema, status: 201 },
  staffUpgrade: { method: "POST", path: "/staff/memberships/upgrade", auth: "staff", tag: "Staff", summary: "Upgrade a membership (same rules as the web)", body: upgradeMembershipSchema, response: s.staffUpgradeResponseSchema, status: 201 },
  staffTransferOptions: { method: "GET", path: "/staff/memberships/{membershipId}/transfer", auth: "staff", tag: "Staff", summary: "What a transfer would move, its fee, and why it can't happen (if so)", params: s.membershipIdParamsSchema, response: s.staffTransferOptionsSchema },
  staffTransfer: { method: "POST", path: "/staff/memberships/transfer", auth: "staff", tag: "Staff", summary: "Give a membership's days left to another person (owners and managers)", body: transferMembershipSchema, response: s.staffTransferResponseSchema, status: 201 },
  staffClasses: { method: "GET", path: "/staff/classes", auth: "staff", tag: "Staff", summary: "Classes with booking numbers (trainers: their own)", query: s.classesQuerySchema, response: s.staffClassesResponseSchema },
  staffClass: { method: "GET", path: "/staff/classes/{sessionId}", auth: "staff", tag: "Staff", summary: "One class with its bookings and waitlist", params: s.sessionIdParamsSchema, response: s.staffClassDetailSchema },
  staffFollowUps: { method: "GET", path: "/staff/follow-ups", auth: "staff", tag: "Staff", summary: "Leads to call: counts, progress, the day's leads and done today", query: s.followUpsQuerySchema, response: s.staffFollowUpsResponseSchema },
  staffLeadCreate: { method: "POST", path: "/staff/leads", auth: "staff", tag: "Staff", summary: "Add an enquiry (the same number again goes on its open enquiry)", body: phoneEnquirySchema, response: s.staffLeadCreatedSchema, status: 201 },
  staffLeadOutcome: { method: "POST", path: "/staff/leads/{leadId}/outcome", auth: "staff", tag: "Staff", summary: "Save what happened on a call and when to call next", params: s.leadIdParamsSchema, body: callOutcomeSchema, response: s.callOutcomeResponseSchema },
  staffLeadWhatsapp: { method: "POST", path: "/staff/leads/{leadId}/whatsapp", auth: "staff", tag: "Staff", summary: "Log a WhatsApp chat with a lead and get its link", params: s.leadIdParamsSchema, response: s.leadWhatsappResponseSchema },
  staffExpenseForm: { method: "GET", path: "/staff/expenses/form", auth: "staff", tag: "Expenses", summary: "What the Add expense form needs: categories, vendors, locations, the front desk limit", response: s.staffExpenseFormSchema },
  staffExpenses: { method: "GET", path: "/staff/expenses", auth: "staff", tag: "Expenses", summary: "A month's expenses (front desk: their own), waiting approvals and, for owners and managers, the month's summary", query: s.staffExpensesQuerySchema, response: s.staffExpensesResponseSchema },
  staffAddExpense: { method: "POST", path: "/staff/expenses", auth: "staff", tag: "Expenses", summary: "Add an expense (front desk: over the limit it waits for the owner). Send receiptComing when the bill photo follows", body: addExpenseFromPhoneSchema, response: s.staffExpenseSavedSchema, status: 201 },
  staffExpenseReceipt: { method: "POST", path: "/staff/expenses/{expenseId}/receipt", auth: "staff", tag: "Expenses", summary: "Add or replace an expense's bill photo (JPEG, PNG, WebP or PDF, max 5 MB)", params: s.expenseIdParamsSchema, upload: { field: "photo", maxBytes: 5 * 1024 * 1024 }, response: s.staffExpenseReceiptSavedSchema, status: 201 },
  staffExpenseApprove: { method: "POST", path: "/staff/expenses/{expenseId}/approve", auth: "staff", tag: "Expenses", summary: "Approve an expense front desk added over the limit (owners)", params: s.expenseIdParamsSchema, response: s.okResponseSchema },
  staffExpenseDecline: { method: "POST", path: "/staff/expenses/{expenseId}/decline", auth: "staff", tag: "Expenses", summary: "Decline an expense with a reason the person who added it sees (owners)", params: s.expenseIdParamsSchema, body: declineExpenseSchema, response: s.okResponseSchema },
  staffProfit: { method: "GET", path: "/staff/profit", auth: "staff", tag: "Expenses", summary: "This month's profit so far and last month's, bills due this week, latest expenses (owners and managers)", response: s.staffProfitResponseSchema },
  // ── Trainer ── (own clients and classes; managers and owners: everyone in the gym)
  trainerSchedule: { method: "GET", path: "/trainer/schedule", auth: "staff", tag: "Trainer", summary: "Your classes, personal training sessions and shifts", query: s.classesQuerySchema, response: s.trainerScheduleResponseSchema },
  trainerAttendance: { method: "POST", path: "/trainer/bookings/{bookingId}/attendance", auth: "staff", tag: "Trainer", summary: "Mark a booking attended or no-show (from 30 minutes before the class until a day after)", params: s.bookingIdParamsSchema, body: attendanceSchema, response: s.attendanceResponseSchema },
  trainerClients: { method: "GET", path: "/trainer/clients", auth: "staff", tag: "Trainer", summary: "Your assigned clients", response: s.trainerClientsResponseSchema },
  trainerClient: { method: "GET", path: "/trainer/clients/{memberId}", auth: "staff", tag: "Trainer", summary: "A client: attendance, plans, workouts done, progress, photos (assigned trainers only) and notes", params: s.memberIdParamsSchema, response: s.trainerClientDetailSchema },
  trainerAddNote: { method: "POST", path: "/trainer/clients/{memberId}/notes", auth: "staff", tag: "Trainer", summary: "Add a private note about a client (you and managers can read it)", params: s.memberIdParamsSchema, body: trainerNoteSchema, response: s.trainerNoteItemSchema, status: 201 },
  trainerDietCheck: { method: "GET", path: "/trainer/diet/check", auth: "staff", tag: "Trainer", summary: "Members on a diet plan and how well they followed it this week (trainers: their clients; managers: everyone)", response: s.trainerDietCheckResponseSchema },
  trainerPlans: { method: "GET", path: "/trainer/workout-plans", auth: "staff", tag: "Trainer", summary: "Workout plans you wrote, and your clients' plans", response: s.workoutPlansResponseSchema },
  trainerPlan: { method: "GET", path: "/trainer/workout-plans/{planId}", auth: "staff", tag: "Trainer", summary: "A workout plan with its days and exercises", params: s.planIdParamsSchema, response: s.workoutPlanDetailSchema },
  trainerCreatePlan: { method: "POST", path: "/trainer/workout-plans", auth: "staff", tag: "Trainer", summary: "Create a plan for a client, or a template (no client)", body: createWorkoutPlanSchema, response: s.planSavedResponseSchema, status: 201 },
  trainerUpdatePlan: { method: "PUT", path: "/trainer/workout-plans/{planId}", auth: "staff", tag: "Trainer", summary: "Replace a plan's title, notes, status, days and exercises", params: s.planIdParamsSchema, body: workoutPlanSchema, response: s.planSavedResponseSchema },
  trainerAssignPlan: { method: "POST", path: "/trainer/workout-plans/{planId}/assign", auth: "staff", tag: "Trainer", summary: "Copy a plan to a client as their active plan", params: s.planIdParamsSchema, body: assignPlanSchema, response: s.planSavedResponseSchema, status: 201 },
  trainerCreateSession: { method: "POST", path: "/trainer/training-sessions", auth: "staff", tag: "Trainer", summary: "Book a personal training session with a client (no double-booking)", body: trainingSessionSchema, response: s.trainingSessionCreatedResponseSchema, status: 201 },
  trainerUpdateSession: { method: "PATCH", path: "/trainer/training-sessions/{trainingSessionId}", auth: "staff", tag: "Trainer", summary: "Mark a personal training session completed, cancelled or no-show", params: s.trainingSessionIdParamsSchema, body: trainingSessionUpdateSchema, response: s.okSchema },
  createMemberInvite: { method: "POST", path: "/staff/members/{memberId}/app-invite", auth: "staff", tag: "Staff", summary: "Invite a member to the app by email, SMS or a front-desk code", params: s.memberIdParamsSchema, body: s.createMemberInviteRequestSchema, response: s.createMemberInviteResponseSchema, status: 201 },

  // ── Live sessions ── (staff: the session's trainer; members: a place in the class, or their own PT session)
  liveJoin: { method: "POST", path: "/live/{kind}/{sessionId}/token", auth: "gym", tag: "Live", summary: "Get a LiveKit token to join an online class or PT session (opens 10 minutes before the start)", params: s.liveJoinParamsSchema, response: s.liveJoinResponseSchema },
} as const satisfies Record<string, Endpoint>;

export type Api = typeof api;
export type EndpointName = keyof Api;

type Field<E, K extends string> = E extends Record<K, infer T> ? (T extends z.ZodType ? T : never) : never;

/** What a caller passes for an endpoint (params/query/body as needed). */
/** A file to upload: a Blob (web, tests) or React Native's { uri, name, type }. */
export type UploadFile = Blob | { uri: string; name: string; type: string };

export type RequestOf<N extends EndpointName> = (Field<Api[N], "params"> extends never ? object : { params: z.input<Field<Api[N], "params">> }) &
  (Field<Api[N], "query"> extends never ? object : { query?: z.input<Field<Api[N], "query">> }) &
  (Field<Api[N], "body"> extends never ? object : { body: z.input<Field<Api[N], "body">> }) &
  (Api[N] extends { upload: object } ? { file: UploadFile } : object);

export type ResponseOf<N extends EndpointName> = z.output<Api[N]["response"]>;
