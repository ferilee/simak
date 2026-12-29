CREATE TABLE `push_notification_events` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`user_id` bigint NOT NULL,
	`assignment_id` bigint,
	`event_key` varchar(191) NOT NULL,
	`event_type` enum('assignment_opened','deadline_24h','deadline_3h','teacher_deadline_24h','teacher_deadline_3h') NOT NULL,
	`title` varchar(160) NOT NULL,
	`body` varchar(320) NOT NULL,
	`url` varchar(512) NOT NULL,
	`tag` varchar(128) NOT NULL,
	`status` enum('pending','sent','failed','skipped') NOT NULL DEFAULT 'pending',
	`attempts` int NOT NULL DEFAULT 0,
	`last_error` varchar(500),
	`scheduled_for` datetime NOT NULL,
	`sent_at` timestamp,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `push_notification_events_id` PRIMARY KEY(`id`),
	CONSTRAINT `push_notification_events_user_key_unique` UNIQUE(`user_id`,`event_key`)
);
--> statement-breakpoint
CREATE TABLE `push_subscriptions` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`user_id` bigint NOT NULL,
	`endpoint` text NOT NULL,
	`endpoint_hash` char(64) NOT NULL,
	`p256dh` varchar(255) NOT NULL,
	`auth` varchar(255) NOT NULL,
	`user_agent` varchar(512),
	`platform` varchar(64),
	`last_seen_at` timestamp NOT NULL DEFAULT (now()),
	`disabled_at` timestamp,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `push_subscriptions_id` PRIMARY KEY(`id`),
	CONSTRAINT `push_subscriptions_endpoint_hash_unique` UNIQUE(`endpoint_hash`)
);
--> statement-breakpoint
ALTER TABLE `push_notification_events` ADD CONSTRAINT `push_notification_events_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `push_notification_events` ADD CONSTRAINT `push_notification_events_assignment_id_assignments_id_fk` FOREIGN KEY (`assignment_id`) REFERENCES `assignments`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `push_subscriptions` ADD CONSTRAINT `push_subscriptions_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `push_notification_events_due_idx` ON `push_notification_events` (`status`,`scheduled_for`);--> statement-breakpoint
CREATE INDEX `push_notification_events_assignment_idx` ON `push_notification_events` (`assignment_id`,`event_type`);--> statement-breakpoint
CREATE INDEX `push_subscriptions_user_idx` ON `push_subscriptions` (`user_id`,`disabled_at`);