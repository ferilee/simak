ALTER TABLE `push_notification_events` MODIFY COLUMN `event_type` enum('assignment_opened','deadline_24h','deadline_3h','teacher_deadline_24h','teacher_deadline_3h','test') NOT NULL;--> statement-breakpoint
ALTER TABLE `push_notification_events` ADD `read_at` timestamp;--> statement-breakpoint
ALTER TABLE `push_notification_events` ADD `dismissed_at` timestamp;--> statement-breakpoint
CREATE INDEX `push_notification_events_inbox_idx` ON `push_notification_events` (`user_id`,`dismissed_at`,`scheduled_for`);