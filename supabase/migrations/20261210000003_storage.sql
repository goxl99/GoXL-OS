-- GoXL OS: private file storage.
-- Object paths: <client_id>/<uuid>/<file name>   for client files
--               _org/<uuid>/<file name>          for company bills and receipts

insert into storage.buckets (id, name, public, file_size_limit)
values ('client-files', 'client-files', false, 26214400)      -- 25 MB per file
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

create or replace function public.file_folder(object_name text) returns text
language sql immutable as $$ select split_part(object_name, '/', 1) $$;

create policy "client-files staff read" on storage.objects for select to authenticated
using (
  bucket_id = 'client-files' and (
    case when public.file_folder(name) = '_org'
         then public.can_read('bills') or public.can_read('expenses')
         else public.can_read('documents') or public.can_read('tasks') or public.can_read('clients')
    end
  )
);

create policy "client-files portal read" on storage.objects for select to authenticated
using (
  bucket_id = 'client-files'
  and public.file_folder(name) = public.my_client_id()
  and (
    coalesce(owner_id, owner::text) = auth.uid()::text
    or exists (
      select 1 from public.client_items ci
      where ci.client_id = public.my_client_id() and ci.kind = 'doc'
        and ci.data->>'path' = storage.objects.name
        and coalesce((ci.data->>'shared')::boolean, false)
    )
  )
);

create policy "client-files staff insert" on storage.objects for insert to authenticated
with check (
  bucket_id = 'client-files' and (
    case when public.file_folder(name) = '_org'
         then public.can_write('bills') or public.can_write('expenses')
         else public.can_write('documents') or public.can_write('tasks') or public.can_write('clients')
    end
  )
);

create policy "client-files portal insert" on storage.objects for insert to authenticated
with check (
  bucket_id = 'client-files' and public.file_folder(name) = public.my_client_id()
);

create policy "client-files staff delete" on storage.objects for delete to authenticated
using (
  bucket_id = 'client-files' and (
    case when public.file_folder(name) = '_org'
         then public.can_write('bills') or public.can_write('expenses')
         else public.can_write('documents')
    end
  )
);

grant execute on function public.file_folder(text) to authenticated;
