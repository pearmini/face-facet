-- "Looks off?" — where a picture that came out wrong gets sent.
--
-- Applied by hand, like facets.sql beside it. There is no migration directory in this
-- repository on purpose: a lone migration that alters this table without creating it would
-- abort a `supabase db reset` on the line below, and half a migration system is worse than
-- none. This file is the record of what the table is.
--
-- Read and written through the anon key, the same as `facets`. That key ships inside the
-- JavaScript at facet.bairui.dev, so in practice these rows are public: anyone who opens the
-- page holds the key that reads them.
--
-- This table was write-only at first — an insert policy and no select policy — on the view that
-- reporting a drawing and publishing one are different asks. It was changed deliberately,
-- because unreadable through the API meant unreadable by the tooling too, and reports nobody
-- reads fix nothing. What follows from the change: `note` is free text somebody typed into a
-- box, and it is now served to anyone who asks. Nothing beside it identifies its author — see
-- the next paragraph — so what leaks is the sentence and not the person.
--
-- There is no browser_id, on purpose. It would let reports be joined to gallery entries and to
-- one another, and all it buys is the ability to retract one. Nothing identifies a device here,
-- so there is nothing to retract and nothing to join.
--
-- The outlines are included because reproducing the fault is the whole point: facePieces replays
-- them to exactly the picture that was complained about. The photograph is not included.

create table if not exists public.reports (
  id         uuid primary key default gen_random_uuid(),
  version    int not null default 1,
  width      int not null,
  height     int not null,
  inset      real not null default 0,
  seed       int not null default 42,
  options    jsonb not null default '{}'::jsonb,
  pieces     jsonb not null,
  outlines   jsonb not null,
  note       text check (note is null or char_length(note) <= 500),
  created_at timestamptz not null default now(),

  -- Triage, not content: null means open, a timestamp means dealt with. A resolved report is
  -- still served and still replays — it sorts to the end of the dev page's menu and says so in
  -- its name. Nothing is hidden, because a report that disappears when it is marked is a
  -- report you cannot check you were right about.
  resolved_at timestamptz,

  -- Set when the dev page copied this row out of the gallery rather than somebody sending it,
  -- and it holds the `facets` id it came from. Null is the normal case: a report somebody sent.
  --
  -- It exists because the Delete button needs to tell the two apart, and `note` cannot do that
  -- job however carefully it is worded. `note` is free text a stranger types, this table is
  -- publicly readable, so a marker in a note is discoverable and then forgeable — and a forged
  -- one would turn somebody's real complaint into a row the maintainer is offered a Delete
  -- button for. The insert policy below is what makes this column unforgeable: anon may insert
  -- a report and may never claim it is a copy.
  copied_from uuid,

  constraint reports_pieces_size check (pg_column_size(pieces) < 65536),
  constraint reports_outlines_size check (pg_column_size(outlines) < 2097152)
);

-- For a table that already exists, which is every one of them: `create table if not exists`
-- above leaves an existing table alone, column list and all. Idempotent, so this file stays
-- something you can paste whole into the SQL editor and run twice.
alter table public.reports add column if not exists resolved_at timestamptz;
alter table public.reports add column if not exists copied_from uuid;

create index if not exists reports_created_idx on public.reports (created_at desc);

-- One copy per gallery portrait, enforced where it cannot be raced.
--
-- `copyFacet` in vite.config.js asks whether a portrait has been copied and then inserts if it
-- has not, which is two round trips with a gap in the middle: two copies of the same id started
-- together both read nothing and both write. The check stays, because it is what produces the
-- readable "already copied, as report <id>" instead of a constraint error, but the check is the
-- manners and this is the lock.
--
-- Partial, because null is the normal case and the ordinary reports must stay free to be as
-- many as people send. Postgres treats nulls as distinct in a unique index anyway, so the
-- `where` is not strictly needed — it is here so the index holds only the handful of copied
-- rows rather than an entry per report, and so the intent reads off the line.
create unique index if not exists reports_copied_once on public.reports (copied_from)
  where copied_from is not null;

alter table public.reports enable row level security;

-- The same two policies `facets` carries, minus the delete: there is no browser_id here to
-- match a deleter against, so a row, once sent, stays.
drop policy if exists reports_select_public on public.reports;
create policy reports_select_public on public.reports
  for select to anon, authenticated using (true);

