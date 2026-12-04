-- seo.uno P1: optional demo projects for the shared Access workspace.
-- Idempotent. Run ONLY after `wrangler d1 migrations apply DB --remote` has
-- created the schema, and only with `wrangler d1 execute` (never by hand via API):
--   wrangler d1 execute DB --remote -c deploy/seo-uno/wrangler.app.jsonc \
--     --file deploy/seo-uno/seed-projects.sql
-- The shared-workspace org is also created automatically on the first
-- Cloudflare Access login; inserting it here is harmless (INSERT OR IGNORE).

INSERT OR IGNORE INTO organization (id, name, slug, created_at)
VALUES ('shared-workspace', 'Shared organization', 'shared-workspace',
        CAST(strftime('%s', 'now') AS INTEGER) * 1000);

INSERT INTO projects (id, organization_id, name, domain, brand_name)
SELECT lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' ||
       substr(lower(hex(randomblob(2))), 2) || '-a' ||
       substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6))),
       'shared-workspace', 'Thankful Vibe', 'thankfulvibe.com', 'Thankful Vibe'
WHERE NOT EXISTS (SELECT 1 FROM projects
  WHERE organization_id = 'shared-workspace' AND domain = 'thankfulvibe.com');

INSERT INTO projects (id, organization_id, name, domain, brand_name)
SELECT lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' ||
       substr(lower(hex(randomblob(2))), 2) || '-a' ||
       substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6))),
       'shared-workspace', 'Invent Media', 'invent.media', 'Invent Media'
WHERE NOT EXISTS (SELECT 1 FROM projects
  WHERE organization_id = 'shared-workspace' AND domain = 'invent.media');

INSERT INTO projects (id, organization_id, name, domain, brand_name)
SELECT lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' ||
       substr(lower(hex(randomblob(2))), 2) || '-a' ||
       substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6))),
       'shared-workspace', 'seo.uno', 'seo.uno', 'seo.uno'
WHERE NOT EXISTS (SELECT 1 FROM projects
  WHERE organization_id = 'shared-workspace' AND domain = 'seo.uno');
