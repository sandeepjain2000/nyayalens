-- NyayaLens community module: profiles, discussions, comments, reactions, notifications, reports, moderation.
--
-- DESIGN
--   * Reads: row level security (RLS) on every table, plus three masked public views (author names, no private data).
--   * Writes: NO insert/update/delete policies for clients. Every write goes through a SECURITY DEFINER function
--     (RPC) that checks the signed-in user, account status, CAPTCHA pass, rate limits and input length. This is what
--     makes server-side CAPTCHA and rate limiting enforceable even though the site itself is static.
--   * Roles: user (default) / moderator / admin. A user can never change their own role: there is no UPDATE policy on
--     profiles and no function that lets a non-admin change roles. The first admin is set by the project owner in the
--     SQL editor (see docs/SETUP.md).
--   * No email is copied into public tables. Email stays in auth.users, which is not exposed through the API.
-- Run on Supabase (Postgres 15+). Requires the standard Supabase `auth` schema and the roles anon, authenticated, service_role.

create schema if not exists private;
grant usage on schema private to anon, authenticated, service_role;

-- ---------------------------------------------------------------- tables

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null,
  display_name_confirmed boolean not null default false,
  avatar_url text check (avatar_url is null or avatar_url ~ '^https://'),
  show_avatar boolean not null default false,
  role text not null default 'user' check (role in ('user', 'moderator', 'admin')),
  account_status text not null default 'active' check (account_status in ('active', 'suspended')),
  created_at timestamptz not null default now(),
  constraint display_name_len check (char_length(display_name) between 3 and 40),
  constraint display_name_no_markup check (display_name !~ '[<>@]')
);
create unique index profiles_display_name_ci on public.profiles (lower(display_name));

create table public.categories (
  id smallint generated always as identity primary key,
  slug text not null unique check (slug ~ '^[a-z0-9-]{3,60}$'),
  name text not null check (char_length(name) between 3 and 80),
  description text not null default '' check (char_length(description) <= 400),
  display_order smallint not null default 100,
  is_active boolean not null default true
);

create table public.discussions (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 5 and 200),
  body text not null check (char_length(body) between 10 and 10000),
  category_id smallint not null references public.categories (id),
  region text not null default 'IN-MH' check (region in ('IN-MH', 'US-CA')),
  judgment_ref text check (char_length(judgment_ref) <= 120),
  judgment_title text check (char_length(judgment_title) <= 300),
  court_label text check (char_length(court_label) <= 120),
  paragraph_ref text check (char_length(paragraph_ref) <= 60),
  observation_ref text check (char_length(observation_ref) <= 120),
  provisions text[] not null default '{}' check (cardinality(provisions) <= 10),
  citations text[] not null default '{}' check (cardinality(citations) <= 10),
  author_id uuid not null references public.profiles (id),
  status text not null default 'published' check (status in ('published', 'hidden', 'locked', 'deleted')),
  comment_count integer not null default 0,
  support_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_activity_at timestamptz not null default now()
);
create index discussions_status_activity on public.discussions (status, last_activity_at desc);
create index discussions_created on public.discussions (created_at desc);
create index discussions_category on public.discussions (category_id, created_at desc);
create index discussions_judgment on public.discussions (judgment_ref) where judgment_ref is not null;
create index discussions_observation on public.discussions (observation_ref) where observation_ref is not null;
create index discussions_author on public.discussions (author_id);

