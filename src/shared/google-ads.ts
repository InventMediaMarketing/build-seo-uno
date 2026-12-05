// seo.uno fork: Google Ads API (Keyword Planner feed) constants.
//
// The Keyword Planner feed reuses the Google OAuth client that already backs
// Search Console and Analytics (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET, same
// Google Cloud project). It only adds this scope when the Ads refresh token is
// minted. No second OAuth client.
export const GOOGLE_ADS_SCOPE = "https://www.googleapis.com/auth/adwords";
