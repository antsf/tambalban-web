-- Stored image URLs point at the workers.dev host, which XL blocks (ADR 0001). Point them at the custom domain.
UPDATE tambal_ban SET image_url = REPLACE(image_url, 'https://tambalban-web.antsf.workers.dev/', 'https://tambalban.antasofa.my.id/')
WHERE image_url LIKE 'https://tambalban-web.antsf.workers.dev/%';
UPDATE users SET avatar_url = REPLACE(avatar_url, 'https://tambalban-web.antsf.workers.dev/', 'https://tambalban.antasofa.my.id/')
WHERE avatar_url LIKE 'https://tambalban-web.antsf.workers.dev/%';
