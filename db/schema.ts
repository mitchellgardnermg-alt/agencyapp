import {sql} from "drizzle-orm"; import {integer,sqliteTable,text} from "drizzle-orm/sqlite-core";
export const agencyState=sqliteTable("agency_state",{id:integer("id").primaryKey({autoIncrement:true}),agencyId:text("agency_id").notNull(),userId:text("user_id").notNull(),data:text("data").notNull().default("{}"),updatedAt:text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`)});
