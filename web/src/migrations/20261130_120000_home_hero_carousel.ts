import { type MigrateUpArgs, type MigrateDownArgs, sql } from '@payloadcms/db-sqlite'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.run(sql`CREATE TABLE \`site_settings_hero_images\` (
    \`_order\` integer NOT NULL,
    \`_parent_id\` integer NOT NULL,
    \`id\` text PRIMARY KEY NOT NULL,
    \`image_id\` integer,
    \`album_id\` integer,
    \`orientation\` text DEFAULT 'auto',
    FOREIGN KEY (\`image_id\`) REFERENCES \`media\`(\`id\`) ON UPDATE no action ON DELETE set null,
    FOREIGN KEY (\`album_id\`) REFERENCES \`albums\`(\`id\`) ON UPDATE no action ON DELETE set null,
    FOREIGN KEY (\`_parent_id\`) REFERENCES \`site_settings\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );`)
  await db.run(sql`CREATE INDEX \`site_settings_hero_images_order_idx\` ON \`site_settings_hero_images\` (\`_order\`);`)
  await db.run(sql`CREATE INDEX \`site_settings_hero_images_parent_id_idx\` ON \`site_settings_hero_images\` (\`_parent_id\`);`)
  await db.run(sql`CREATE INDEX \`site_settings_hero_images_image_idx\` ON \`site_settings_hero_images\` (\`image_id\`);`)
  await db.run(sql`CREATE INDEX \`site_settings_hero_images_album_idx\` ON \`site_settings_hero_images\` (\`album_id\`);`)

  await db.run(sql`CREATE TABLE \`_site_settings_v_version_hero_images\` (
    \`_order\` integer NOT NULL,
    \`_parent_id\` integer NOT NULL,
    \`id\` integer PRIMARY KEY NOT NULL,
    \`image_id\` integer,
    \`album_id\` integer,
    \`orientation\` text DEFAULT 'auto',
    \`_uuid\` text,
    FOREIGN KEY (\`image_id\`) REFERENCES \`media\`(\`id\`) ON UPDATE no action ON DELETE set null,
    FOREIGN KEY (\`album_id\`) REFERENCES \`albums\`(\`id\`) ON UPDATE no action ON DELETE set null,
    FOREIGN KEY (\`_parent_id\`) REFERENCES \`_site_settings_v\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );`)
  await db.run(sql`CREATE INDEX \`_site_settings_v_version_hero_images_order_idx\` ON \`_site_settings_v_version_hero_images\` (\`_order\`);`)
  await db.run(sql`CREATE INDEX \`_site_settings_v_version_hero_images_parent_id_idx\` ON \`_site_settings_v_version_hero_images\` (\`_parent_id\`);`)
  await db.run(sql`CREATE INDEX \`_site_settings_v_version_hero_images_image_idx\` ON \`_site_settings_v_version_hero_images\` (\`image_id\`);`)
  await db.run(sql`CREATE INDEX \`_site_settings_v_version_hero_images_album_idx\` ON \`_site_settings_v_version_hero_images\` (\`album_id\`);`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.run(sql`DROP TABLE \`_site_settings_v_version_hero_images\`;`)
  await db.run(sql`DROP TABLE \`site_settings_hero_images\`;`)
}
