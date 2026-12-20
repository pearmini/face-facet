-- The bucket behind Scan to save, when the free hosts will not take the picture.
--
-- Show mode uploads the rendered portrait somewhere a phone can reach it and draws the address
-- as a QR code. litterbox is tried first and catbox second; this is the third, and the only one
-- of the three that is ours. On 19 December 2026 litterbox answered 500 to every file over
-- about 64 KB for hours and then 403 to a repeating address, which at a show is the kiosk
-- blocking itself while somebody presses the button again.
--
-- Re-runnable, like facets.sql. Paste it into the Supabase SQL editor.

-- The bucket itself. Created through the storage API already; here too, so a clone of this
-- project gets it from one file rather than from a sentence in a README.
--
-- PNG only and 5 MB, because that is the whole of what this is for: one rendered portrait,
-- around 218 KB. A bucket that accepts anything from anonymous visitors is a free file host
-- with your name on the bill.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('portraits', 'portraits', true, 5242880, array['image/png'])
on conflict (id) do update
  set public = true,
      file_size_limit = 5242880,
      allowed_mime_types = array['image/png'];

-- Anyone may add one. The person pressing Scan has no account and will never have one, so the
-- policy is for `anon`, and it is INSERT only: nobody can overwrite or delete somebody else's
-- portrait through this key, and reading needs no policy at all because the bucket is public.
drop policy if exists "anyone may add a portrait png" on storage.objects;
create policy "anyone may add a portrait png" on storage.objects for insert to anon
with check (bucket_id = 'portraits');

-- Afterwards, emptying it is one line. The show is a finite evening and these are keepsakes
-- somebody already saved to their phone:
--
--   delete from storage.objects where bucket_id = 'portraits';
