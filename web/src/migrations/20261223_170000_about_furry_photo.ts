import { type MigrateUpArgs, type MigrateDownArgs, sql } from '@payloadcms/db-sqlite'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.run(sql`ALTER TABLE \`site_settings\` ADD \`about_furry_photo_id\` integer REFERENCES media(id);`)
  await db.run(sql`CREATE INDEX \`site_settings_about_furry_photo_idx\` ON \`site_settings\` (\`about_furry_photo_id\`);`)

  await db.run(sql`ALTER TABLE \`_site_settings_v\` ADD \`version_about_furry_photo_id\` integer REFERENCES media(id);`)
  await db.run(sql`CREATE INDEX \`_site_settings_v_version_version_about_furry_photo_idx\` ON \`_site_settings_v\` (\`version_about_furry_photo_id\`);`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.run(sql`DROP INDEX \`_site_settings_v_version_version_about_furry_photo_idx\`;`)
  await db.run(sql`DROP INDEX \`site_settings_about_furry_photo_idx\`;`)
}