create table public.comments (
  id uuid primary key default gen_random_uuid(),
  discussion_id uuid not null references public.discussions (id) on delete cascade,
  parent_id uuid references public.comments (id) on delete cascade,
  depth smallint not null default 0 check (depth between 0 and 5),
  author_id uuid not null references public.profiles (id),
  body text not null check (char_length(body) between 1 and 5000),
  stance text check (stance in ('support', 'challenge', 'supplement')),
  paragraph_ref text check (char_length(paragraph_ref) <= 60),
  status text not null default 'published' check (status in ('published', 'hidden', 'removed', 'deleted')),
  support_count integer not null default 0,
  edited boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index comments_discussion on public.comments (discussion_id, created_at);
create index comments_parent on public.comments (parent_id);
create index comments_author on public.comments (author_id);

create table public.reactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  discussion_id uuid references public.discussions (id) on delete cascade,
  comment_id uuid references public.comments (id) on delete cascade,
  kind text not null check (kind in ('support', 'like')),
  created_at timestamptz not null default now(),
  constraint reaction_one_target check ((discussion_id is null) <> (comment_id is null))
);
create unique index reactions_unique_discussion on public.reactions (user_id, discussion_id, kind) where discussion_id is not null;
create unique index reactions_unique_comment on public.reactions (user_id, comment_id, kind) where comment_id is not null;

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.profiles (id) on delete cascade,
  actor_id uuid references public.profiles (id) on delete set null,
  type text not null check (type in ('reply', 'comment', 'reaction')),
  discussion_id uuid references public.discussions (id) on delete cascade,
  comment_id uuid references public.comments (id) on delete cascade,
  message text not null,
  read boolean not null default false,
  created_at timestamptz not null default now()
);
create index notifications_recipient on public.notifications (recipient_id, read, created_at desc);

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles (id) on delete cascade,
  discussion_id uuid references public.discussions (id) on delete cascade,
  comment_id uuid references public.comments (id) on delete cascade,
  reason text not null check (reason in ('spam', 'harassment', 'personal-attack', 'misleading-legal-information', 'inappropriate-content', 'other')),
  description text not null default '' check (char_length(description) <= 2000),
  status text not null default 'open' check (status in ('open', 'resolved', 'dismissed')),
  resolution_note text check (char_length(resolution_note) <= 1000),
  resolved_by uuid references public.profiles (id),
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  constraint report_one_target check ((discussion_id is null) <> (comment_id is null))
);
create unique index reports_one_open_per_target on public.reports (reporter_id, coalesce(discussion_id, comment_id)) where status = 'open';
create index reports_status on public.reports (status, created_at desc);

create table public.moderation_log (
  id bigint generated always as identity primary key,
  actor_id uuid not null references public.profiles (id),
  action text not null,
  target_type text not null,
  target_id text not null,
  note text check (char_length(note) <= 1000),
  created_at timestamptz not null default now()
);

create table public.abuse_events (
  id bigint generated always as identity primary key,
  user_id uuid,
  kind text not null,
  detail text check (char_length(detail) <= 300),
  created_at timestamptz not null default now()
);

create table public.rate_limit_events (
  id bigint generated always as identity primary key,
  user_id uuid not null,
  action text not null,
  created_at timestamptz not null default now()
);
create index rate_limit_lookup on public.rate_limit_events (user_id, action, created_at desc);

create table public.captcha_passes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  expires_at timestamptz not null,
  uses integer not null default 0,
  max_uses integer not null default 5,
  created_at timestamptz not null default now()
);
create index captcha_passes_lookup on public.captcha_passes (user_id, expires_at desc);

create table public.app_settings (
  key text primary key,
  value jsonb not null
);
-- captcha_required: when true, create_discussion / create_comment need a server-verified Turnstile pass.
-- Set to false ONLY for local development without Turnstile.
insert into public.app_settings (key, value) values ('captcha_required', 'true'::jsonb);

-- ---------------------------------------------------------------- RLS on every table

alter table public.profiles enable row level security;
alter table public.categories enable row level security;
alter table public.discussions enable row level security;
alter table public.comments enable row level security;
alter table public.reactions enable row level security;
alter table public.notifications enable row level security;
alter table public.reports enable row level security;
alter table public.moderation_log enable row level security;
alter table public.abuse_events enable row level security;
alter table public.rate_limit_events enable row level security;
alter table public.captcha_passes enable row level security;
alter table public.app_settings enable row level security;

-- ---------------------------------------------------------------- helpers (not exposed through the API: schema "private")

create function private.my_role() returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select p.role from public.profiles p where p.id = auth.uid() and p.account_status = 'active'
$$;

create function private.is_moderator() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(private.my_role() in ('moderator', 'admin'), false)
$$;

create function private.is_admin() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(private.my_role() = 'admin', false)
$$;

create function private.require_active_user() returns uuid
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_user uuid := auth.uid(); v_status text;
begin
  if v_user is null then raise exception 'not_authenticated'; end if;
  select account_status into v_status from public.profiles where id = v_user;
  if v_status is null then raise exception 'profile_missing'; end if;
  if v_status <> 'active' then raise exception 'account_suspended'; end if;
  return v_user;
end $$;

create function private.require_posting_user() returns uuid
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_user uuid := private.require_active_user(); v_ok boolean;
begin
  select display_name_confirmed into v_ok from public.profiles where id = v_user;
  if not v_ok then raise exception 'display_name_required'; end if;
  return v_user;
end $$;

create function private.setting_bool(p_key text, p_default boolean) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select (value)::text::boolean from public.app_settings where key = p_key), p_default)
$$;

