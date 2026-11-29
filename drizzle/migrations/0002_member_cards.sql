CREATE TABLE `__new_members` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`birth_date` text,
	`birth_place` text,
	`birth_province` text,
	`birth_country` text,
	`codice_fiscale` text,
	`email` text,
	`phone` text,
	`ruolo` text DEFAULT 'socio' NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`whatsapp_group` integer DEFAULT false NOT NULL,
	`welcome_email_sent_at` text,
	`joined_at` text,
	`notes` text,
	`deleted_at` integer,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
INSERT INTO `__new_members` (`id`, `name`, `birth_date`, `birth_place`, `birth_province`, `birth_country`, `codice_fiscale`, `email`, `phone`, `ruolo`, `status`, `whatsapp_group`, `welcome_email_sent_at`, `joined_at`, `notes`, `deleted_at`, `created_at`, `updated_at`)
SELECT
	`id`,
	`name`,
	`birth_date`,
	NULL,
	NULL,
	NULL,
	`codice_fiscale`,
	`email`,
	`phone`,
	CASE `qualifica`
		WHEN 'coach' THEN 'professionista'
		WHEN 'athlete_competitive' THEN 'tesserato'
		ELSE 'socio'
	END,
	`status`,
	0,
	NULL,
	`joined_at`,
	`notes`,
	NULL,
	`created_at`,
	`updated_at`
FROM `members`;
--> statement-breakpoint
DROP TABLE `members`;
--> statement-breakpoint
ALTER TABLE `__new_members` RENAME TO `members`;
--> statement-breakpoint
CREATE INDEX `members_name_idx` ON `members` (`name`);
--> statement-breakpoint
CREATE UNIQUE INDEX `members_codice_fiscale_idx` ON `members` (`codice_fiscale`);
--> statement-breakpoint
CREATE INDEX `members_status_idx` ON `members` (`status`);
--> statement-breakpoint
CREATE TABLE `member_cards` (
	`id` text PRIMARY KEY NOT NULL,
	`member_id` text NOT NULL,
	`type` text NOT NULL,
	`tier` text,
	`card_number` text,
	`issued_on` text,
	`expires_on` text NOT NULL,
	`amount_cents` integer,
	`fee_cents` integer,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`member_id`) REFERENCES `members`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `member_cards_member_idx` ON `member_cards` (`member_id`,`type`);
--> statement-breakpoint
CREATE INDEX `member_cards_expiry_idx` ON `member_cards` (`expires_on`);
