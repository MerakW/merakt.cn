import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-sqlite'

/** Feature switches are additive; existing content tables are untouched. */
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.run(sql`CREATE TABLE \`feature_flags\` (
  	\`id\` integer PRIMARY KEY NOT NULL,
  	\`updated_at\` text,
  	\`created_at\` text
  );
  `)
  await db.run(sql`CREATE TABLE \`feature_flags_flags\` (
  	\`_order\` integer NOT NULL,
  	\`_parent_id\` integer NOT NULL,
  	\`id\` text PRIMARY KEY NOT NULL,
  	\`key\` text NOT NULL,
  	\`label\` text,
  	\`note\` text,
  	\`production\` integer DEFAULT false,
  	\`beta\` integer DEFAULT true,
  	FOREIGN KEY (\`_parent_id\`) REFERENCES \`feature_flags\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`feature_flags_flags_order_idx\` ON \`feature_flags_flags\` (\`_order\`);`)
  await db.run(sql`CREATE INDEX \`feature_flags_flags_parent_id_idx\` ON \`feature_flags_flags\` (\`_parent_id\`);`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.run(sql`DROP TABLE \`feature_flags_flags\`;`)
  await db.run(sql`DROP TABLE \`feature_flags\`;`)
}
