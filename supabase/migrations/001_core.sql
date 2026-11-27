begin;

create schema if not exists po_app;
revoke all on schema po_app from public, anon, authenticated;

create type po_app.user_role as enum ('creator', 'approver');
create type po_app.po_status as enum ('draft', 'submitted', 'approved', 'rejected');
create type po_app.po_action as enum ('submit', 'resubmit', 'approve', 'reject');

create table po_app.user_roles (
  user_id uuid not null references auth.users(id) on delete cascade,
  role po_app.user_role not null,
  primary key (user_id, role)
);

create table po_app.purchase_orders (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references auth.users(id),
  po_number text check (btrim(po_number) <> ''),
  po_date date,
  vendor_name text,
  document_total_paise bigint check (document_total_paise >= 0),
  status po_app.po_status not null default 'draft',
  original_object_key text not null unique,
  extraction_method text not null check (
    extraction_method in ('manual', 'text_layer', 'ocr')
  ),
  created_at timestamptz not null default now()
);

create unique index purchase_orders_po_number_unique
  on po_app.purchase_orders (upper(btrim(po_number)));
create index purchase_orders_creator_idx on po_app.purchase_orders (creator_id);
create index purchase_orders_status_idx on po_app.purchase_orders (status);

create table po_app.line_items (
  po_id uuid not null references po_app.purchase_orders(id) on delete cascade,
  position integer not null check (position > 0),
  sku text not null,
  description text not null,
  quantity numeric not null check (quantity > 0),
  unit_price_paise bigint not null check (unit_price_paise > 0),
  line_total_paise bigint not null check (line_total_paise >= 0),
  primary key (po_id, position)
);

create table po_app.action_history (
  id bigint generated always as identity primary key,
  po_id uuid not null references po_app.purchase_orders(id),
  actor_id uuid not null references auth.users(id),
  action po_app.po_action not null,
  remark text,
  occurred_at timestamptz not null default now(),
  check (action <> 'reject' or nullif(btrim(remark), '') is not null)
);
create index action_history_po_idx on po_app.action_history (po_id, id);

alter table po_app.user_roles enable row level security;
alter table po_app.purchase_orders enable row level security;
alter table po_app.line_items enable row level security;
alter table po_app.action_history enable row level security;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('po-originals', 'po-originals', false, 5242880, array['application/pdf']);

commit;
