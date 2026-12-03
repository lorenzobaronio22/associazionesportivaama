CREATE TABLE `card_numerators` (
	`id` text PRIMARY KEY NOT NULL,
	`card_type` text NOT NULL,
	`next_value` integer NOT NULL,
	`deleted_at` integer,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `card_numerators_active_type_idx` ON `card_numerators` (`card_type`) WHERE "card_numerators"."deleted_at" is null;