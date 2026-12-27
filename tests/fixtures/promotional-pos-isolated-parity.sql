-- TEST ENVIRONMENT ONLY: additive parity for thqhyetvxledlgjdtmzp.
-- Do not install on the principal project as a promotional migration.
alter table public.artessencia_v1_orders add column if not exists client_id uuid;
alter table public.artessencia_v1_orders add column if not exists order_date date;
alter table public.artessencia_v1_orders add column if not exists due_at timestamptz;
alter table public.artessencia_v1_orders add column if not exists subtotal numeric;
alter table public.artessencia_v1_orders add column if not exists notes text;
alter table public.artessencia_v1_orders add column if not exists created_at timestamptz default now();
alter table public.artessencia_v1_orders add column if not exists updated_at timestamptz default now();
