-- Make `reports` readable the way `facets` is: through the anon key, by anyone.
-- The full table definition and the reasoning live in app/supabase/reports.sql.
drop policy if exists reports_select_public on public.reports;
create policy reports_select_public on public.reports
  for select to anon, authenticated using (true);

grant select on public.reports to anon, authenticated;
