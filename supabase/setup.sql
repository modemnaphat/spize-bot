-- spize-bot: run this once in Supabase → SQL Editor.
-- Safe to run again. Everything is prefixed spize_ so it won't touch your other tables.
-- Only the server (service_role / secret key) can read or write these; anon and
-- logged-in users of your other apps cannot.

-- Key-value store with optional expiry (tokens, cooldowns, queue state, OAuth state).
create table if not exists public.spize_kv (
  key        text primary key,
  value      text not null,
  expires_at timestamptz
);
create index if not exists spize_kv_expires_at_idx on public.spize_kv (expires_at) where expires_at is not null;

-- History of song requests (shown on the admin page).
create table if not exists public.spize_request_log (
  id         bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  user_id    text not null,
  user_name  text not null,
  title      text not null,
  uri        text not null
);
create index if not exists spize_request_log_created_at_idx on public.spize_request_log (created_at desc);

alter table public.spize_kv enable row level security;
alter table public.spize_request_log enable row level security;
revoke all on public.spize_kv, public.spize_request_log from anon, authenticated;

-- Value of a key, or null if missing or expired.
create or replace function public.spize_kv_get(p_key text)
returns text language sql stable as $$
  select value from public.spize_kv
  where key = p_key and (expires_at is null or expires_at > now());
$$;

-- Sets a key. With p_only_if_absent, sets it only if no live value exists and
-- returns whether it did (atomic: used for cooldowns and duplicate checks).
create or replace function public.spize_kv_set(
  p_key text,
  p_value text,
  p_ttl_seconds integer default null,
  p_only_if_absent boolean default false
) returns boolean language plpgsql as $$
declare
  v_expires timestamptz := case when p_ttl_seconds is null then null
                                else now() + make_interval(secs => p_ttl_seconds) end;
begin
  delete from public.spize_kv where key = p_key and expires_at <= now();
  if random() < 0.02 then
    delete from public.spize_kv where expires_at < now() - interval '1 hour';
  end if;

  if p_only_if_absent then
    insert into public.spize_kv (key, value, expires_at) values (p_key, p_value, v_expires)
    on conflict (key) do nothing;
    return found;
  end if;

  insert into public.spize_kv (key, value, expires_at) values (p_key, p_value, v_expires)
  on conflict (key) do update set value = excluded.value, expires_at = excluded.expires_at;
  return true;
end;
$$;

-- Deletes a key and returns its value if it was still live (one-time OAuth state).
create or replace function public.spize_kv_take(p_key text)
returns text language sql as $$
  delete from public.spize_kv where key = p_key
  returning case when expires_at is null or expires_at > now() then value end;
$$;

create or replace function public.spize_kv_del(p_key text)
returns void language sql as $$
  delete from public.spize_kv where key = p_key;
$$;

-- Seconds until the key expires; -1 if it never expires; -2 if missing.
create or replace function public.spize_kv_ttl(p_key text)
returns integer language sql stable as $$
  select coalesce(
    (select case when expires_at is null then -1
                 else greatest(0, ceil(extract(epoch from expires_at - now())))::integer end
     from public.spize_kv where key = p_key and (expires_at is null or expires_at > now())),
    -2);
$$;

revoke all on function
  public.spize_kv_get(text),
  public.spize_kv_set(text, text, integer, boolean),
  public.spize_kv_take(text),
  public.spize_kv_del(text),
  public.spize_kv_ttl(text)
from public, anon, authenticated;

grant execute on function
  public.spize_kv_get(text),
  public.spize_kv_set(text, text, integer, boolean),
  public.spize_kv_take(text),
  public.spize_kv_del(text),
  public.spize_kv_ttl(text)
to service_role;

grant all on public.spize_kv, public.spize_request_log to service_role;
