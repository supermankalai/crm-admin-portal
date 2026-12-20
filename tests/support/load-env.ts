import { loadEnvConfig } from "@next/env";

loadEnvConfig(process.cwd());

// Tests never send real email or push: .env may point at Gmail SMTP and Firebase for the dev app.
process.env.EMAIL_PROVIDER = "dev-outbox";
process.env.PUSH_PROVIDER = "dev-outbox";

// Tests never reach a real LiveKit server: join tokens are signed and checked locally with this
// throwaway key, and room closing goes to a fake (setLiveRoomAdminForTests).
process.env.LIVEKIT_URL = "wss://livekit.test";
process.env.LIVEKIT_API_KEY = "APItestkey";
process.env.LIVEKIT_API_SECRET = "test-secret-for-live-sessions-0001";

// Tests never reach Meta: webhooks are signed with this throwaway app secret and Graph calls go to
// FakeMetaGraph (tests/support/fake-meta.ts), passed into the services.
process.env.META_APP_ID = "1000000000001";
process.env.META_APP_SECRET = "test-meta-app-secret-000000000001";
process.env.META_LOGIN_CONFIG_ID = "2000000000002";
process.env.META_WA_CONFIG_ID = "3000000000003";
process.env.META_WEBHOOK_VERIFY_TOKEN = "test-meta-verify-token-0001";
