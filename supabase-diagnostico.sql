-- Diagnóstico OBD da C CAR (leitor ELM327 via Bluetooth).
-- Execute uma vez no SQL Editor DEPOIS dos demais scripts do projeto.
-- Somente usuários presentes em public.admin_users consultam e registram leituras.
-- O histórico de leituras não pode ser alterado nem excluído pela equipe:
-- ele serve como registro do estado do veículo em cada data.

create table if not exists public.diag_scans (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid references public.vehicles(id) on delete set null,
  vehicle_label text not null default '' check (length(vehicle_label) <= 200),
  plate text not null default '' check (length(plate) <= 12),
  vin text not null default '' check (length(vin) <= 25),
  odometer integer check (odometer is null or odometer >= 0),
  mil_on boolean not null default false,
  stored_codes jsonb not null default '[]'::jsonb,
  pending_codes jsonb not null default '[]'::jsonb,
  permanent_codes jsonb not null default '[]'::jsonb,
  readiness jsonb not null default '{}'::jsonb,
  live_data jsonb not null default '{}'::jsonb,
  cleared boolean not null default false,
  clear_reason text not null default '' check (length(clear_reason) <= 1000),
  protocol text not null default '' check (length(protocol) <= 120),
  adapter text not null default '' check (length(adapter) <= 120),
  simulated boolean not null default false,
  notes text not null default '' check (length(notes) <= 4000),
  created_by uuid not null default auth.uid() references auth.users(id) on delete restrict,
  created_at timestamptz not null default now()
);

create table if not exists public.diag_code_notes (
  code text primary key check (code ~ '^[PCBU][0-9A-F]{4}$'),
  title text not null default '' check (length(title) <= 200),
  note text not null default '' check (length(note) <= 4000),
  updated_by uuid not null default auth.uid() references auth.users(id) on delete restrict,
  updated_at timestamptz not null default now()
);

create index if not exists diag_scans_vehicle_idx on public.diag_scans(vehicle_id, created_at desc);
create index if not exists diag_scans_created_idx on public.diag_scans(created_at desc);
create index if not exists diag_scans_plate_idx on public.diag_scans(plate);

create or replace function public.diag_protect_scan_author()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.created_by = auth.uid();
  new.created_at = now();
  return new;
end;
$$;

create or replace function public.diag_protect_note_author()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_by = auth.uid();
  new.updated_at = now();
  new.code = upper(new.code);
  return new;
end;
$$;

drop trigger if exists diag_scans_protect_author on public.diag_scans;
create trigger diag_scans_protect_author before insert on public.diag_scans
for each row execute function public.diag_protect_scan_author();

drop trigger if exists diag_code_notes_protect_author on public.diag_code_notes;
create trigger diag_code_notes_protect_author before insert or update on public.diag_code_notes
for each row execute function public.diag_protect_note_author();

alter table public.diag_scans enable row level security;
alter table public.diag_code_notes enable row level security;

revoke all on public.diag_scans, public.diag_code_notes from anon, authenticated;
grant select, insert on public.diag_scans to authenticated;
grant select, insert, update, delete on public.diag_code_notes to authenticated;

drop policy if exists "Authorized team reads scans" on public.diag_scans;
create policy "Authorized team reads scans" on public.diag_scans
for select to authenticated using (public.is_ccar_admin());

drop policy if exists "Authorized team records scans" on public.diag_scans;
create policy "Authorized team records scans" on public.diag_scans
for insert to authenticated with check (public.is_ccar_admin());

drop policy if exists "Authorized team shares code notes" on public.diag_code_notes;
create policy "Authorized team shares code notes" on public.diag_code_notes
for all to authenticated using (public.is_ccar_admin()) with check (public.is_ccar_admin());

comment on table public.diag_scans is 'Leituras OBD feitas pela equipe. Somente inserção; não há edição nem exclusão pela equipe.';
comment on column public.diag_scans.cleared is 'Indica que os códigos foram apagados (modo 04) nesta leitura, com o motivo em clear_reason.';
comment on table public.diag_code_notes is 'Descrições e observações próprias da loja para códigos de falha.';
