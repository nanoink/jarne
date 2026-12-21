INSERT INTO jarne_monthly_prices (person_type, amount_cents)
VALUES ('PF', 100000), ('PJ', 100000)
ON CONFLICT (person_type) DO NOTHING;
