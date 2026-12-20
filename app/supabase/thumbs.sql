-- The bucket the gallery grid draws from.
--
-- A card used to be an `<svg>` painted from the row's `pieces`: one paper filter and a
-- four-octave turbulence wash per piece, and a portrait averages seventeen pieces. Measured on
-- the live gallery with the show section filling up — 93 cards, 1,742 `feTurbulence` filters,
-- 13,968 DOM nodes — all of it rebuilt in every visitor's browser, every visit, to produce a
-- picture that has not changed since the row was written. So it is painted once, stored here,
-- and shown as an image.
--
-- SEPARATE from `portraits`, on purpose. That one holds Scan-to-save keepsakes and storage.sql
-- ends with a line to empty it after a show; these have to outlive that line. Sharing a bucket
-- would mean one evening's clean-up blanking the whole gallery.
--
-- Re-runnable, like facets.sql. Paste it into the Supabase SQL editor.

-- WebP only and 1 MB, because that is the whole of what this is for: one 480px card, measured
-- at about 11 KB. A bucket that accepts anything from anonymous visitors is a free file host
-- with your name on the bill.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('thumbs', 'thumbs', true, 1048576, array['image/webp'])
on conflict (id) do update
  set public = true,
      file_size_limit = 1048576,
      allowed_mime_types = array['image/webp'];

-- Anyone may add one, because anyone may add a portrait and the thumbnail is written in the
-- same breath. INSERT only: nobody can overwrite or delete somebody else's card through this
-- key, and reading needs no policy at all because the bucket is public.
--
-- The matching consequence, which `npm run thumbs:gc` exists to deal with: removing a portrait
-- deletes the row and leaves the image, because the browser holds no key that could delete it
-- and giving it one would let anybody delete anybody's.
drop policy if exists "anyone may add a thumbnail" on storage.objects;
create policy "anyone may add a thumbnail" on storage.objects for insert to anon
with check (bucket_id = 'thumbs');
