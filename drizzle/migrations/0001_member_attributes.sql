ALTER TABLE `members` ADD `birth_date` text;--> statement-breakpoint
ALTER TABLE `members` ADD `email` text;--> statement-breakpoint
ALTER TABLE `members` ADD `phone` text;--> statement-breakpoint
ALTER TABLE `members` ADD `codice_fiscale` text;--> statement-breakpoint
ALTER TABLE `members` ADD `qualifica` text DEFAULT 'athlete_practitioner' NOT NULL;--> statement-breakpoint
ALTER TABLE `members` ADD `status` text DEFAULT 'active' NOT NULL;--> statement-breakpoint
ALTER TABLE `members` ADD `joined_at` text DEFAULT (date('now')) NOT NULL;--> statement-breakpoint
ALTER TABLE `members` ADD `notes` text;--> statement-breakpoint
CREATE INDEX `members_name_idx` ON `members` (`name`);--> statement-breakpoint
CREATE UNIQUE INDEX `members_codice_fiscale_idx` ON `members` (`codice_fiscale`);