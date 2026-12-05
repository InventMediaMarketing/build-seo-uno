// seo.uno feeds: shared shape. Every data row from every feed carries
// `source`, `provider` and `pulled_at`. A feed that cannot run answers with a
// not-connected result (a reason, no rows), never with invented data.

export type FeedRowBase = {
  /** Where the numbers came from (API method and version). */
  source: string;
  /** Who supplied them. */
  provider: string;
  /** ISO-8601 time the provider returned this row (kept as-is when cached). */
  pulled_at: string;
};

export type FeedNotConnectedReason = {
  code: string;
  message: string;
};

export type FeedNotConnected = {
  feed: string;
  connected: false;
  /** Short primary reason, safe to show in UI/REST/MCP. */
  reason: string;
  reason_code: string;
  /** Every reason that currently blocks the feed, primary first. */
  reasons: FeedNotConnectedReason[];
  provider: string;
  source: string;
  pulled_at: null;
  rows: [];
};
