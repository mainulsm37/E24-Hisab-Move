CREATE TABLE IF NOT EXISTS qr_demo_payments (
  payment_id TEXT PRIMARY KEY,
  application_reference TEXT NOT NULL,
  account_id TEXT NOT NULL DEFAULT '',
  owner_uid TEXT NOT NULL,
  business_name TEXT NOT NULL DEFAULT '',
  amount REAL NOT NULL CHECK (amount >= 1 AND amount <= 1000000),
  currency TEXT NOT NULL DEFAULT 'BDT',
  method TEXT NOT NULL CHECK (method IN ('BKASH_DEMO', 'NAGAD_DEMO', 'BANK_DEMO')),
  mode TEXT NOT NULL DEFAULT 'DEMO' CHECK (mode = 'DEMO'),
  status TEXT NOT NULL CHECK (status IN ('PENDING', 'SUCCESS', 'FAILED')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  completed_at TEXT,
  demo_notice TEXT NOT NULL DEFAULT 'DEMO_ONLY_NO_REAL_MONEY'
);
CREATE INDEX IF NOT EXISTS idx_qr_demo_payments_owner_created
  ON qr_demo_payments(owner_uid, created_at DESC);
