-- Pin search_path on helper functions and keep trigger functions off the public API.
alter function public.item_page(text)            set search_path = '';
alter function public.is_append_kind(text)       set search_path = '';
alter function public.touch_updated_at()         set search_path = '';
alter function public.changed_json_keys(jsonb, jsonb) set search_path = '';
alter function public.can_read(text)             set search_path = '';
alter function public.can_write(text)            set search_path = '';
alter function public.portal_guard()             set search_path = '';
alter function public.file_folder(text)          set search_path = '';

revoke execute on function public.audit_row()      from public, anon, authenticated;
revoke execute on function public.profiles_guard() from public, anon, authenticated;
revoke execute on function public.portal_guard()   from public, anon, authenticated;
revoke execute on function public.touch_updated_at() from public, anon, authenticated;