create function private.check_rate_limit(p_action text, p_max integer, p_window interval) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_user uuid := auth.uid(); v_count integer;
begin
  select count(*) into v_count from public.rate_limit_events
   where user_id = v_user and action = p_action and created_at > now() - p_window;
  if v_count >= p_max then raise exception 'rate_limited'; end if;
  insert into public.rate_limit_events (user_id, action) values (v_user, p_action);
  -- keep the table small: opportunistic cleanup of old rows for this user
  delete from public.rate_limit_events where user_id = v_user and created_at < now() - interval '2 days';
end $$;

-- A Turnstile pass is created only by the verify-turnstile Edge Function (service role) after Cloudflare confirms the token.
create function private.consume_captcha() returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid;
begin
  if not private.setting_bool('captcha_required', true) then return; end if;
  select id into v_id from public.captcha_passes
   where user_id = auth.uid() and expires_at > now() and uses < max_uses
   order by expires_at desc limit 1 for update;
  if v_id is null then raise exception 'captcha_required'; end if;
  update public.captcha_passes set uses = uses + 1 where id = v_id;
end $$;

create function private.clean_text(p text) returns text
language sql immutable as $$ select nullif(btrim(regexp_replace(coalesce(p, ''), '[\u0001-\u0008\u000B\u000C\u000E-\u001F]', '', 'g')), '') $$;

create function private.clean_list(p text[], p_max integer, p_len integer) returns text[]
language plpgsql immutable as $$
declare v text[] := '{}'; x text;
begin
  if p is null then return v; end if;
  foreach x in array p loop
    x := private.clean_text(x);
    if x is not null then
      if char_length(x) > p_len then raise exception 'invalid_input'; end if;
      v := v || x;
    end if;
  end loop;
  if cardinality(v) > p_max then raise exception 'invalid_input'; end if;
  return v;
end $$;

grant execute on function private.my_role(), private.is_moderator(), private.is_admin() to anon, authenticated, service_role;

-- ---------------------------------------------------------------- profile creation (first sign-in) and naming

create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_avatar text;
begin
  v_avatar := coalesce(new.raw_user_meta_data ->> 'avatar_url', new.raw_user_meta_data ->> 'picture');
  if v_avatar is not null and v_avatar !~ '^https://' then v_avatar := null; end if;
  insert into public.profiles (id, display_name, avatar_url)
  values (new.id, 'Member-' || substr(replace(new.id::text, '-', ''), 1, 8), v_avatar)
  on conflict (id) do nothing;   -- safe against duplicate / replayed callbacks
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Fallback if the trigger was missed (for example a user created before the migration). Idempotent.
create function public.ensure_profile() returns public.profiles
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_user uuid := auth.uid(); v_row public.profiles;
begin
  if v_user is null then raise exception 'not_authenticated'; end if;
  insert into public.profiles (id, display_name)
  values (v_user, 'Member-' || substr(replace(v_user::text, '-', ''), 1, 8))
  on conflict (id) do nothing;
  select * into v_row from public.profiles where id = v_user;
  return v_row;
end $$;

create function public.set_display_name(p_name text, p_show_avatar boolean default false) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_user uuid := private.require_active_user(); v_name text := private.clean_text(p_name);
begin
  if v_name is null or char_length(v_name) not between 3 and 40 or v_name ~ '[<>@]' then raise exception 'invalid_display_name'; end if;
  perform private.check_rate_limit('set_display_name', 10, interval '1 day');
  begin
    update public.profiles set display_name = v_name, display_name_confirmed = true, show_avatar = coalesce(p_show_avatar, false)
     where id = v_user;
  exception when unique_violation then
    raise exception 'display_name_taken';
  end;
end $$;

-- ---------------------------------------------------------------- public views (masked; no email, no private columns)

create view public.public_profiles as
select p.id, p.display_name, case when p.show_avatar then p.avatar_url end as avatar_url, p.created_at,
       (select count(*) from public.discussions d where d.author_id = p.id and d.status in ('published', 'locked')) as discussion_count,
       (select count(*) from public.comments c where c.author_id = p.id and c.status = 'published') as comment_count
  from public.profiles p;

create view public.public_discussions as
select d.id, d.title, d.body, d.category_id, c.name as category_name, c.slug as category_slug, d.region,
       d.judgment_ref, d.judgment_title, d.court_label, d.paragraph_ref, d.observation_ref, d.provisions, d.citations,
       d.author_id, p.display_name as author_name, case when p.show_avatar then p.avatar_url end as author_avatar,
       d.status, d.comment_count, d.support_count, d.created_at, d.updated_at, d.last_activity_at
  from public.discussions d
  join public.categories c on c.id = d.category_id
  join public.profiles p on p.id = d.author_id
 where d.status in ('published', 'locked');

