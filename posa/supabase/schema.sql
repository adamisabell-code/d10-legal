-- POSA subscriber storage for Supabase (Postgres).
-- Paste into the SQL editor of the POSA Supabase project and run once. Safe to re-run.
--
-- Security model
--   * Data lives in its own "posa" schema, which is not exposed through the Supabase Data API.
--   * Row level security is on with no policies, and anon/authenticated get no grants,
--     so the public (anon/publishable) key can read or write nothing.
--   * The website server calls four functions in "public" with the SECRET key (service_role).
--     Those functions are revoked from anon and authenticated.

create schema if not exists posa;
revoke all on schema posa from public, anon, authenticated;

create table if not exists posa.subscribers (
  id                   bigint generated always as identity primary key,
  email                text not null unique
                         check (char_length(email) between 3 and 254 and email = lower(email) and email like '%_@_%.__%'),
  interest_portraits   boolean not null default false,
  interest_magazine    boolean not null default false,
  interest_studio      boolean not null default false,
  interest_events      boolean not null default false,
  interest_newsletter  boolean not null default false,
  source               text not null default 'adamisabell.com/posa',
  status               text not null default 'subscribed' check (status in ('subscribed', 'unsubscribed')),
  consent_text         text not null,
  consent_at           timestamptz not null default now(),
  signed_up_at         timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  unsubscribed_at      timestamptz
);

-- Short-lived rows used only for rate limiting (salted hash, never the raw IP).
-- Purged after 23 hours by every signup and by the server's hourly heartbeat, so none is kept past a day.
create table if not exists posa.signup_attempts (
  ip_hash text not null,
  at      timestamptz not null default now()
);
create index if not exists signup_attempts_ip_at on posa.signup_attempts (ip_hash, at);

alter table posa.subscribers     enable row level security;
alter table posa.signup_attempts enable row level security;
revoke all on all tables in schema posa from public, anon, authenticated;

-- Signup: rate limit, then insert or merge. Interests only accumulate (a later signup can add
-- interests, never silently remove them). Signing up again after unsubscribing re-subscribes
-- and records fresh consent. Returns 'ok' or 'rate_limited'.
create or replace function public.posa_subscribe(
  p_email text, p_interests text[], p_source text, p_consent text, p_ip_hash text,
  p_max_per_hour int default 6
) returns text
language plpgsql security definer set search_path = posa, pg_temp as $$
declare n int;
begin
  delete from signup_attempts where at < now() - interval '23 hours';
  select count(*) into n from signup_attempts where ip_hash = p_ip_hash and at > now() - interval '1 hour';
  if n >= p_max_per_hour then return 'rate_limited'; end if;
  insert into signup_attempts (ip_hash) values (p_ip_hash);

  insert into subscribers as s (email, interest_portraits, interest_magazine, interest_studio,
                                interest_events, interest_newsletter, source, consent_text)
  values (lower(trim(p_email)),
          'portraits' = any(p_interests), 'magazine' = any(p_interests), 'studio' = any(p_interests),
          'events' = any(p_interests), 'newsletter' = any(p_interests), p_source, p_consent)
  on conflict (email) do update set
    interest_portraits  = s.interest_portraits  or excluded.interest_portraits,
    interest_magazine   = s.interest_magazine   or excluded.interest_magazine,
    interest_studio     = s.interest_studio     or excluded.interest_studio,
    interest_events     = s.interest_events     or excluded.interest_events,
    interest_newsletter = s.interest_newsletter or excluded.interest_newsletter,
    consent_text = excluded.consent_text,
    consent_at   = now(),
    status = 'subscribed', unsubscribed_at = null, updated_at = now();
  return 'ok';
end $$;

-- Admin: mark someone unsubscribed (keeps the record so they are never re-imported to Brevo).
create or replace function public.posa_unsubscribe(p_email text) returns boolean
language sql security definer set search_path = posa, pg_temp as $$
  with u as (
    update subscribers set status = 'unsubscribed', unsubscribed_at = now(), updated_at = now()
    where email = lower(trim(p_email)) returning 1)
  select exists (select 1 from u);
$$;

-- Admin: erase someone completely (a deletion request).
create or replace function public.posa_delete(p_email text) returns boolean
language sql security definer set search_path = posa, pg_temp as $$
  with d as (delete from subscribers where email = lower(trim(p_email)) returning 1)
  select exists (select 1 from d);
$$;

-- Admin: list for CSV export / Brevo import, one page at a time (the Data API caps rows per request).
-- Pass the last id of the previous page as p_after_id; an empty page means done.
drop function if exists public.posa_export();
create or replace function public.posa_export(p_after_id bigint default 0, p_limit int default 500)
returns table (id bigint, email text, status text, interest_portraits boolean, interest_magazine boolean,
               interest_studio boolean, interest_events boolean, interest_newsletter boolean,
               source text, signed_up_at timestamptz, consent_at timestamptz, unsubscribed_at timestamptz)
language sql security definer set search_path = posa, pg_temp as $$
  select id, email, status, interest_portraits, interest_magazine, interest_studio, interest_events,
         interest_newsletter, source, signed_up_at, consent_at, unsubscribed_at
  from subscribers where id > p_after_id order by id limit least(greatest(p_limit, 1), 500);
$$;

-- Server heartbeat (hourly): purges expired rate-limit rows even when nobody signs up, and the
-- regular activity keeps a free-plan project from being paused.
create or replace function public.posa_health() returns boolean
language plpgsql security definer set search_path = posa, pg_temp as $$
begin
  delete from signup_attempts where at < now() - interval '23 hours';
  return true;
end $$;

revoke all on function public.posa_health() from public, anon, authenticated;
grant execute on function public.posa_health() to service_role;
revoke all on function public.posa_subscribe(text, text[], text, text, text, int) from public, anon, authenticated;
revoke all on function public.posa_unsubscribe(text) from public, anon, authenticated;
revoke all on function public.posa_delete(text) from public, anon, authenticated;
revoke all on function public.posa_export(bigint, int) from public, anon, authenticated;
grant execute on function public.posa_subscribe(text, text[], text, text, text, int) to service_role;
grant execute on function public.posa_unsubscribe(text) to service_role;
grant execute on function public.posa_delete(text) to service_role;
grant execute on function public.posa_export(bigint, int) to service_role;
