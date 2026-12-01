CREATE TABLE `editions` (
	`id` text PRIMARY KEY NOT NULL,
	`service_id` text NOT NULL,
	`starts_on` text NOT NULL,
	`ends_on` text,
	`location` text,
	`issuer` text,
	`price_cents` integer,
	`notes` text,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`service_id`) REFERENCES `services`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `editions_service_idx` ON `editions` (`service_id`,`starts_on`);--> statement-breakpoint
CREATE INDEX `editions_start_idx` ON `editions` (`starts_on`);--> statement-breakpoint
CREATE TABLE `participations` (
	`id` text PRIMARY KEY NOT NULL,
	`edition_id` text NOT NULL,
	`member_id` text NOT NULL,
	`contribution_kind` text DEFAULT 'standard' NOT NULL,
	`amount_cents` integer,
	`vat_regime` text,
	`vat_basis` text,
	`cancelled_at` integer,
	`notes` text,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`edition_id`) REFERENCES `editions`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`member_id`) REFERENCES `members`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `participations_edition_member_idx` ON `participations` (`edition_id`,`member_id`) WHERE "participations"."cancelled_at" is null;--> statement-breakpoint
CREATE INDEX `participations_member_idx` ON `participations` (`member_id`);--> statement-breakpoint
CREATE TABLE `services` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`category` text NOT NULL,
	`description` text,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `services_category_idx` ON `services` (`category`,`name`);