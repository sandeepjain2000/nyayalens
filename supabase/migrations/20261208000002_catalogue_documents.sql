-- NyayaLens curated catalogue, document register, analyses, storage configuration.
--
--   * cases.record holds the same JSON shape as the bundled case files, so the website renders database cases with the
--     existing pages. Only an authorised administrator can create or change cases (RPCs below check the role server-side).
--   * documents stores metadata and Google Drive file IDs, never file contents. Drive IDs are readable only by admins:
--     the public sees the masked view public_documents.
--   * Privileged writes from Google Apps Script arrive through an Edge Function that calls the service_* functions with
--     the service role. Those functions are NOT executable by anon or authenticated users.
-- Depends on 20261208000001_community_core.sql.

create table public.cases (
  id text primary key check (id ~ '^[a-z0-9][a-z0-9-]{2,90}$'),
  region text not null check (region in ('IN-MH', 'US-CA')),
  title text not null check (char_length(title) between 3 and 400),
  record jsonb not null,
  status text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index cases_status_region on public.cases (status, region);

create table public.case_links (
  id uuid primary key default gen_random_uuid(),
  from_case text not null references public.cases (id) on delete cascade,
  to_case text not null references public.cases (id) on delete cascade,
  relation text not null check (relation in ('appeal-from', 'same-matter', 'related')),
  status text not null check (status in ('verified', 'suggested', 'admin-confirmed')),
  note text check (char_length(note) <= 500),
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  constraint case_links_distinct check (from_case <> to_case),
  constraint case_links_unique unique (from_case, to_case, relation)
);

create table public.documents (
  id uuid primary key default gen_random_uuid(),
  case_id text references public.cases (id) on delete set null,
  court text, jurisdiction text, bench_district text, case_title text, case_number text, parties text,
  document_type text check (document_type in ('final-judgment', 'interim-order', 'procedural-order', 'petition', 'legislation', 'other')),
  judgment_date date,
  source_url text check (source_url is null or source_url ~ '^https://'),
  drive_file_id text check (drive_file_id is null or drive_file_id ~ '^[A-Za-z0-9_-]{10,120}$'),
  drive_folder_id text check (drive_folder_id is null or drive_folder_id ~ '^[A-Za-z0-9_-]{10,120}$'),
  mime_type text, file_size bigint check (file_size is null or file_size >= 0),
  content_hash text check (content_hash is null or content_hash ~ '^[a-f0-9]{32,128}$'),
  retrieval_date timestamptz,
  provenance text not null default 'official' check (provenance in ('official', 'user-uploaded', 'extracted-text', 'ai-generated')),
  text_extraction_status text not null default 'pending' check (text_extraction_status in ('pending', 'done', 'failed', 'needs-ocr')),
  extracted_text_file_id text check (extracted_text_file_id is null or extracted_text_file_id ~ '^[A-Za-z0-9_-]{10,120}$'),
  ai_processing_status text not null default 'pending' check (ai_processing_status in ('pending', 'running', 'done', 'failed')),
  availability_status text not null default 'stored' check (availability_status in ('stored', 'source-only', 'unavailable')),
  verification_status text not null default 'unverified' check (verification_status in ('unverified', 'verified')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index documents_content_hash_unique on public.documents (content_hash) where content_hash is not null;
create unique index documents_drive_file_unique on public.documents (drive_file_id) where drive_file_id is not null;
create unique index documents_source_only_unique on public.documents (source_url) where source_url is not null and drive_file_id is null;
create index documents_court on public.documents (court);
create index documents_case_number on public.documents (case_number);
create index documents_title on public.documents (lower(case_title));
create index documents_date on public.documents (judgment_date);
create index documents_type on public.documents (document_type);
create index documents_case on public.documents (case_id);

create table public.analyses (
  id uuid primary key default gen_random_uuid(),
  case_id text not null references public.cases (id) on delete cascade,
  document_id uuid references public.documents (id) on delete set null,
  model text not null,
  status text not null default 'draft' check (status in ('draft', 'published')),
  content jsonb not null,          -- observations; stored separately from the judgment
  refs jsonb not null default '[]'::jsonb,
  dropped_count integer not null default 0,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now()
);
create index analyses_case on public.analyses (case_id, created_at desc);

create table public.storage_config (
  id smallint primary key default 1 check (id = 1),
  root_folder_id text check (root_folder_id is null or root_folder_id ~ '^[A-Za-z0-9_-]{10,120}$'),
  owner_label text check (char_length(owner_label) <= 120),   -- a human label such as "personal account A"; never a credential
  apps_script_status text not null default 'unconfigured' check (apps_script_status in ('unconfigured', 'configured', 'authorised', 'error')),
  last_collection_at timestamptz,
  last_sync_at timestamptz,
  notes text check (char_length(notes) <= 1000),
  updated_at timestamptz not null default now()
);
insert into public.storage_config (id) values (1);

create table public.processing_jobs (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('collect', 'store', 'extract-text', 'ai-analysis', 'sync')),
  status text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed')),
  attempts integer not null default 0,
  last_error text check (char_length(last_error) <= 1000),
  document_id uuid references public.documents (id) on delete cascade,
  checkpoint jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index processing_jobs_status on public.processing_jobs (status, updated_at desc);

create table public.admin_audit (
  id bigint generated always as identity primary key,
  actor_id uuid references public.profiles (id),
  action text not null,
  target text not null,
  detail text check (char_length(detail) <= 1000),
  created_at timestamptz not null default now()
);

alter table public.cases enable row level security;
alter table public.case_links enable row level security;
alter table public.documents enable row level security;
alter table public.analyses enable row level security;
alter table public.storage_config enable row level security;
alter table public.processing_jobs enable row level security;
alter table public.admin_audit enable row level security;

create policy cases_select on public.cases for select using (status = 'published' or private.is_admin());
create policy case_links_select on public.case_links for select using (
  private.is_admin() or (status in ('verified', 'admin-confirmed')
    and exists (select 1 from public.cases c where c.id = from_case and c.status = 'published')
    and exists (select 1 from public.cases c where c.id = to_case and c.status = 'published')));
create policy documents_select_admin on public.documents for select using (private.is_admin());
create policy analyses_select on public.analyses for select using (
  private.is_admin() or (status = 'published' and exists (select 1 from public.cases c where c.id = case_id and c.status = 'published')));
create policy storage_config_select_admin on public.storage_config for select using (private.is_admin());
create policy processing_jobs_select_admin on public.processing_jobs for select using (private.is_admin());
create policy admin_audit_select_admin on public.admin_audit for select using (private.is_admin());

-- Public, masked view: no Drive IDs, no content hash, only verified documents.
create view public.public_documents as
select d.id, d.case_id, d.court, d.jurisdiction, d.bench_district, d.case_title, d.case_number, d.document_type, d.judgment_date,
       d.source_url, d.mime_type, d.file_size, d.provenance, d.availability_status, d.text_extraction_status, d.ai_processing_status, d.created_at
  from public.documents d
  join public.cases c on c.id = d.case_id
 where d.verification_status = 'verified' and c.status = 'published';

-- ---------------------------------------------------------------- validation

create function private.require_admin() returns uuid
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not private.is_admin() then raise exception 'not_allowed'; end if;
  return auth.uid();
end $$;

create function private.audit(p_action text, p_target text, p_detail text) returns void
language sql security definer set search_path = public, pg_temp as $$
  insert into public.admin_audit (actor_id, action, target, detail) values (auth.uid(), p_action, p_target, left(p_detail, 1000))
$$;

-- A case record must carry its sources and an honest verification block; the website relies on this shape.
create function private.validate_case_record(p jsonb) returns void
language plpgsql immutable as $$
begin
  if coalesce(jsonb_typeof(p), '') <> 'object' then raise exception 'invalid_case_record: not an object'; end if;
  if octet_length(p::text) > 300000 then raise exception 'invalid_case_record: too large'; end if;
  if coalesce(p ->> 'id', '') !~ '^[a-z0-9][a-z0-9-]{2,90}$' then raise exception 'invalid_case_record: bad id'; end if;
  if coalesce(p ->> 'region', '') not in ('IN-MH', 'US-CA') then raise exception 'invalid_case_record: bad region'; end if;
  if char_length(coalesce(p ->> 'title', '')) < 3 then raise exception 'invalid_case_record: missing title'; end if;
  if coalesce(jsonb_typeof(p -> 'courtIds'), '') <> 'array' or jsonb_array_length(p -> 'courtIds') = 0 then raise exception 'invalid_case_record: courtIds'; end if;
  if coalesce(jsonb_typeof(p -> 'sources'), '') <> 'array' or jsonb_array_length(p -> 'sources') = 0 then raise exception 'invalid_case_record: at least one source is required'; end if;
  if coalesce(jsonb_typeof(p -> 'timeline'), '') <> 'array' then raise exception 'invalid_case_record: timeline'; end if;
  if coalesce(jsonb_typeof(p -> 'verification'), '') <> 'object'
     or coalesce(p -> 'verification' ->> 'level', '') not in ('verified', 'partly-verified')
     or coalesce(jsonb_typeof(p -> 'verification' -> 'unverified'), '') <> 'array' then raise exception 'invalid_case_record: verification block'; end if;
  if exists (select 1 from jsonb_array_elements(p -> 'sources') s where coalesce(s ->> 'url', '') !~ '^https://') then raise exception 'invalid_case_record: source urls must be https'; end if;
end $$;

-- ---------------------------------------------------------------- admin RPCs (role checked server-side)

create function public.admin_upsert_case(p_record jsonb, p_status text default 'draft') returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_admin uuid := private.require_admin(); v_id text;
begin
  if p_status not in ('draft', 'published', 'archived') then raise exception 'invalid_input'; end if;
  perform private.validate_case_record(p_record);
  v_id := p_record ->> 'id';
  insert into public.cases (id, region, title, record, status, created_by)
  values (v_id, p_record ->> 'region', p_record ->> 'title', p_record, p_status, v_admin)
  on conflict (id) do update set region = excluded.region, title = excluded.title, record = excluded.record, status = excluded.status, updated_at = now();   -- idempotent retry
  perform private.audit('case:upsert:' || p_status, v_id, p_record ->> 'title');
  return v_id;
end $$;

create function public.admin_set_case_status(p_id text, p_status text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform private.require_admin();
  if p_status not in ('draft', 'published', 'archived') then raise exception 'invalid_input'; end if;
  update public.cases set status = p_status, updated_at = now() where id = p_id;
  if not found then raise exception 'not_found'; end if;
  perform private.audit('case:status:' || p_status, p_id, null);
end $$;

-- Removing a catalogue entry never deletes the Drive document: documents keep their row (case_id becomes null).
create function public.admin_delete_case(p_id text, p_confirm text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform private.require_admin();
  if p_confirm is distinct from p_id then raise exception 'confirmation_mismatch'; end if;
  delete from public.cases where id = p_id;
  if not found then raise exception 'not_found'; end if;
  perform private.audit('case:delete', p_id, 'catalogue entry removed; documents retained');
end $$;

create function public.admin_link_cases(p_from text, p_to text, p_relation text, p_status text, p_note text default null) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_admin uuid := private.require_admin(); v_id uuid;
begin
  insert into public.case_links (from_case, to_case, relation, status, note, created_by)
  values (p_from, p_to, p_relation, p_status, p_note, v_admin)
  on conflict (from_case, to_case, relation) do update set status = excluded.status, note = excluded.note
  returning id into v_id;
  perform private.audit('case:link:' || p_status, p_from || ' -> ' || p_to, p_relation);
  return v_id;
exception when check_violation or foreign_key_violation then raise exception 'invalid_input';
end $$;

create function public.admin_save_analysis(p_case_id text, p_document_id uuid, p_model text, p_content jsonb, p_refs jsonb default '[]'::jsonb, p_dropped integer default 0) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_admin uuid := private.require_admin(); v_id uuid;
begin
  if jsonb_typeof(p_content) not in ('object', 'array') or octet_length(p_content::text) > 400000 then raise exception 'invalid_input'; end if;
  insert into public.analyses (case_id, document_id, model, content, refs, dropped_count, created_by)
  values (p_case_id, p_document_id, left(p_model, 80), p_content, coalesce(p_refs, '[]'::jsonb), greatest(p_dropped, 0), v_admin)
  returning id into v_id;
  perform private.audit('analysis:save', p_case_id, left(p_model, 80));
  return v_id;
exception when foreign_key_violation then raise exception 'not_found';
end $$;

create function public.admin_set_analysis_status(p_id uuid, p_status text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform private.require_admin();
  if p_status not in ('draft', 'published') then raise exception 'invalid_input'; end if;
  update public.analyses set status = p_status where id = p_id;
  if not found then raise exception 'not_found'; end if;
  perform private.audit('analysis:' || p_status, p_id::text, null);
end $$;

create function public.admin_get_storage_config() returns public.storage_config
language plpgsql security definer set search_path = public, pg_temp as $$
declare v public.storage_config;
begin
  perform private.require_admin();
  select * into v from public.storage_config where id = 1;
  return v;
end $$;

create function public.admin_set_storage_config(p_root_folder_id text, p_owner_label text, p_notes text default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform private.require_admin();
  update public.storage_config set root_folder_id = nullif(btrim(p_root_folder_id), ''), owner_label = left(btrim(p_owner_label), 120),
         notes = left(p_notes, 1000), apps_script_status = case when nullif(btrim(p_root_folder_id), '') is null then 'unconfigured' else 'configured' end, updated_at = now()
   where id = 1;
  perform private.audit('storage:config', 'storage_config', coalesce(p_owner_label, ''));
exception when check_violation then raise exception 'invalid_input';
end $$;

-- ---------------------------------------------------------------- service-role-only (called by the drive-sync Edge Function)

create function public.service_upsert_document(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid; v_dup uuid; v_created boolean := false;
begin
  -- idempotent: the same content hash, Drive file ID, or source-only URL always resolves to the same row
  if nullif(p ->> 'content_hash', '') is not null then select id into v_id from public.documents where content_hash = p ->> 'content_hash'; end if;
  if v_id is null and nullif(p ->> 'drive_file_id', '') is not null then select id into v_id from public.documents where drive_file_id = p ->> 'drive_file_id'; end if;
  if v_id is null and nullif(p ->> 'source_url', '') is not null and nullif(p ->> 'drive_file_id', '') is null then
    select id into v_id from public.documents where source_url = p ->> 'source_url' and drive_file_id is null;
  end if;
  if v_id is not null then
    update public.documents set
      case_id = coalesce(nullif(p ->> 'case_id', ''), case_id),
      drive_file_id = coalesce(nullif(p ->> 'drive_file_id', ''), drive_file_id),
      drive_folder_id = coalesce(nullif(p ->> 'drive_folder_id', ''), drive_folder_id),
      text_extraction_status = coalesce(nullif(p ->> 'text_extraction_status', ''), text_extraction_status),
      extracted_text_file_id = coalesce(nullif(p ->> 'extracted_text_file_id', ''), extracted_text_file_id),
      ai_processing_status = coalesce(nullif(p ->> 'ai_processing_status', ''), ai_processing_status),
      availability_status = coalesce(nullif(p ->> 'availability_status', ''), availability_status),
      updated_at = now()
    where id = v_id;
    v_dup := v_id;
  else
    insert into public.documents (case_id, court, jurisdiction, bench_district, case_title, case_number, parties, document_type, judgment_date, source_url,
        drive_file_id, drive_folder_id, mime_type, file_size, content_hash, retrieval_date, provenance, text_extraction_status, availability_status)
    values (nullif(p ->> 'case_id', ''), p ->> 'court', p ->> 'jurisdiction', p ->> 'bench_district', p ->> 'case_title', p ->> 'case_number', p ->> 'parties',
        nullif(p ->> 'document_type', ''), nullif(p ->> 'judgment_date', '')::date, nullif(p ->> 'source_url', ''),
        nullif(p ->> 'drive_file_id', ''), nullif(p ->> 'drive_folder_id', ''), p ->> 'mime_type', nullif(p ->> 'file_size', '')::bigint, nullif(p ->> 'content_hash', ''),
        coalesce(nullif(p ->> 'retrieval_date', '')::timestamptz, now()), coalesce(nullif(p ->> 'provenance', ''), 'official'),
        coalesce(nullif(p ->> 'text_extraction_status', ''), 'pending'), coalesce(nullif(p ->> 'availability_status', ''), 'stored'))
    returning id into v_id;
    v_created := true;
  end if;
  update public.storage_config set last_sync_at = now() where id = 1;
  return jsonb_build_object('id', v_id, 'created', v_created, 'duplicate_of', case when v_created then null else v_dup end);
end $$;

create function public.service_record_job(p_kind text, p_status text, p_document_id uuid default null, p_error text default null, p_checkpoint jsonb default null, p_job_id uuid default null) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid := p_job_id;
begin
  if v_id is not null then
    update public.processing_jobs set status = p_status, last_error = left(p_error, 1000), checkpoint = coalesce(p_checkpoint, checkpoint),
           attempts = attempts + case when p_status = 'failed' then 1 else 0 end, updated_at = now() where id = v_id;
    if found then return v_id; end if;
  end if;
  insert into public.processing_jobs (kind, status, document_id, last_error, checkpoint, attempts)
  values (p_kind, p_status, p_document_id, left(p_error, 1000), p_checkpoint, case when p_status = 'failed' then 1 else 0 end) returning id into v_id;
  return v_id;
end $$;

create function public.service_set_storage_status(p_apps_script_status text, p_collection boolean default false) returns void
language sql security definer set search_path = public, pg_temp as $$
  update public.storage_config set apps_script_status = p_apps_script_status,
         last_collection_at = case when p_collection then now() else last_collection_at end, updated_at = now() where id = 1
$$;

-- ---------------------------------------------------------------- grants

revoke all on public.cases, public.case_links, public.documents, public.analyses, public.storage_config, public.processing_jobs, public.admin_audit from anon, authenticated;
revoke all on public.public_documents from anon, authenticated;
revoke all on function private.require_admin(), private.audit(text, text, text), private.validate_case_record(jsonb) from public;

grant select on public.cases, public.case_links, public.analyses to anon, authenticated;
grant select on public.documents, public.storage_config, public.processing_jobs, public.admin_audit to authenticated;   -- RLS: admin only
grant select on public.public_documents to anon, authenticated;

revoke all on function
  public.admin_upsert_case(jsonb, text), public.admin_set_case_status(text, text), public.admin_delete_case(text, text),
  public.admin_link_cases(text, text, text, text, text), public.admin_save_analysis(text, uuid, text, jsonb, jsonb, integer),
  public.admin_set_analysis_status(uuid, text), public.admin_get_storage_config(), public.admin_set_storage_config(text, text, text),
  public.service_upsert_document(jsonb), public.service_record_job(text, text, uuid, text, jsonb, uuid), public.service_set_storage_status(text, boolean)
  from public, anon, authenticated;

grant execute on function
  public.admin_upsert_case(jsonb, text), public.admin_set_case_status(text, text), public.admin_delete_case(text, text),
  public.admin_link_cases(text, text, text, text, text), public.admin_save_analysis(text, uuid, text, jsonb, jsonb, integer),
  public.admin_set_analysis_status(uuid, text), public.admin_get_storage_config(), public.admin_set_storage_config(text, text, text)
  to authenticated;   -- each function re-checks the admin role itself
grant execute on function public.service_upsert_document(jsonb), public.service_record_job(text, text, uuid, text, jsonb, uuid),
  public.service_set_storage_status(text, boolean) to service_role;
grant select on all tables in schema public to service_role;
