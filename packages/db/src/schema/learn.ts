import { sql } from "drizzle-orm";
import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { user } from "./auth";

// GigaLearn. v1 has no tables for it: its pages run on dummy data kept in the
// browser (apps/web/src/lib/learn-mock-api.ts). These follow that file's
// shapes, in v1's column style. Its "profile banner" switch is the
// app_settings key "learn.profile_banner".

export const LEARN_CLASS_STATUS = { DRAFT: "draft", PUBLISHED: "published" } as const;
export const LEARN_JOIN_STATUS = { PENDING: "pending", APPROVED: "approved", DECLINED: "declined" } as const;

export const learnCategories = sqliteTable("learn_categories", {
	id: text("id").primaryKey(), // a slug, e.g. "workshop"
	name: text("name").notNull(),
	sortOrder: integer("sort_order").notNull().default(0),
	isPublic: integer("is_public", { mode: "boolean" }).notNull().default(true),
	createdAt: text("created_at")
		.default(sql`(datetime('now'))`)
		.notNull(),
	updatedAt: text("updated_at")
		.default(sql`(datetime('now'))`)
		.$onUpdate(() => sql`datetime('now')`)
		.notNull(),
});

export const learnClasses = sqliteTable(
	"learn_classes",
	{
		id: text("id").primaryKey(),
		categoryId: text("category_id")
			.notNull()
			.references(() => learnCategories.id, { onDelete: "restrict" }),
		title: text("title").notNull(),
		description: text("description"),
		location: text("location"),
		// Malaysia wall-clock time, "YYYY-MM-DDTHH:MM" (as typed).
		startsAt: text("starts_at"),
		endsAt: text("ends_at"),
		status: text("status").notNull().default(LEARN_CLASS_STATUS.DRAFT), // draft | published
		imageKey: text("image_key"), // storage key
		providerName: text("provider_name"),
		providerLogoKey: text("provider_logo_key"), // storage key
		level: text("level"), // beginner | intermediate | advanced
		duration: text("duration"),
		badge: text("badge"),
		priceSen: integer("price_sen"), // null = no price shown
		createdAt: text("created_at")
			.default(sql`(datetime('now'))`)
			.notNull(),
		updatedAt: text("updated_at")
			.default(sql`(datetime('now'))`)
			.$onUpdate(() => sql`datetime('now')`)
			.notNull(),
	},
	(table) => [index("learn_classes_category_idx").on(table.categoryId), index("learn_classes_status_idx").on(table.status)],
);

export const learnClassSpeakers = sqliteTable(
	"learn_class_speakers",
	{
		id: text("id").primaryKey(),
		classId: text("class_id")
			.notNull()
			.references(() => learnClasses.id, { onDelete: "cascade" }),
		name: text("name").notNull(),
		title: text("title"),
		photoKey: text("photo_key"), // storage key
		sortOrder: integer("sort_order").notNull().default(0),
	},
	(table) => [index("learn_class_speakers_class_idx").on(table.classId)],
);

export const learnJoinRequests = sqliteTable(
	"learn_join_requests",
	{
		id: text("id").primaryKey(),
		classId: text("class_id")
			.notNull()
			.references(() => learnClasses.id, { onDelete: "cascade" }),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		affiliation: text("affiliation"), // petronas | non-petronas
		status: text("status").notNull().default(LEARN_JOIN_STATUS.PENDING), // pending | approved | declined
		ticketId: text("ticket_id").unique(), // the entry pass, "JGL-XXXXXX"
		requestedAt: text("requested_at")
			.default(sql`(datetime('now'))`)
			.notNull(),
		decidedAt: text("decided_at"),
		decidedByAdminId: text("decided_by_admin_id").references(() => user.id, { onDelete: "set null" }),
		checkedInAt: text("checked_in_at"),
	},
	(table) => [
		uniqueIndex("learn_join_requests_class_user_unique").on(table.classId, table.userId),
		index("learn_join_requests_user_idx").on(table.userId),
	],
);
