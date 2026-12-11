-- GoXL OS: files for proposals and contracts that belong to a lead (no client folder exists yet).
-- Object paths: _sales/<uuid>/<file name>
-- Staff who can see or change Proposals, Contracts or CRM can read / add / remove them. Clients (portal logins) never can:
-- the portal policies only match a folder equal to the client's own id.

drop policy if exists "client-files staff read" on storage.objects;
create policy "client-files staff read" on storage.objects for select to authenticated
using (
  bucket_id = 'client-files' and (
    case public.file_folder(name)
      when '_org'   then public.can_read('bills') or public.can_read('expenses')
      when '_sales' then public.can_read('proposals') or public.can_read('contracts') or public.can_read('crm')
      else public.can_read('documents') or public.can_read('tasks') or public.can_read('clients')
    end
  )
);

drop policy if exists "client-files staff insert" on storage.objects;
create policy "client-files staff insert" on storage.objects for insert to authenticated
with check (
  bucket_id = 'client-files' and (
    case public.file_folder(name)
      when '_org'   then public.can_write('bills') or public.can_write('expenses')
      when '_sales' then public.can_write('proposals') or public.can_write('contracts') or public.can_write('crm')
      else public.can_write('documents') or public.can_write('tasks') or public.can_write('clients')
    end
  )
);

drop policy if exists "client-files staff delete" on storage.objects;
create policy "client-files staff delete" on storage.objects for delete to authenticated
using (
  bucket_id = 'client-files' and (
    case public.file_folder(name)
      when '_org'   then public.can_write('bills') or public.can_write('expenses')
      when '_sales' then public.can_write('proposals') or public.can_write('contracts') or public.can_write('crm')
      else public.can_write('documents')
    end
  )
);
