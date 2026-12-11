-- Follow-up hardening from the Supabase advisors.
-- 1. rls_auto_enable() is a helper for event triggers; nobody signed in should be able to call it over the API.
-- 2. Two policies called auth.uid() once per row. Wrapping it in (select ...) makes Postgres evaluate it once per query,
--    which matters as the number of logins and audit rows grows.

do $$ begin
  revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
exception when undefined_function then null;
end $$;

drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated
  using (id = (select auth.uid()) or public.is_active_staff());

drop policy if exists ai_usage_select on public.ai_usage;
create policy ai_usage_select on public.ai_usage for select to authenticated
  using (user_id = (select auth.uid()) or public.is_super_admin());
