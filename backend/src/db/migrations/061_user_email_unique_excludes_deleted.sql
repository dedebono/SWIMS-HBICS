-- 061: unique (tenant_id, email) hanya berlaku untuk user aktif.
--
-- Sebelumnya constraint users_tenant_id_email_key (UNIQUE tenant_id, email)
-- mencakup SEMUA baris, termasuk yang soft-deleted. Akibatnya user yang
-- di-delete (soft) lalu dibuat ulang dengan email sama selalu kena:
--   duplicate key value violates unique constraint "users_tenant_id_email_key"
--
-- Solusi: ganti constraint dengan partial unique index yang hanya menghitung
-- baris aktif (deleted_at IS NULL). Nama index dipertahankan sama dengan nama
-- constraint lama agar error handling aplikasi (kode 23505 / nama constraint)
-- tetap konsisten. Idempotent — aman dijalankan ulang.

ALTER TABLE users DROP CONSTRAINT IF EXISTS users_tenant_id_email_key;

CREATE UNIQUE INDEX IF NOT EXISTS users_tenant_id_email_key
  ON users (tenant_id, email)
  WHERE deleted_at IS NULL;
