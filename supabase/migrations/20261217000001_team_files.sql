-- Team task documents live in the private 'client-files' bucket under the folder '_team/<uuid>/<file name>'.
-- Read and upload already work through the existing "staff" policies (Tasks access). Portal logins can never match '_team'.
-- Deleting only allowed 'documents' writers, so add Tasks editors for the _team folder.
drop policy if exists "client-files team delete" on storage.objects;
create policy "client-files team delete" on storage.objects for delete to authenticated
using (bucket_id = 'client-files' and public.file_folder(name) = '_team' and public.can_write('tasks'));
