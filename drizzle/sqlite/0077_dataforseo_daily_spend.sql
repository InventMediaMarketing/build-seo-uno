CREATE TABLE `dataforseo_daily_spend` (
	`date` text PRIMARY KEY NOT NULL,
	`spent_usd` real NOT NULL,
	`reserved_usd` real NOT NULL,
	`requests` integer NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `dataforseo_daily_reservations` (
	`id` text PRIMARY KEY NOT NULL,
	`date` text NOT NULL,
	`estimate_usd` real NOT NULL,
	`status` text NOT NULL,
	`created_at` text NOT NULL,
	`settled_at` text
);
--> statement-breakpoint
CREATE INDEX `dataforseo_daily_reservations_date_idx` ON `dataforseo_daily_reservations` (`date`);
