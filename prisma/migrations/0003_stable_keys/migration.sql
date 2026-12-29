-- Two new columns, both empty-allowed. Nothing is removed and no existing value changes.

-- Which default category a category is, so that it stays that one when renamed and in every language.
ALTER TABLE "categories" ADD COLUMN "default_key" TEXT;
-- The day of month a recurring bill falls on.
ALTER TABLE "recurring_rules" ADD COLUMN "anchor_day" INTEGER;

-- Existing categories that still carry a default name, in any of the ten languages.
UPDATE "categories" SET "default_key" = d.key FROM (VALUES
  ('salary', 'Salary'), ('salary', '工资'), ('salary', 'Salario'), ('salary', 'Salário'), ('salary', 'Gehalt'), ('salary', 'Salaire'), ('salary', 'Stipendio'), ('salary', '給与'), ('salary', 'Зарплата'), ('salary', 'वेतन'),
  ('rent', 'Rent'), ('rent', '房租'), ('rent', 'Alquiler'), ('rent', 'Aluguel'), ('rent', 'Miete'), ('rent', 'Loyer'), ('rent', 'Affitto'), ('rent', '家賃'), ('rent', 'Аренда'), ('rent', 'किराया'),
  ('groceries', 'Groceries'), ('groceries', '食品杂货'), ('groceries', 'Supermercado'), ('groceries', 'Mercado'), ('groceries', 'Lebensmittel'), ('groceries', 'Courses'), ('groceries', 'Spesa alimentare'), ('groceries', '食料品'), ('groceries', 'Продукты'), ('groceries', 'किराना'),
  ('utilities', 'Utilities'), ('utilities', '水电燃气'), ('utilities', 'Suministros'), ('utilities', 'Contas de casa'), ('utilities', 'Nebenkosten'), ('utilities', 'Charges'), ('utilities', 'Utenze'), ('utilities', '水道光熱費'), ('utilities', 'Коммунальные услуги'), ('utilities', 'बिजली-पानी'),
  ('transport', 'Transport'), ('transport', '交通'), ('transport', 'Transporte'), ('transport', 'Verkehr'), ('transport', 'Transports'), ('transport', 'Trasporti'), ('transport', '交通費'), ('transport', 'Транспорт'), ('transport', 'परिवहन'),
  ('health', 'Health'), ('health', '健康'), ('health', 'Salud'), ('health', 'Saúde'), ('health', 'Gesundheit'), ('health', 'Santé'), ('health', 'Salute'), ('health', 'Здоровье'), ('health', 'सेहत'),
  ('dining', 'Dining Out'), ('dining', '外出就餐'), ('dining', 'Restaurantes'), ('dining', 'Essen gehen'), ('dining', 'Restaurants'), ('dining', 'Ristoranti'), ('dining', '外食'), ('dining', 'Кафе и рестораны'), ('dining', 'बाहर खाना'),
  ('entertainment', 'Entertainment'), ('entertainment', '娱乐'), ('entertainment', 'Ocio'), ('entertainment', 'Lazer'), ('entertainment', 'Unterhaltung'), ('entertainment', 'Loisirs'), ('entertainment', 'Svago'), ('entertainment', '娯楽'), ('entertainment', 'Развлечения'), ('entertainment', 'मनोरंजन'),
  ('shopping', 'Shopping'), ('shopping', '购物'), ('shopping', 'Compras'), ('shopping', 'Einkaufen'), ('shopping', '買い物'), ('shopping', 'Покупки'), ('shopping', 'खरीदारी'),
  ('subscriptions', 'Subscriptions'), ('subscriptions', '订阅'), ('subscriptions', 'Suscripciones'), ('subscriptions', 'Assinaturas'), ('subscriptions', 'Abos'), ('subscriptions', 'Abonnements'), ('subscriptions', 'Abbonamenti'), ('subscriptions', '定期購読'), ('subscriptions', 'Подписки'), ('subscriptions', 'सब्सक्रिप्शन'),
  ('travel', 'Travel'), ('travel', '旅行'), ('travel', 'Viajes'), ('travel', 'Viagens'), ('travel', 'Reisen'), ('travel', 'Voyages'), ('travel', 'Viaggi'), ('travel', 'Путешествия'), ('travel', 'यात्रा'),
  ('savings', 'Savings'), ('savings', '储蓄'), ('savings', 'Ahorro'), ('savings', 'Poupança'), ('savings', 'Sparen'), ('savings', 'Épargne'), ('savings', 'Risparmi'), ('savings', '貯蓄'), ('savings', 'Сбережения'), ('savings', 'बचत'),
  ('transfers', 'Transfers'), ('transfers', '转账'), ('transfers', 'Transferencias'), ('transfers', 'Transferências'), ('transfers', 'Umbuchungen'), ('transfers', 'Virements'), ('transfers', 'Giroconti'), ('transfers', '振替'), ('transfers', 'Переводы'), ('transfers', 'ट्रांसफ़र')
) AS d(key, name)
WHERE "categories"."name" = d.name;

-- Existing bills whose stored date says the day. A month end before the 31st may stand in for a later day,
-- so it stays empty and is read from the bookings.
UPDATE "recurring_rules" SET "anchor_day" = EXTRACT(DAY FROM "next_date")::int
WHERE "cadence" <> 'WEEKLY'
  AND (EXTRACT(DAY FROM "next_date") = 31 OR "next_date" <> (date_trunc('month', "next_date") + INTERVAL '1 month - 1 day')::date);