-- Hidden, removed and deleted comments keep their place in the thread but never expose their text.
create view public.public_comments as
select cm.id, cm.discussion_id, cm.parent_id, cm.depth, cm.author_id, p.display_name as author_name,
       case when p.show_avatar then p.avatar_url end as author_avatar,
       case when cm.status = 'published' then cm.body end as body, cm.stance, cm.paragraph_ref, cm.status,
       cm.support_count, cm.edited, cm.created_at, cm.updated_at
  from public.comments cm
  join public.profiles p on p.id = cm.author_id
  join public.discussions d on d.id = cm.discussion_id
 where d.status in ('published', 'locked');

-- ---------------------------------------------------------------- RLS policies (reads)

create policy profiles_select_own on public.profiles for select using (id = auth.uid() or private.is_moderator());
create policy categories_select on public.categories for select using (is_active or private.is_moderator());
create policy discussions_select on public.discussions for select
  using (status in ('published', 'locked') or author_id = auth.uid() or private.is_moderator());
create policy comments_select on public.comments for select
  using (status = 'published' or author_id = auth.uid() or private.is_moderator());
create policy reactions_select_own on public.reactions for select using (user_id = auth.uid());
create policy notifications_select_own on public.notifications for select using (recipient_id = auth.uid());
create policy reports_select on public.reports for select using (reporter_id = auth.uid() or private.is_moderator());
create policy moderation_log_select on public.moderation_log for select using (private.is_moderator());
create policy abuse_events_select on public.abuse_events for select using (private.is_admin());
-- rate_limit_events, captcha_passes, app_settings: RLS enabled with no policy = no client access at all.

-- ---------------------------------------------------------------- counters and notifications (triggers)

create function private.refresh_discussion_counts(p_id uuid, p_bump boolean) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.discussions d set
    comment_count = (select count(*) from public.comments c where c.discussion_id = p_id and c.status = 'published'),
    support_count = (select count(*) from public.reactions r where r.discussion_id = p_id and r.kind = 'support'),
    last_activity_at = case when p_bump then now() else d.last_activity_at end
  where d.id = p_id;
end $$;

create function private.trg_comment_counts() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'DELETE' then perform private.refresh_discussion_counts(old.discussion_id, false); return old; end if;
  perform private.refresh_discussion_counts(new.discussion_id, tg_op = 'INSERT');
  return new;
end $$;
create trigger comments_counts after insert or update of status or delete on public.comments
  for each row execute function private.trg_comment_counts();

create function private.trg_reaction_counts() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_d uuid; v_c uuid;
begin
  v_d := coalesce(new.discussion_id, old.discussion_id);
  v_c := coalesce(new.comment_id, old.comment_id);
  if v_d is not null then perform private.refresh_discussion_counts(v_d, false); end if;
  if v_c is not null then
    update public.comments set support_count = (select count(*) from public.reactions r where r.comment_id = v_c and r.kind = 'support') where id = v_c;
  end if;
  return coalesce(new, old);
end $$;
create trigger reactions_counts after insert or delete on public.reactions
  for each row execute function private.trg_reaction_counts();

create function private.trg_comment_notify() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_title text; v_name text; v_disc_author uuid; v_parent_author uuid;
begin
  select title, author_id into v_title, v_disc_author from public.discussions where id = new.discussion_id;
  select display_name into v_name from public.profiles where id = new.author_id;
  if new.parent_id is not null then
    select author_id into v_parent_author from public.comments where id = new.parent_id;
    if v_parent_author is not null and v_parent_author <> new.author_id then
      insert into public.notifications (recipient_id, actor_id, type, discussion_id, comment_id, message)
      values (v_parent_author, new.author_id, 'reply', new.discussion_id, new.id, v_name || ' replied to your comment in "' || left(v_title, 80) || '"');
    end if;
  end if;
  if v_disc_author <> new.author_id and v_disc_author is distinct from v_parent_author then
    insert into public.notifications (recipient_id, actor_id, type, discussion_id, comment_id, message)
    values (v_disc_author, new.author_id, 'comment', new.discussion_id, new.id, v_name || ' commented on your discussion "' || left(v_title, 80) || '"');
  end if;
  return new;
end $$;
create trigger comments_notify after insert on public.comments
  for each row execute function private.trg_comment_notify();

