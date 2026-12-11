import { member } from "@jobgiga-app/db/schema/auth";
import { type SQL, sql } from "drizzle-orm";

/**
 * v1 lets a company list someone as a teammate with no access at all
 * (member.role and access_level both "none", status still "active"). They
 * must never count as a teammate here: shared/team-roles.ts would otherwise
 * read an unknown role as Admin.
 *
 * Written as plain SQL, with no bound values: D1 allows 100 per query and
 * some callers already fill most of that with an ID list.
 */
export function hasCompanyAccess(): SQL {
	return sql`(${member.accessLevel} in ('owner', 'admin', 'hiring_manager', 'panel') or lower(${member.role}) in ('hr manager', 'hr staff', 'panelist'))`;
}
