-- The language of the app. Empty = the language of the browser.
ALTER TABLE "users" ADD COLUMN "language" TEXT;

-- Whoever used the app before this update used it in English, and the categories are stored in English.
UPDATE "users" SET "language" = 'en';