create function private.trg_reaction_notify() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_target uuid; v_disc uuid; v_title text; v_name text;
begin
  if new.discussion_id is not null then
    select author_id, id, title into v_target, v_disc, v_title from public.discussions where id = new.discussion_id;
  else
    select c.author_id, c.discussion_id, d.title into v_target, v_disc, v_title
      from public.comments c join public.discussions d on d.id = c.discussion_id where c.id = new.comment_id;
  end if;
  if v_target is not null and v_target <> new.user_id then
    select display_name into v_name from public.profiles where id = new.user_id;
    insert into public.notifications (recipient_id, actor_id, type, discussion_id, comment_id, message)
    values (v_target, new.user_id, 'reaction', v_disc, new.comment_id, v_name || ' reacted to your contribution in "' || left(v_title, 80) || '"');
  end if;
  return new;
end $$;
create trigger reactions_notify after insert on public.reactions
  for each row execute function private.trg_reaction_notify();

-- ---------------------------------------------------------------- write RPCs (the only way clients write)

create function public.create_discussion(
  p_title text, p_body text, p_category_id smallint, p_region text default 'IN-MH',
  p_judgment_ref text default null, p_judgment_title text default null, p_court_label text default null,
  p_paragraph_ref text default null, p_observation_ref text default null,
  p_provisions text[] default '{}', p_citations text[] default '{}'
) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_user uuid := private.require_posting_user(); v_title text := private.clean_text(p_title); v_body text := private.clean_text(p_body); v_id uuid;
begin
  if v_title is null or char_length(v_title) not between 5 and 200 or v_body is null or char_length(v_body) not between 10 and 10000 then
    raise exception 'invalid_input';
  end if;
  if p_region not in ('IN-MH', 'US-CA') then raise exception 'invalid_input'; end if;
  if not exists (select 1 from public.categories where id = p_category_id and is_active) then raise exception 'invalid_category'; end if;
  perform private.consume_captcha();
  perform private.check_rate_limit('create_discussion', 5, interval '1 hour');
  insert into public.discussions (title, body, category_id, region, judgment_ref, judgment_title, court_label, paragraph_ref, observation_ref, provisions, citations, author_id)
  values (v_title, v_body, p_category_id, p_region, private.clean_text(p_judgment_ref), private.clean_text(p_judgment_title), private.clean_text(p_court_label),
          private.clean_text(p_paragraph_ref), private.clean_text(p_observation_ref), private.clean_list(p_provisions, 10, 200), private.clean_list(p_citations, 10, 200), v_user)
  returning id into v_id;
  return v_id;
end $$;

create function public.create_comment(
  p_discussion_id uuid, p_body text, p_parent_id uuid default null, p_stance text default null, p_paragraph_ref text default null
) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_user uuid := private.require_posting_user(); v_body text := private.clean_text(p_body); v_disc public.discussions; v_parent public.comments; v_depth smallint := 0; v_id uuid;
begin
  if v_body is null or char_length(v_body) > 5000 then raise exception 'invalid_input'; end if;
  select * into v_disc from public.discussions where id = p_discussion_id;
  if v_disc.id is null or v_disc.status <> 'published' then raise exception 'discussion_closed'; end if;
  if p_stance is not null and (v_disc.observation_ref is null or p_stance not in ('support', 'challenge', 'supplement')) then raise exception 'invalid_input'; end if;
  if p_parent_id is not null then
    select * into v_parent from public.comments where id = p_parent_id;
    if v_parent.id is null or v_parent.discussion_id <> p_discussion_id or v_parent.status <> 'published' then raise exception 'invalid_parent'; end if;
    if v_parent.depth >= 5 then raise exception 'max_depth'; end if;
    v_depth := v_parent.depth + 1;
  end if;
  if exists (select 1 from public.comments where author_id = v_user and discussion_id = p_discussion_id and body = v_body and created_at > now() - interval '60 seconds') then
    raise exception 'duplicate_submission';
  end if;
  perform private.consume_captcha();
  perform private.check_rate_limit('create_comment', 20, interval '1 hour');
  insert into public.comments (discussion_id, parent_id, depth, author_id, body, stance, paragraph_ref)
  values (p_discussion_id, p_parent_id, v_depth, v_user, v_body, p_stance, private.clean_text(p_paragraph_ref))
  returning id into v_id;
  return v_id;
end $$;

