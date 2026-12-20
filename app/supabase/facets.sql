-- The gallery: portraits people chose to share.
--
-- Run in the Supabase SQL editor of the bairui-studio project, alongside bio-glyph's `faces`
-- and Name2Tree's `trees`.
--
-- Two halves to a row. `pieces` is the drawing — small, rounded, asked for by every list query.
-- `outlines` is the replay input `facePieces` needs to reproduce the geometry exactly: around
-- 90KB, read only when one portrait is opened. Postgres TOASTs anything over a couple of
-- kilobytes, compressing it and moving it out of the main table, and never decompresses a
-- column that was not selected — so keeping the big half in the row costs the grid nothing, and
-- saves a storage bucket, a compression step, a two-phase upload and an orphan sweep.
--
-- No PHOTOGRAPH is stored, of any kind or size. A small picture of the RESULT is — see
-- `thumb_url` below — because painting ninety cards from `pieces` in every visitor's browser
-- cost 1,742 turbulence filters a visit. It is the drawing, never the face.
--
-- `pieces` is a cache of `outlines` and goes out of date when the geometry changes — the card
-- keeps the old drawing while /facet/:id replays the outlines and shows the new one. That is
-- what `npm run rebake` is for: it replays every row and rewrites the drawings that moved. It
-- needs the service key, because there is deliberately no update policy below.

create table if not exists public.facets (
  id             uuid primary key default gen_random_uuid(),
  version        int not null default 1,
  width          int not null,
  height         int not null,
  inset          real not null default 0,
  seed           int not null default 42,
  options        jsonb not null default '{}'::jsonb,
  pieces         jsonb not null,
  palette_domain jsonb,
  outlines       jsonb not null,
  browser_id     text not null check (char_length(browser_id) >= 8),
  created_at     timestamptz not null default now(),

  -- Server-side, which is the difference from bio-glyph: its size caps lived in the client and
  -- so were advice rather than limits. A face makes a dozen to thirty pieces; 400 is room for
  -- an unrecognisable future and still far from anything that could fill a table.
  constraint pieces_count check (jsonb_array_length(pieces) between 1 and 400),
  constraint pieces_size check (pg_column_size(pieces) < 65536),
  constraint outlines_size check (pg_column_size(outlines) < 2097152),
  constraint options_size check (pg_column_size(options) < 4096)
);

-- Which show a portrait was made at, if it was made at one. Null for everything made on the
-- open web, which is almost everything.
--
-- A tag rather than a boolean. `at_show = true` would put every future show in one bucket with
-- this one, and separating them afterwards means guessing from timestamps. The kiosk writes one
-- constant, SHOW_TAG in app/src/lib/show.js, and next year's is a different constant with no
-- migration behind it.
--
-- Added separately so this file stays runnable against a table that already exists: the
-- `create table` above is skipped once the gallery is live, and a column named only there would
-- never arrive.
alter table public.facets add column if not exists show_tag text;
alter table public.facets drop constraint if exists show_tag_shape;
alter table public.facets add constraint show_tag_shape
  check (show_tag is null or show_tag ~ '^[a-z0-9-]{1,40}$');

-- Where the card's picture lives: a 480px WebP in the `thumbs` bucket, painted from these very
-- `pieces` at the moment the row was written. The grid shows that image instead of repainting
-- seventeen filtered shapes in every visitor's browser on every visit.
--
-- Nullable, and the gallery falls back to painting the SVG when it is null — which is the case
-- for every row written before this column existed, for the bundled examples, and for any row
-- whose upload failed. A thumbnail is a convenience; `pieces` is still the portrait.
--
-- Written as part of the INSERT, never afterwards: there is deliberately no update policy, so
-- the thumbnail is uploaded first and its URL arrives as a column like any other.
alter table public.facets add column if not exists thumb_url text;

-- Our own bucket or nothing. Anyone may insert a row — that is the whole design — and the
-- gallery renders this straight into an `<img src>`, so without a check anybody could put a
-- card in front of every visitor pointing at any image anywhere, and collect their addresses
-- while it loaded. The pattern is the public URL of a `thumbs` object in a Supabase project
-- and the uuid filename `uploadThumb` writes; it names no project in particular, so this file
-- stays portable.
alter table public.facets drop constraint if exists thumb_url_shape;
alter table public.facets add constraint thumb_url_shape check (
  thumb_url is null or
  thumb_url ~ '^https://[a-z0-9]+\.supabase\.co/storage/v1/object/public/thumbs/[0-9a-f-]{36}\.webp$'
);

-- The show's own section reads this, and the community section reads around it. Partial, since
-- the column is null for nearly every row and an index over those nulls would be most of the
-- table for nothing.
create index if not exists facets_show_idx
  on public.facets (show_tag, created_at desc, id desc)
  where show_tag is not null;

-- Matches the ordering galleryApi.js asks for, including the tiebreak: two portraits can land
-- in the same millisecond, and an order that is not unique shuffles rows between visits. It
-- was keyset paging that needed this first; one request a section still needs the sort.
create index if not exists facets_created_idx on public.facets (created_at desc, id desc);

alter table public.facets enable row level security;

drop policy if exists facets_select_public on public.facets;
create policy facets_select_public on public.facets
  for select to anon, authenticated using (true);

drop policy if exists facets_insert_public on public.facets;
create policy facets_insert_public on public.facets
  for insert to anon, authenticated with check (jsonb_array_length(pieces) >= 1);

-- Delete your own, where "your own" is a random id this browser made up and sends in a header.
-- Worth being plain about: the header is client-supplied and browser_id is readable through the
-- public select, so this is a convenience, not a protection. Fine for a gallery of drawings.
drop policy if exists facets_delete_own on public.facets;
create policy facets_delete_own on public.facets
  for delete to anon, authenticated
  using (
    browser_id = coalesce((current_setting('request.headers', true)::json ->> 'x-browser-id'), '')
  );

grant select, insert, delete on public.facets to anon, authenticated;

-- No update, which is what `npm run rebake` needs the service key for. Said as a `revoke`
-- rather than left to the `grant` above, because the grant does not imply it: a Supabase
-- project ships default privileges granting ALL on new tables in `public` to anon and
-- authenticated, so naming some privileges adds to that set and never narrows it. Before this
-- line `anon` held the update privilege here and the only thing refusing a write was the
-- absence of a policy — measured, not assumed: row-level security filtering every row answers
-- `204` and changes nothing, while a missing privilege answers `42501`, which PostgREST sends
-- as `401`. This table answered 204.
--
-- Nothing was writable that should not have been, since there is no update policy. This is the
-- second layer saying so, and the one that survives somebody adding a policy later. The
-- service role bypasses row-level security and is unaffected, which is how rebake works.
revoke update on public.facets from anon, authenticated;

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
revoke truncate, trigger, references on public.facets from anon, authenticated;

-- A soft brake on flooding. Advisory for the same reason the delete policy is: browser_id is
-- whatever the client says. Making it real would mean a server holding the service key, which
-- is the one piece of backend this design would be worth adding.
create or replace function public.facets_rate_limit() returns trigger
language plpgsql security definer as $$
begin
  if (select count(*) from public.facets
      where browser_id = new.browser_id and created_at > now() - interval '1 hour') >= 60 then
    raise exception 'too many portraits from this browser in the last hour';
  end if;
  return new;
end;
$$;

drop trigger if exists facets_rate_limit_trigger on public.facets;
create trigger facets_rate_limit_trigger before insert on public.facets
  for each row execute function public.facets_rate_limit();
