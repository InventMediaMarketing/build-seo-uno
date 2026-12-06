CREATE TABLE `moz_cache` (
	`cache_key` text PRIMARY KEY NOT NULL,
	`month` text NOT NULL,
	`pulled_at` text NOT NULL,
	`rows_charged` integer NOT NULL,
	`payload_json` text NOT NULL,
	`source` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `moz_cache_month_idx` ON `moz_cache` (`month`);
--> statement-breakpoint
CREATE TABLE `moz_ledger` (
	`id` text PRIMARY KEY NOT NULL,
	`month` text NOT NULL,
	`pulled_at` text NOT NULL,
	`rows_charged` integer NOT NULL,
	`kind` text NOT NULL,
	`target` text NOT NULL,
	`source` text NOT NULL,
	`cache_key` text
);
--> statement-breakpoint
CREATE INDEX `moz_ledger_month_idx` ON `moz_ledger` (`month`);
--> statement-breakpoint
CREATE TABLE `moz_quota` (
	`path` text PRIMARY KEY NOT NULL,
	`pulled_at` text NOT NULL,
	`payload_json` text NOT NULL
);
