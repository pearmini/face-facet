-- "Looks off?" — a write-only drop box for pictures that came out wrong.
--
-- Deliberately not the archive. Publishing a portrait and reporting one are different asks, and
-- somebody who thinks the drawing is wrong is the last person whose drawing should go on a
-- public page. So there is an insert policy and NO select policy: nothing here is readable
-- through the anon key, including by whoever sent it. Read it from the Supabase dashboard.
--
-- There is no browser_id, on purpose. It would let reports be joined to archive entries and to
-- one another, and all it buys is the ability to retract one. Nothing identifies a device here,
-- so there is nothing to retract and nothing to join.
--
-- The outlines are included because reproducing the fault is the whole point: faceShapes replays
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

  constraint reports_pieces_size check (pg_column_size(pieces) < 65536),
  constraint reports_outlines_size check (pg_column_size(outlines) < 2097152)
);

create index if not exists reports_created_idx on public.reports (created_at desc);

alter table public.reports enable row level security;

drop policy if exists reports_insert_public on public.reports;
create policy reports_insert_public on public.reports
  for insert to anon, authenticated with check (jsonb_array_length(pieces) >= 1);

grant insert on public.reports to anon, authenticated;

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
