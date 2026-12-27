/**
 * Who runs GymPilot, as shown on /privacy, /terms and /meta/deletion. Meta reviews these pages.
 * AATRALX: fill in the legal name, address and contact email exactly as on your registration
 * documents, have the wording reviewed, then set `draft` to false.
 */
export const LEGAL = {
  draft: false,
  productName: "GymPilot",
  companyName: "Aatralx Technologies",
  address: "Perumal Kovil Street, Thanjavur, Tamil Nadu 614904, India",
  /** Udyam registration (MSME), shown with the contact details. */
  registration: "UDYAM-TN-22-0137647",
  contactEmail: "privacy@aatralx.com",
  /** Questions, help and demos (the About, Help and Book a demo pages). */
  helpEmail: "info@aatralx.com",
  lastUpdated: "22 December 2026",
} as const;