create function public.edit_discussion(p_id uuid, p_title text, p_body text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_user uuid := private.require_posting_user(); v_title text := private.clean_text(p_title); v_body text := private.clean_text(p_body); v_n integer;
begin
  if v_title is null or char_length(v_title) not between 5 and 200 or v_body is null or char_length(v_body) not between 10 and 10000 then raise exception 'invalid_input'; end if;
  perform private.check_rate_limit('edit', 30, interval '1 hour');
  update public.discussions set title = v_title, body = v_body, updated_at = now() where id = p_id and author_id = v_user and status = 'published';
  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception 'not_allowed'; end if;
end $$;

create function public.edit_comment(p_id uuid, p_body text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_user uuid := private.require_posting_user(); v_body text := private.clean_text(p_body); v_n integer;
begin
  if v_body is null or char_length(v_body) > 5000 then raise exception 'invalid_input'; end if;
  perform private.check_rate_limit('edit', 30, interval '1 hour');
  update public.comments set body = v_body, edited = true, updated_at = now() where id = p_id and author_id = v_user and status = 'published';
  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception 'not_allowed'; end if;
end $$;

create function public.delete_discussion(p_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_user uuid := private.require_active_user(); v_n integer;
begin
  update public.discussions set status = 'deleted', updated_at = now() where id = p_id and author_id = v_user and status in ('published', 'locked');
  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception 'not_allowed'; end if;
end $$;

create function public.delete_comment(p_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_user uuid := private.require_active_user(); v_n integer;
begin
  update public.comments set status = 'deleted', updated_at = now() where id = p_id and author_id = v_user and status = 'published';
  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception 'not_allowed'; end if;
end $$;

-- Returns true when the reaction was added, false when an existing one was removed. Duplicates are impossible (unique indexes).
create function public.toggle_reaction(p_discussion_id uuid, p_comment_id uuid, p_kind text) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_user uuid := private.require_posting_user(); v_id uuid;
begin
  if (p_discussion_id is null) = (p_comment_id is null) or p_kind not in ('support', 'like') then raise exception 'invalid_input'; end if;
  perform private.check_rate_limit('reaction', 60, interval '1 hour');
  if p_discussion_id is not null and not exists (select 1 from public.discussions where id = p_discussion_id and status in ('published', 'locked')) then raise exception 'not_found'; end if;
  if p_comment_id is not null and not exists (select 1 from public.comments c join public.discussions d on d.id = c.discussion_id where c.id = p_comment_id and c.status = 'published' and d.status in ('published', 'locked')) then raise exception 'not_found'; end if;
  select id into v_id from public.reactions
   where user_id = v_user and kind = p_kind and discussion_id is not distinct from p_discussion_id and comment_id is not distinct from p_comment_id;
  if v_id is not null then delete from public.reactions where id = v_id; return false; end if;
  insert into public.reactions (user_id, discussion_id, comment_id, kind) values (v_user, p_discussion_id, p_comment_id, p_kind);
  return true;
end $$;

create function public.mark_notifications_read(p_ids uuid[] default null) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_user uuid := private.require_active_user(); v_n integer;
begin
  update public.notifications set read = true where recipient_id = v_user and not read and (p_ids is null or id = any (p_ids));
  get diagnostics v_n = row_count;
  return v_n;
end $$;

create function public.report_content(p_discussion_id uuid, p_comment_id uuid, p_reason text, p_description text default '') returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_user uuid := private.require_active_user(); v_id uuid;
begin
  if (p_discussion_id is null) = (p_comment_id is null) then raise exception 'invalid_input'; end if;
  perform private.check_rate_limit('report', 10, interval '1 day');
  begin
    insert into public.reports (reporter_id, discussion_id, comment_id, reason, description)
    values (v_user, p_discussion_id, p_comment_id, p_reason, coalesce(left(private.clean_text(p_description), 2000), ''))
    returning id into v_id;
  exception when unique_violation then raise exception 'already_reported';
           when check_violation then raise exception 'invalid_input';
           when foreign_key_violation then raise exception 'not_found';
  end;
  return v_id;
end $$;

-- Used by the AI window Edge Function to rate-limit calls per signed-in user (called with the user's own JWT).
create function public.check_ai_rate() returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_user uuid := private.require_active_user();
begin
  perform private.check_rate_limit('ai_chat', case when private.is_admin() then 200 else 30 end, interval '1 hour');
end $$;

create function public.search_discussions(
  p_q text default null, p_category smallint default null, p_region text default null, p_court text default null,
  p_from timestamptz default null, p_to timestamptz default null, p_sort text default 'newest',
  p_limit integer default 20, p_offset integer default 0
) returns setof public.public_discussions
language sql stable set search_path = public, pg_temp as $$
  select d.* from public.public_discussions d
   where (p_category is null or d.category_id = p_category)
     and (p_region is null or d.region = p_region)
     and (p_court is null or d.court_label ilike '%' || replace(replace(replace(p_court, '\', '\\'), '%', '\%'), '_', '\_') || '%')
     and (p_from is null or d.created_at >= p_from)
     and (p_to is null or d.created_at < p_to)
     and (private.clean_text(p_q) is null or
          concat_ws(' ', d.title, d.body, d.judgment_title, d.court_label, array_to_string(d.provisions, ' '), array_to_string(d.citations, ' '))
            ilike '%' || replace(replace(replace(private.clean_text(p_q), '\', '\\'), '%', '\%'), '_', '\_') || '%'
          or exists (select 1 from public.comments c
                      where c.discussion_id = d.id and c.status = 'published'
                        and c.body ilike '%' || replace(replace(replace(private.clean_text(p_q), '\', '\\'), '%', '\%'), '_', '\_') || '%'))
   order by case when p_sort = 'active' then d.last_activity_at end desc nulls last,
            case when p_sort = 'supported' then d.support_count end desc nulls last,
            d.created_at desc
   limit least(greatest(p_limit, 1), 50) offset greatest(p_offset, 0)
$$;

-- ---------------------------------------------------------------- moderation RPCs

create function private.log_action(p_action text, p_type text, p_target text, p_note text) returns void
language sql security definer set search_path = public, pg_temp as $$
  insert into public.moderation_log (actor_id, action, target_type, target_id, note) values (auth.uid(), p_action, p_type, p_target, left(p_note, 1000))
$$;

create function private.require_moderator() returns uuid
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not private.is_moderator() then raise exception 'not_allowed'; end if;
  return auth.uid();
end $$;

create function public.mod_set_discussion_status(p_id uuid, p_status text, p_note text default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_n integer;
begin
  perform private.require_moderator();
  if p_status not in ('published', 'hidden', 'locked') then raise exception 'invalid_input'; end if;
  update public.discussions set status = p_status, updated_at = now() where id = p_id;
  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception 'not_found'; end if;
  perform private.log_action('discussion:' || p_status, 'discussion', p_id::text, p_note);
end $$;

create function public.mod_set_comment_status(p_id uuid, p_status text, p_note text default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_n integer;
begin
  perform private.require_moderator();
  if p_status not in ('published', 'hidden', 'removed') then raise exception 'invalid_input'; end if;
  update public.comments set status = p_status, updated_at = now() where id = p_id;
  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception 'not_found'; end if;
  perform private.log_action('comment:' || p_status, 'comment', p_id::text, p_note);
end $$;

create function public.mod_resolve_report(p_id uuid, p_status text, p_note text default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_user uuid := private.require_moderator(); v_n integer;
begin
  if p_status not in ('resolved', 'dismissed') then raise exception 'invalid_input'; end if;
  update public.reports set status = p_status, resolution_note = left(p_note, 1000), resolved_by = v_user, resolved_at = now() where id = p_id and status = 'open';
  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception 'not_found'; end if;
  perform private.log_action('report:' || p_status, 'report', p_id::text, p_note);
end $$;

create function public.mod_set_account_status(p_user uuid, p_status text, p_note text default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_actor uuid := private.require_moderator(); v_target_role text;
begin
  if p_status not in ('active', 'suspended') then raise exception 'invalid_input'; end if;
  if p_user = v_actor then raise exception 'not_allowed'; end if;
  select role into v_target_role from public.profiles where id = p_user;
  if v_target_role is null then raise exception 'not_found'; end if;
  -- moderators may act on ordinary users only; moderating a moderator or admin needs an admin
  if v_target_role <> 'user' and not private.is_admin() then raise exception 'not_allowed'; end if;
  if v_target_role = 'admin' then raise exception 'not_allowed'; end if;
  update public.profiles set account_status = p_status where id = p_user;
  perform private.log_action('account:' || p_status, 'user', p_user::text, p_note);
end $$;

create function public.mod_upsert_category(p_id smallint, p_slug text, p_name text, p_description text, p_order smallint, p_active boolean) returns smallint
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id smallint;
begin
  perform private.require_moderator();
  if p_id is null then
    insert into public.categories (slug, name, description, display_order, is_active) values (p_slug, p_name, coalesce(p_description, ''), coalesce(p_order, 100), coalesce(p_active, true)) returning id into v_id;
  else
    update public.categories set slug = p_slug, name = p_name, description = coalesce(p_description, ''), display_order = coalesce(p_order, display_order), is_active = coalesce(p_active, is_active) where id = p_id returning id into v_id;
    if v_id is null then raise exception 'not_found'; end if;
  end if;
  perform private.log_action('category:upsert', 'category', v_id::text, p_name);
  return v_id;
end $$;

create function public.admin_set_role(p_user uuid, p_role text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_actor uuid := auth.uid();
begin
  if not private.is_admin() then raise exception 'not_allowed'; end if;
  if p_role not in ('user', 'moderator', 'admin') or p_user = v_actor then raise exception 'invalid_input'; end if;
  update public.profiles set role = p_role where id = p_user;
  if not found then raise exception 'not_found'; end if;
  perform private.log_action('role:' || p_role, 'user', p_user::text, null);
end $$;

-- ---------------------------------------------------------------- service-role-only: CAPTCHA pass (written by the verify-turnstile Edge Function)

create function public.captcha_grant(p_user uuid, p_ttl_seconds integer default 600, p_max_uses integer default 5) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into public.captcha_passes (user_id, expires_at, max_uses)
  values (p_user, now() + make_interval(secs => least(greatest(p_ttl_seconds, 30), 1800)), least(greatest(p_max_uses, 1), 20));
end $$;

create function public.log_abuse_event(p_user uuid, p_kind text, p_detail text default null) returns void
language sql security definer set search_path = public, pg_temp as $$
  insert into public.abuse_events (user_id, kind, detail) values (p_user, left(p_kind, 60), left(p_detail, 300))
$$;

-- ---------------------------------------------------------------- seed categories

insert into public.categories (slug, name, description, display_order) values
  ('constitutional-interpretation', 'Constitutional Interpretation', 'How constitutional provisions are read and applied.', 10),
  ('supreme-court-judgments', 'Supreme Court Judgments', 'Discussion of Supreme Court decisions.', 20),
  ('bombay-high-court-judgments', 'Bombay High Court Judgments', 'Discussion of decisions of the Bombay High Court and its Benches.', 30),
  ('statutory-interpretation', 'Statutory Interpretation', 'How courts read and apply legislation.', 40),
  ('judicial-precedents', 'Judicial Precedents', 'Which precedents bind, which persuade, and how they were treated.', 50),
  ('contradictory-judgments', 'Contradictory Judgments', 'Apparent conflicts between decisions, argued with reasons.', 60),
  ('ai-analysis-review', 'AI Analysis Review', 'Support, challenge or supplement an AI observation.', 70),
  ('general-legal-discussion', 'General Legal Discussion', 'Other reasoned legal discussion.', 80);

-- ---------------------------------------------------------------- grants (least privilege)
-- Supabase grants broad default privileges to anon/authenticated; remove them, then grant only what is intended.

revoke all on all tables in schema public from anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;
revoke all on all functions in schema private from public;

grant select on public.profiles, public.categories, public.discussions, public.comments, public.reactions,
                public.notifications, public.reports, public.moderation_log, public.abuse_events to authenticated;
grant select on public.categories, public.discussions, public.comments to anon;   -- RLS limits anon to published rows
grant select on public.public_profiles, public.public_discussions, public.public_comments to anon, authenticated;

grant execute on function public.search_discussions(text, smallint, text, text, timestamptz, timestamptz, text, integer, integer) to anon, authenticated;
grant execute on function public.ensure_profile(), public.set_display_name(text, boolean),
  public.create_discussion(text, text, smallint, text, text, text, text, text, text, text[], text[]),
  public.create_comment(uuid, text, uuid, text, text), public.edit_discussion(uuid, text, text), public.edit_comment(uuid, text),
  public.delete_discussion(uuid), public.delete_comment(uuid), public.toggle_reaction(uuid, uuid, text),
  public.mark_notifications_read(uuid[]), public.report_content(uuid, uuid, text, text), public.check_ai_rate(),
  public.mod_set_discussion_status(uuid, text, text), public.mod_set_comment_status(uuid, text, text),
  public.mod_resolve_report(uuid, text, text), public.mod_set_account_status(uuid, text, text),
  public.mod_upsert_category(smallint, text, text, text, smallint, boolean), public.admin_set_role(uuid, text)
  to authenticated;
grant execute on function private.clean_text(text) to anon, authenticated;   -- used by search_discussions (security invoker)
grant execute on function public.captcha_grant(uuid, integer, integer), public.log_abuse_event(uuid, text, text) to service_role;
grant select on all tables in schema public to service_role;