-- `copied_from is null` is the load-bearing half. Anybody holding the anon key may send a
-- report, which is the point of the table, but nobody holding it may say a report was copied
-- from the gallery — because that is the claim the Delete button acts on. Only the dev server,
-- with the service role key, can set it, and the service role is not subject to this policy.
drop policy if exists reports_insert_public on public.reports;
create policy reports_insert_public on public.reports
  for insert to anon, authenticated
  with check (jsonb_array_length(pieces) >= 1 and copied_from is null);

grant select, insert on public.reports to anon, authenticated;

-- And explicitly take `update` away, which the `grant` above does not do by implication. A
-- Supabase project ships default privileges granting ALL on new tables in `public` to anon and
-- authenticated, so naming some privileges in a `grant` adds to that set and never narrows it:
-- before this line `anon` held the update privilege here, and the only thing refusing a write
-- was the absence of a policy.
--
-- Measured rather than assumed, and the two answers are easy to tell apart: row-level security
-- filtering every candidate row answers `204` and changes nothing, while a missing privilege
-- answers `42501`, which PostgREST sends as `401` — not the 403 you might expect, and not worth
-- guessing at, which is the reason for saying it here. Both this table and `facets` answered
-- 204, so the privilege was there and the policies were doing all the work. Nothing was ever writable that should not have been — there is no update policy — but
-- one layer was claiming to be two, and this is the layer that survives somebody adding a
-- policy later for a reason that seemed good at the time.
--
-- It matters most here. This key ships inside the JavaScript at facet.bairui.dev, so anything
-- anon may do is something every visitor may do — and a stranger able to flip `resolved_at`
-- could quietly empty the queue of things to look at.
--
-- The service role bypasses row-level security and is unaffected by this line, which is the
-- whole arrangement: resolving is not done from a browser holding the anon key.
revoke update on public.reports from anon, authenticated;

-- And the rest of what `grant all` left behind. Supabase's default privileges hand a new table
-- in `public` every privilege there is, so this list is not paranoia about things that were
-- asked for — it is taking back things nobody asked for and nothing uses.
--
-- `truncate` is the one that matters. Row-level security does not gate it: no policy applies,
-- so the missing policy that makes everything else here safe is not a backstop at all. It is
-- unreachable today only because PostgREST exposes no way to run it — no arbitrary SQL, and no
-- function that does. That is a property of the API in front of the table, not of the table,
-- and it is the wrong thing to be relying on.
--
-- `trigger` and `references` are harmless by comparison and go for the same reason: a privilege
-- held by the role every visitor's browser uses should be one somebody decided to give it.
revoke truncate, trigger, references on public.reports from anon, authenticated;

-- And the delete, which the policies above already withhold and this file already explains:
-- there is no browser_id here to match a deleter against, so a row, once sent, stays. That was
-- true of the policies and not of the privileges — `anon` could delete as far as Postgres was
-- concerned, and only the absent policy said otherwise. Now both layers say it.
revoke delete on public.reports from anon, authenticated;

-- Instead, the dev page's button posts to its own vite dev server (see `resolveReport` in vite.config.js), which holds
-- SUPABASE_SERVICE_ROLE_KEY on the Node side and writes the one column. That key goes round
-- row-level security entirely, lives only in app/.env.local, and is never bundled. The button
-- therefore works where the dev page works, on one machine, which is where triage happens.

-- A brake, which this table had none of while `facets` refuses a browser after sixty inserts
-- an hour. A row here may carry two megabytes of outlines and the policy accepts any insert
-- with a non-empty `pieces`, so a client could fill the table as fast as it can post.
--
-- Global rather than per browser, deliberately: this table has no browser_id, which is the
-- whole point of it, and on the other table that column is client-supplied anyway — so keying
-- a limit to it would only inconvenience the honest.
create or replace function public.reports_rate_limit() returns trigger
language plpgsql security definer as $$
begin
  if (select count(*) from public.reports where created_at > now() - interval '1 hour') >= 200 then
    raise exception 'too many reports in the last hour';
  end if;
  return new;
end;
$$;

drop trigger if exists reports_rate_limit_trigger on public.reports;
create trigger reports_rate_limit_trigger before insert on public.reports
  for each row execute function public.reports_rate_limit();
