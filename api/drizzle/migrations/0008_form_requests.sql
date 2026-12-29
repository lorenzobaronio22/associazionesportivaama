CREATE TABLE `form_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`project` text NOT NULL,
	`email` text NOT NULL,
	`name` text NOT NULL,
	`city` text,
	`news_opt_in` integer NOT NULL,
	`notice_version` text NOT NULL,
	`accepted_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`last_enqueued_at` text,
	`provider_id` text,
	`sent_at` text,
	CONSTRAINT "form_requests_news_opt_in_check" CHECK("form_requests"."news_opt_in" IN (0, 1)),
	CONSTRAINT "form_requests_status_check" CHECK("form_requests"."status" IN ('pending', 'sent', 'needs_review'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `form_requests_project_email_idx` ON `form_requests` (`project`,`email`);--> statement-breakpoint
CREATE INDEX `form_requests_pending` ON `form_requests` (`status`,`last_enqueued_at`);