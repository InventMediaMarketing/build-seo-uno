// seo.uno fork: Google Ads API (Keyword Planner feed) constants.
//
// The Keyword Planner feed reuses the Google OAuth client that already backs
// Search Console and Analytics (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET, same
// Google Cloud project). Connect Google Ads requests this scope only — no
// Search Console or Analytics scopes are added. No second OAuth client.
export const GOOGLE_ADS_SCOPE = "https://www.googleapis.com/auth/adwords";
export const GOOGLE_ADS_OAUTH_PROVIDER_ID = "google-ads";
export const GOOGLE_ADS_OAUTH_SCOPES = [GOOGLE_ADS_SCOPE] as const;
