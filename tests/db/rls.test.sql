\set ON_ERROR_STOP on
\set QUIET on
create schema t;
grant usage on schema t to public;
create table t.results (ok boolean, name text);
grant all on t.results to public;

create function t.check(cond boolean, name text) returns void language plpgsql as $$
begin
  insert into t.results values (coalesce(cond,false), name);
end $$;
create function t.login(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', u::text, true);
  perform set_config('role', 'authenticated', true);
end $$;
create function t.logout() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claim.sub', '', true);
end $$;
create function t.n(q text) returns int language plpgsql as $$
declare c int; begin execute 'select count(*) from (' || q || ') s' into c; return c; end $$;
-- true when the statement is rejected (RLS violation, guard, or zero rows changed)
create function t.denied(q text) returns boolean language plpgsql as $$
declare c int;
begin
  execute q;
  get diagnostics c = row_count;
  return c = 0;
exception when others then
  return true;
end $$;
grant execute on all functions in schema t to public;

-- ---- people ----
insert into auth.users (id, email) values
 ('00000000-0000-0000-0000-00000000000a','admin@goxl.test'),
 ('00000000-0000-0000-0000-00000000000b','pm@goxl.test'),
 ('00000000-0000-0000-0000-00000000000c','team@goxl.test'),
 ('00000000-0000-0000-0000-00000000000d','fin@goxl.test'),
 ('00000000-0000-0000-0000-00000000000e','clienta@a.test'),
 ('00000000-0000-0000-0000-00000000000f','clientb@b.test'),
 ('00000000-0000-0000-0000-000000000010','gone@goxl.test');

insert into clients (id, code, name, status, data) values
 ('cA','GXL-C-0001','Client A','Active','{"handover":{"status":"Open","acc":{}}}'),
 ('cB','GXL-C-0002','Client B','Active','{}');

select bootstrap_owner('admin@goxl.test','Admin');
insert into profiles (id,email,name,role,status,access,client_id) values
 ('00000000-0000-0000-0000-00000000000b','pm@goxl.test','PM','Project Manager','Active','{"tasks":"edit","clients":"edit","meetings":"edit","documents":"edit","support":"edit"}',null),
 ('00000000-0000-0000-0000-00000000000c','team@goxl.test','Team','Team Member','Active','{"tasks":"edit","clients":"view","documents":"view","meetings":"view"}',null),
 ('00000000-0000-0000-0000-00000000000d','fin@goxl.test','Fin','Finance','Active','{"invoices":"edit","expenses":"edit","bills":"edit","clients":"view","documents":"view"}',null),
 ('00000000-0000-0000-0000-00000000000e','clienta@a.test','A Founder','Client','Active','{}','cA'),
 ('00000000-0000-0000-0000-00000000000f','clientb@b.test','B Founder','Client','Active','{}','cB'),
 ('00000000-0000-0000-0000-000000000010','gone@goxl.test','Gone','Team Member','Disabled','{"tasks":"edit","clients":"edit"}',null);

insert into client_items (client_id, kind, key, data) values
 ('cA','task','T-001','{"id":"T-001","owner":"Client","status":"week","due":5,"title":"Send balance sheet","comments":[{"by":"x","text":"hi"}],"answer":"","evidence":""}'),
 ('cA','task','T-002','{"id":"T-002","owner":"GoXL","status":"week","due":9,"title":"Internal analysis","comments":[]}'),
 ('cB','task','T-001','{"id":"T-001","owner":"Client","status":"week","due":5,"title":"B task","comments":[]}'),
 ('cA','invoice','INV-001','{"id":"INV-001","date":"2026-12-01","base":1000,"paid":0}'),
 ('cA','invoice','INV-002','{"id":"INV-002","date":null,"base":2000,"paid":0}'),
 ('cA','meeting','M-1','{"id":"M-1","status":"Approved","minutes":{"summary":["ok"]}}'),
 ('cA','meeting','M-2','{"id":"M-2","status":"Draft","minutes":{"summary":["unreviewed AI notes"]}}'),
 ('cA','doc','d1','{"_k":"d1","name":"shared.pdf","shared":true,"path":"cA/u1/shared.pdf"}'),
 ('cA','doc','d2','{"_k":"d2","name":"private.pdf","shared":false,"path":"cA/u2/private.pdf"}'),
 ('cA','doc','d4','{"_k":"d4","name":"review.pdf","shared":true,"path":"cA/u4/review.pdf","review":{"status":"Pending","ask":"2026-12-17","askBy":"GoXL"}}'),
 ('cA','doc','d5','{"_k":"d5","name":"review2.pdf","shared":true,"path":"cA/u5/review2.pdf","review":{"status":"Pending","ask":"2026-12-17","askBy":"GoXL"}}'),
 ('cA','activity','a1','{"_k":"a1","t":"internal note"}'),
 ('cA','support','s1','{"_k":"s1","from":"goxl","text":"welcome"}'),
 ('cB','doc','d3','{"_k":"d3","name":"b.pdf","shared":true,"path":"cB/u3/b.pdf"}');
insert into org_items (kind,key,data) values
 ('lead','L-1','{"id":"L-1","company":"X"}'),
 ('expense','E-1','{"id":"E-1","amt":10}'),
 ('team','Viraj','{"n":"Viraj"}');
insert into settings (key,data) values ('db.logo','{"v":{"dark":"x"}}'),('notif','{"freq":"daily"}');
insert into storage.objects (bucket_id,name,owner_id) values
 ('client-files','cA/u1/shared.pdf',null),('client-files','cA/u2/private.pdf',null),
 ('client-files','cB/u3/b.pdf',null),('client-files','_org/u9/bill.jpg',null);

-- ---- super admin ----
begin;
select t.login('00000000-0000-0000-0000-00000000000a');
select t.check(t.n('select 1 from clients')=2, 'admin sees all clients');
select t.check(t.n('select 1 from client_items')=14, 'admin sees all client items');
select t.check(t.n('select 1 from audit_log')>=0, 'admin can read audit log');
select t.check(t.n('select 1 from org_items')=3, 'admin sees org items');
select t.logout();
commit;

-- ---- team member: tasks yes, invoices no ----
begin;
select t.login('00000000-0000-0000-0000-00000000000c');
select t.check(t.n($$select 1 from client_items where kind='task'$$)=3, 'team reads tasks');
select t.check(t.n($$select 1 from client_items where kind='invoice'$$)=0, 'team cannot read invoices');
select t.check(t.denied($$insert into client_items(client_id,kind,key,data) values('cA','invoice','INV-9','{}')$$), 'team cannot insert invoices');
select t.check(not t.denied($$update client_items set data=data||'{"status":"done"}' where client_id='cA' and kind='task' and key='T-002'$$), 'team can update tasks');
select t.check(not t.denied($$insert into client_items(client_id,kind,key,data) values('cA','activity','a9','{"t":"x"}')$$), 'team can log activity');
select t.check(not t.denied($$insert into org_items(kind,key,data) values('comm','c1','{"t":"x"}')$$), 'team can queue a reminder');
select t.check(t.denied($$insert into org_items(kind,key,data) values('expense','E-9','{}')$$), 'team cannot add expenses');
select t.check(t.n('select 1 from org_items')=1, 'team sees only team list');
select t.check(t.denied($$update profiles set role='Super Admin' where id='00000000-0000-0000-0000-00000000000c'$$), 'team cannot self-promote');
select t.check(t.denied($$update settings set data='{}' where key='notif'$$), 'team cannot change settings');
select t.logout();
commit;

-- ---- finance ----
begin;
select t.login('00000000-0000-0000-0000-00000000000d');
select t.check(t.n($$select 1 from client_items where kind='invoice'$$)=2, 'finance reads invoices');
select t.check(not t.denied($$update client_items set data=data||'{"paid":500}' where kind='invoice' and key='INV-001' and client_id='cA'$$), 'finance edits invoices');
select t.check(t.denied($$update client_items set data=data||'{"status":"done"}' where kind='task' and key='T-002'$$), 'finance cannot edit tasks');
select t.check(t.n($$select 1 from client_items where kind='task'$$)=0, 'finance cannot read tasks');
select t.logout();
commit;

-- ---- disabled ----
begin;
select t.login('00000000-0000-0000-0000-000000000010');
select t.check(t.n('select 1 from clients')=0, 'disabled user sees no clients');
select t.check(t.n('select 1 from client_items')=0, 'disabled user sees no items');
select t.check(t.n('select 1 from profiles')=1, 'disabled user can still read own profile');
select t.logout();
commit;

-- ---- client A ----
begin;
select t.login('00000000-0000-0000-0000-00000000000e');
select t.check(t.n('select 1 from clients')=1, 'client sees only own client');
select t.check(t.n($$select 1 from clients where id='cB'$$)=0, 'client cannot see another client');
select t.check(t.n($$select 1 from client_items where client_id='cB'$$)=0, 'client cannot see another client''s items');
select t.check(t.n($$select 1 from client_items where kind='task'$$)=2, 'client sees own tasks');
select t.check(t.n($$select 1 from client_items where kind='invoice'$$)=1, 'client sees only issued invoices');
select t.check(t.n($$select 1 from client_items where kind='meeting'$$)=1, 'client sees only approved/scheduled meetings');
select t.check(t.n($$select 1 from client_items where kind='doc'$$)=3, 'client sees only shared documents');
select t.check(t.n($$select 1 from client_items where kind='activity'$$)=0, 'client cannot read internal activity');
select t.check(t.n('select 1 from org_items')=0, 'client cannot read company records');
select t.check(t.n('select 1 from settings')=1, 'client reads only the logo setting');
select t.check(t.n('select 1 from profiles')=1, 'client reads only own profile');
-- allowed writes
select t.check(not t.denied($$update client_items set data=data||'{"answer":"yes","status":"done","doneOn":"2026-12-10"}' where client_id='cA' and kind='task' and key='T-001'$$), 'client completes own task');
select t.check(not t.denied($$update client_items set data=jsonb_set(data,'{comments}',data->'comments'||'[{"by":"me","text":"more"}]') where client_id='cA' and kind='task' and key='T-001'$$), 'client appends a comment');
select t.check(not t.denied($$insert into client_items(client_id,kind,key,data) values('cA','doc','d9','{"name":"x","shared":true}')$$), 'client uploads a shared document');
select t.check(not t.denied($$insert into client_items(client_id,kind,key,data) values('cA','support','s9','{"from":"client","text":"hello"}')$$), 'client sends a support message');
select t.check(not t.denied($$update client_items set data=data||'{"seenC":true}' where client_id='cA' and kind='support' and key='s1'$$), 'client marks a message seen');
select t.check(not t.denied($$update client_items set data=data||'{"review":{"status":"Approved","ask":"2026-12-17","askBy":"GoXL","at":"2026-12-18","by":"Client","comment":"Looks good"}}' where client_id='cA' and kind='doc' and key='d4'$$), 'client approves a document GoXL asked them to review');
-- blocked writes
select t.check(t.denied($$update client_items set data=data||'{"gxCheck":{"status":"Reviewed"}}' where client_id='cA' and kind='doc' and key='d1'$$), 'client cannot mark their own upload as reviewed by GoXL');
select t.check(t.denied($$insert into client_items(client_id,kind,key,data) values('cA','doc','d10','{"name":"x","shared":true,"gxCheck":{"status":"Reviewed"}}')$$), 'client upload cannot claim it was reviewed');
select t.check(not t.denied($$insert into client_items(client_id,kind,key,data) values('cA','doc','d11','{"name":"x","shared":true,"gxCheck":{"status":"Pending"}}')$$), 'client upload starts as waiting for GoXL to check');
select t.check(t.denied($$update client_items set data=data||'{"review":{"status":"Approved"}}' where client_id='cA' and kind='doc' and key='d1'$$), 'client cannot approve a document with no review request');
select t.check(t.denied($$update client_items set data=data||'{"review":{"status":"Changes requested","ask":"2026-12-17","askBy":"GoXL"}}' where client_id='cA' and kind='doc' and key='d5'$$), 'client cannot decide without a comment when asking for changes');
select t.check(t.denied($$update client_items set data=data||'{"name":"renamed.pdf"}' where client_id='cA' and kind='doc' and key='d5'$$), 'client cannot rename a document');
select t.check(t.denied($$update client_items set data=data||'{"review":{"status":"Approved","ask":"2099-01-01","askBy":"GoXL"}}' where client_id='cA' and kind='doc' and key='d5'$$), 'client cannot change the review request itself');
select t.check(t.denied($$update client_items set data=data||'{"review":{"status":"Approved"}}' where client_id='cA' and kind='doc' and key='d2'$$), 'client cannot touch a private document');
select t.check(t.denied($$update client_items set data=data||'{"status":"done"}' where client_id='cA' and kind='task' and key='T-002'$$), 'client cannot touch GoXL tasks');
select t.check(t.denied($$update client_items set data=data||'{"due":99}' where client_id='cA' and kind='task' and key='T-001'$$), 'client cannot change due day');
select t.check(t.denied($$update client_items set data=data||'{"owner":"GoXL"}' where client_id='cA' and kind='task' and key='T-001'$$), 'client cannot reassign');
select t.check(t.denied($$update client_items set data=data||'{"comments":[]}' where client_id='cA' and kind='task' and key='T-001'$$), 'client cannot delete comments');
select t.check(t.denied($$update client_items set data=data||'{"status":"backlog"}' where client_id='cA' and kind='task' and key='T-001'$$), 'client cannot set arbitrary status');
select t.check(not t.denied($$update client_items set data=data||'{"status":"review"}' where client_id='cA' and kind='task' and key='T-001'$$), 'client can send own task for review');
select t.check(not t.denied($$update client_items set data=data||jsonb_build_object('status','waiting','comments',(data->'comments')||'[{"text":"Help needed","help":true}]'::jsonb) where client_id='cA' and kind='task' and key='T-001'$$), 'client can ask for help on own task');
select t.check(t.denied($$insert into client_items(client_id,kind,key,data) values('cA','task','T-9','{"owner":"Client"}')$$), 'client cannot create tasks');
select t.check(t.denied($$insert into client_items(client_id,kind,key,data) values('cA','doc','d8','{"name":"x","shared":false}')$$), 'client cannot add private docs');
select t.check(t.denied($$insert into client_items(client_id,kind,key,data) values('cB','doc','d7','{"name":"x","shared":true}')$$), 'client cannot write into another client');
select t.check(t.denied($$insert into client_items(client_id,kind,key,data) values('cA','support','s8','{"from":"goxl","text":"fake"}')$$), 'client cannot impersonate GoXL');
select t.check(t.denied($$update client_items set data=data||'{"paid":9999}' where kind='invoice' and key='INV-001'$$), 'client cannot edit invoices');
select t.check(t.denied($$delete from client_items where client_id='cA' and kind='task'$$), 'client cannot delete tasks');
select t.check(t.denied($$update clients set name='Hacked' where id='cA'$$), 'client cannot edit the client record');
select t.check(t.denied($$update profiles set status='Active', role='Super Admin' where id='00000000-0000-0000-0000-00000000000e'$$), 'client cannot promote self');
select t.check(t.denied($$insert into org_items(kind,key,data) values('lead','L-9','{}')$$), 'client cannot add leads');
select t.check(t.denied($$insert into org_items(kind,key,data) values('comm','c9','{}')$$), 'client cannot add comms');
select portal_accept_handover('{"D1":"2026-12-10"}'::jsonb, '2026-12-11');
select t.logout();
commit;
select t.check((select data->'handover'->'acc'->>'D1' from clients where id='cA')='2026-12-10', 'handover acceptance recorded');
select t.check((select data->'handover'->>'status' from clients where id='cA')='Open', 'handover acceptance keeps other fields');

-- ---- storage ----
begin;
select t.login('00000000-0000-0000-0000-00000000000e');
select t.check(t.n($$select 1 from storage.objects where name='cA/u1/shared.pdf'$$)=1, 'client opens shared file');
select t.check(t.n($$select 1 from storage.objects where name='cA/u2/private.pdf'$$)=0, 'client cannot open private file');
select t.check(t.n($$select 1 from storage.objects where name like 'cB/%' or name like '_org/%'$$)=0, 'client cannot open other folders');
select t.check(not t.denied($$insert into storage.objects(bucket_id,name,owner_id) values('client-files','cA/u5/mine.pdf','00000000-0000-0000-0000-00000000000e')$$), 'client uploads into own folder');
select t.check(t.n($$select 1 from storage.objects where name='cA/u5/mine.pdf'$$)=1, 'client reads own upload');
select t.check(t.denied($$insert into storage.objects(bucket_id,name) values('client-files','cB/u6/x.pdf')$$), 'client cannot upload into another folder');
select t.logout();
commit;
begin;
select t.login('00000000-0000-0000-0000-00000000000d');
select t.check(t.n($$select 1 from storage.objects where name like '_org/%'$$)=1, 'finance opens company bills');
select t.check(t.n($$select 1 from storage.objects where name like 'cA/%'$$)>=1, 'finance opens client files (documents view)');
select t.logout();
commit;

-- ---- storage: files of leads (_sales folder, before a client exists) ----
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000011','sales@goxl.test');
insert into profiles (id,email,name,role,status,access,client_id) values
 ('00000000-0000-0000-0000-000000000011','sales@goxl.test','Sales','Team Member','Active','{"proposals":"edit"}',null);
insert into storage.objects (bucket_id,name,owner_id) values ('client-files','_sales/u1/proposal.pdf',null);
begin;
select t.login('00000000-0000-0000-0000-000000000011');
select t.check(t.n($$select 1 from storage.objects where name='_sales/u1/proposal.pdf'$$)=1, 'sales editor opens a lead file');
select t.check(not t.denied($$insert into storage.objects(bucket_id,name) values('client-files','_sales/u2/new.pdf')$$), 'sales editor uploads a lead file');
select t.check(t.n($$select 1 from storage.objects where name like 'cA/%' or name like '_org/%'$$)=0, 'sales editor cannot open client or company files');
select t.check(t.denied($$insert into storage.objects(bucket_id,name) values('client-files','cA/u7/x.pdf')$$), 'sales editor cannot upload into a client folder');
select t.logout();
commit;
begin;
select t.login('00000000-0000-0000-0000-00000000000c');
select t.check(t.n($$select 1 from storage.objects where name like '_sales/%'$$)=0, 'team member without sales access cannot open lead files');
select t.check(t.denied($$insert into storage.objects(bucket_id,name) values('client-files','_sales/u3/x.pdf')$$), 'team member without sales access cannot upload lead files');
select t.logout();
commit;
begin;
select t.login('00000000-0000-0000-0000-00000000000e');
select t.check(t.n($$select 1 from storage.objects where name like '_sales/%'$$)=0, 'client cannot open lead files');
select t.check(t.denied($$insert into storage.objects(bucket_id,name) values('client-files','_sales/u4/x.pdf')$$), 'client cannot upload lead files');
select t.logout();
commit;

-- ---- guards ----
begin;
select t.login('00000000-0000-0000-0000-00000000000a');
select t.check(t.denied($$update profiles set status='Disabled' where id='00000000-0000-0000-0000-00000000000a'$$), 'last Super Admin cannot be disabled');
select t.check(not t.denied($$update profiles set role='Finance' where id='00000000-0000-0000-0000-00000000000c'$$), 'admin can change a role');
select t.check(t.denied($$delete from audit_log$$), 'audit log cannot be deleted from the app');
select t.logout();
commit;
select t.check((select count(*) from audit_log where table_name='client_items')>0, 'audit log records item changes');
select t.check((select count(*) from audit_log where kind in ('activity','comm','support'))=0, 'chatty kinds are not audited');
select t.check(exists(select 1 from audit_log where changed_keys @> array['answer']), 'audit log records changed keys');

-- ---- notifications ----
select t.check((select count(*) from notification_queue where kind='invoice' and event='created')>=2, 'new invoices are queued for email');
begin;
select t.login('00000000-0000-0000-0000-00000000000a');
insert into client_items (client_id, kind, key, data) values ('cA','invoice','PAST-1','{"id":"PAST-1","ms":"Old","past":true,"base":100,"paid":0}'::jsonb), ('cA','invoice','NEW-1','{"id":"NEW-1","ms":"Fresh","base":100,"paid":0}'::jsonb);
select t.logout();
commit;
select t.check((select count(*) from notification_queue where key='PAST-1')=0, 'a past invoice is not emailed');
select t.check((select count(*) from notification_queue where key='NEW-1' and event='created')=1, 'an ordinary new invoice still is');
delete from client_items where client_id='cA' and key in ('PAST-1','NEW-1');
begin;
select t.login('00000000-0000-0000-0000-00000000000a');
update client_items set data = jsonb_set(data,'{note}','"x"') where client_id='cA' and kind='invoice' and key='INV-001';
select t.logout();
commit;
select t.check((select count(*) from notification_queue where key='INV-001' and event='updated')=0, 'an edit that is not a status change is not emailed');
begin;
select t.login('00000000-0000-0000-0000-00000000000a');
update client_items set data = jsonb_set(data,'{status}','"Paid"') where client_id='cA' and kind='invoice' and key='INV-001';
update client_items set data = jsonb_set(data,'{status}','"Overdue"') where client_id='cA' and kind='invoice' and key='INV-001';
select t.logout();
commit;
select t.check((select count(*) from notification_queue where key='INV-001' and event='updated')=1, 'repeat status changes within 10 minutes send one email');
begin;
select t.login('00000000-0000-0000-0000-00000000000a');
insert into client_items (client_id, kind, key, data) values ('cA','activity','act-n1','{"t":"note"}');
select t.logout();
commit;
select t.check((select count(*) from notification_queue where key='act-n1')=0, 'activity lines are not emailed');
-- document and task events: shared, review (asked / decided), GoXL check, task details edited
begin;
select t.login('00000000-0000-0000-0000-00000000000a');
insert into client_items (client_id, kind, key, data) values
  ('cA','doc','nd-1','{"name":"Contract.pdf","by":"GoXL","shared":false}'::jsonb),
  ('cA','doc','nd-2','{"name":"Bank statement.pdf","by":"Asha","shared":true,"gxCheck":{"status":"Pending"}}'::jsonb),
  ('cA','task','nt-1','{"title":"Send balance sheet","owner":"Client","status":"week","due":10}'::jsonb),
  ('cA','task','nt-2','{"title":"Internal prep","owner":"GoXL","status":"week","due":10}'::jsonb);
select t.logout();
commit;
begin;
select t.login('00000000-0000-0000-0000-00000000000a');
update client_items set data = jsonb_set(data,'{shared}','true') where client_id='cA' and kind='doc' and key='nd-1';
select t.logout();
commit;
select t.check((select count(*) from notification_queue where key='nd-1' and event='shared' and client_visible)=1, 'sharing a document with the client is emailed');
begin;
select t.login('00000000-0000-0000-0000-00000000000a');
update client_items set data = data || '{"review":{"status":"Pending","ask":"2026-12-18","askBy":"Viraj","note":"Please confirm the fees"}}'::jsonb where client_id='cA' and kind='doc' and key='nd-1';
select t.logout();
commit;
select t.check((select count(*) from notification_queue where key='nd-1' and event='review' and status='Pending' and msg='Please confirm the fees')=1, 'a review request is emailed with its note');
begin;
select t.login('00000000-0000-0000-0000-00000000000a');
update client_items set data = jsonb_set(data,'{gxCheck}','{"status":"Query","by":"Viraj","note":"Send the last 6 months"}'::jsonb) where client_id='cA' and kind='doc' and key='nd-2';
select t.logout();
commit;
select t.check((select count(*) from notification_queue where key='nd-2' and event='check' and status='Query' and msg='Send the last 6 months' and client_visible)=1, 'GoXL commenting on a client file is emailed to the client');
begin;
select t.login('00000000-0000-0000-0000-00000000000a');
update client_items set data = jsonb_set(data,'{gxCheck}','{"status":"Reviewed","by":"Viraj","note":"Thanks, this is fine"}'::jsonb) where client_id='cA' and kind='doc' and key='nd-2';
select t.logout();
commit;
select t.check((select count(*) from notification_queue where key='nd-2' and event='check')=2, 'a later approval is a separate email, not swallowed by the 10 minute rule');
begin;
select t.login('00000000-0000-0000-0000-00000000000a');
update client_items set data = jsonb_set(data,'{name}','"Contract v2.pdf"') where client_id='cA' and kind='doc' and key='nd-1';
select t.logout();
commit;
select t.check((select count(*) from notification_queue where key='nd-1' and event<>'created')=2, 'renaming a document sends nothing');
begin;
select t.login('00000000-0000-0000-0000-00000000000a');
update client_items set data = data || '{"due":14,"priority":"High"}'::jsonb where client_id='cA' and kind='task' and key='nt-1';
update client_items set data = jsonb_set(data,'{desc}','"Latest year only"') where client_id='cA' and kind='task' and key='nt-1';
update client_items set data = jsonb_set(data,'{due}','12') where client_id='cA' and kind='task' and key='nt-2';
select t.logout();
commit;
select t.check((select count(*) from notification_queue where key='nt-1' and event='edited' and msg='Changed: due date, priority')=1, 'changing a client task is emailed and says what changed');
select t.check((select count(*) from notification_queue where key='nt-1' and event='edited')=1, 'several edits within 10 minutes send one email');
select t.check((select count(*) from notification_queue where key='nt-2' and event='edited')=0, 'details of GoXL''s own internal tasks are not emailed');
delete from client_items where client_id='cA' and key in ('nd-1','nd-2','nt-1','nt-2');
begin;
select t.login('00000000-0000-0000-0000-00000000000c');
select t.check(t.denied($$select * from notification_queue$$), 'app users cannot read the email queue');
select t.logout();
commit;


-- ---- Google Calendar tables ----
begin;
select t.login('00000000-0000-0000-0000-00000000000c');
select t.check(t.denied($$select * from calendar_connections$$), 'app users cannot read calendar tokens');
select t.check(t.denied($$select * from calendar_events$$), 'app users cannot read calendar event links');
select t.check(t.denied($$insert into calendar_connections(kind,user_id,refresh_token) values ('shared','00000000-0000-0000-0000-00000000000c','x')$$), 'app users cannot write calendar tokens');
select t.logout();
commit;
insert into calendar_connections(kind,user_id,refresh_token) values ('shared','00000000-0000-0000-0000-00000000000a','tok');
select t.check(t.denied($$insert into calendar_connections(kind,user_id,refresh_token) values ('shared','00000000-0000-0000-0000-00000000000b','tok2')$$), 'only one shared calendar can exist');
select t.check(t.denied($$insert into calendar_connections(kind,user_id,refresh_token) values ('client','00000000-0000-0000-0000-00000000000b','tok3')$$), 'a client connection must name its client');
begin;
select t.login('00000000-0000-0000-0000-00000000000a');
insert into client_items (client_id, kind, key, data) values ('cA','meeting','M-CAL1','{"title":"Weekly","day":3,"time":"10:00","status":"Scheduled"}');
update client_items set data = data || '{"day":4}' where client_id='cA' and key='M-CAL1';
delete from client_items where client_id='cA' and key='M-CAL1';
select t.logout();
commit;
select t.check(true, 'meeting create, move and delete still save with the calendar trigger in place');
delete from calendar_connections;

-- ---- WhatsApp messages ----
insert into whatsapp_messages (wa_id,direction,body,wa_message_id,status) values
 ('919876543210','in','will meet tomorrow','wamid.1','received'),
 ('919876543210','out','ok see you','wamid.2','sent');
select t.check(t.denied($$insert into whatsapp_messages (wa_id,direction,body) values ('abc','in','x')$$), 'a WhatsApp number must be digits only');
select t.check(t.denied($$insert into whatsapp_messages (wa_id,direction,body,wa_message_id) values ('919876543210','in','dup','wamid.1')$$), 'the same WhatsApp message cannot be stored twice');
begin;
select t.login('00000000-0000-0000-0000-00000000000a');
select t.check(t.n('select 1 from whatsapp_messages')=2, 'Super Admin can read WhatsApp messages');
select t.check(t.denied($$insert into whatsapp_messages (wa_id,direction,body) values ('919876543210','out','forged')$$), 'even Super Admin cannot write messages from the app (only the function can)');
select t.check(t.denied($$update whatsapp_messages set body='edited'$$), 'messages cannot be edited from the app');
select t.check(t.denied($$delete from whatsapp_messages$$), 'messages cannot be deleted from the app');
select t.logout();
commit;
begin;
select t.login('00000000-0000-0000-0000-00000000000b');
select t.check(t.n('select 1 from whatsapp_messages')=0, 'a role without Communication access sees no WhatsApp messages');
select wa_mark_read('919876543210');
select t.logout();
commit;
select t.check((select count(*) from whatsapp_messages where read_at is not null)=0, 'mark-read does nothing without Communication access');
update profiles set access = access || '{"communication":"view"}' where email='pm@goxl.test';
begin;
select t.login('00000000-0000-0000-0000-00000000000b');
select t.check(t.n('select 1 from whatsapp_messages')=2, 'Communication view access can read WhatsApp messages');
select wa_mark_read('919876543210');
select t.logout();
commit;
select t.check((select count(*) from whatsapp_messages where read_at is not null)=1, 'mark-read marks incoming messages only');
begin;
select t.login('00000000-0000-0000-0000-00000000000e');
select t.check(t.n('select 1 from whatsapp_messages')=0, 'a client login sees no WhatsApp messages');
select t.check(t.denied($$select wa_mark_read('919876543210')$$) or (select count(*) from whatsapp_messages)=0, 'a client cannot mark messages read');
select t.logout();
commit;
begin;
set local role anon;
select t.check(t.denied($$select * from whatsapp_messages$$), 'signed-out visitors cannot read WhatsApp messages');
select t.logout();
commit;
update profiles set access = access - 'communication' where email='pm@goxl.test';
delete from whatsapp_messages;

-- ---- Team task board (org_items kind ttask, page "tasks") ----
begin;
select t.login('00000000-0000-0000-0000-00000000000c');
insert into org_items (kind,key,data) values ('ttask','TT-1','{"id":"TT-1","title":"Prepare deck","who":"Team","status":"todo"}');
select t.check(t.n($$select 1 from org_items where kind='ttask'$$)=1, 'Team Member with Tasks edit can add and read a team task');
update org_items set data = data || '{"status":"done"}' where kind='ttask' and key='TT-1';
select t.check((select data->>'status' from org_items where key='TT-1')='done', 'Team Member can mark a team task done');
select t.logout();
commit;
begin;
select t.login('00000000-0000-0000-0000-00000000000d');
select t.check(t.n($$select 1 from org_items where kind='ttask'$$)=0, 'Finance (no Tasks access) cannot see team tasks');
select t.check(t.denied($$insert into org_items (kind,key,data) values ('ttask','TT-2','{"id":"TT-2"}')$$), 'Finance cannot add a team task');
select t.logout();
commit;
begin;
select t.login('00000000-0000-0000-0000-00000000000e');
select t.check(t.n($$select 1 from org_items where kind='ttask'$$)=0, 'a client login cannot see team tasks');
select t.check(t.denied($$insert into org_items (kind,key,data) values ('ttask','TT-3','{"id":"TT-3"}')$$), 'a client login cannot add a team task');
select t.logout();
commit;
update profiles set access = access || '{"tasks":"view"}' where email='fin@goxl.test';
begin;
select t.login('00000000-0000-0000-0000-00000000000d');
select t.check(t.n($$select 1 from org_items where kind='ttask'$$)=1, 'Tasks view access can read team tasks');
select t.check(t.denied($$insert into org_items (kind,key,data) values ('ttask','TT-4','{"id":"TT-4"}')$$), 'Tasks view access cannot add a team task');
update org_items set data = data || '{"status":"todo"}' where key='TT-1';
select t.check((select data->>'status' from org_items where key='TT-1')<>'todo', 'Tasks view access cannot change a team task');
select t.logout();
commit;
begin;
select t.login('00000000-0000-0000-0000-00000000000c');
delete from org_items where kind='ttask' and key='TT-1';
select t.check(t.n($$select 1 from org_items where kind='ttask'$$)=0, 'Team Member with Tasks edit can delete a team task');
select t.logout();
commit;
select t.check(public.item_page('ttask')='tasks', 'team tasks follow the Tasks page permission');

-- ---- RLS speed helpers (readable_kinds / writable_kinds) ----
select t.check((select bool_and(public.item_page(k) is not null) from unnest(public.item_kinds()) k), 'every listed record kind maps to a page');
select t.check((select count(*) from pg_constraint where conname='org_items_kind_check' and pg_get_constraintdef(oid) ~ 'ttask') = 1, 'org_items kind check includes team tasks');
begin;
select t.login('00000000-0000-0000-0000-00000000000a');
select t.check(cardinality(public.readable_kinds()) = cardinality(public.item_kinds()), 'Super Admin can read every record kind');
select t.check(cardinality(public.writable_kinds()) = cardinality(public.item_kinds()), 'Super Admin can change every record kind');
select t.logout();
commit;
begin;
select t.login('00000000-0000-0000-0000-00000000000d');
select t.check(not ('meeting' = any (public.readable_kinds())) and 'invoice' = any (public.writable_kinds()), 'Finance reads no meetings but changes invoices');
select t.logout();
commit;
begin;
select t.login('00000000-0000-0000-0000-00000000000e');
select t.check(cardinality(public.readable_kinds()) = 0 and cardinality(public.writable_kinds()) = 0, 'a client login has no staff record kinds');
select t.logout();
commit;
begin;
select t.login('00000000-0000-0000-0000-000000000010');
select t.check(cardinality(public.readable_kinds()) = 0, 'a disabled login reads no record kinds');
select t.logout();
commit;

-- ---- CA batches (org_items kind cabatch, page "accdash") ----
update profiles set access = access || '{"accdash":"edit"}' where email='fin@goxl.test';
begin;
select t.login('00000000-0000-0000-0000-00000000000d');
insert into org_items (kind,key,data) values ('cabatch','2026-11','{"id":"2026-11","status":"Collecting","checks":{},"queries":[]}');
select t.check(t.n($$select 1 from org_items where kind='cabatch'$$)=1, 'Finance with Accounts overview edit can add and read a CA batch');
update org_items set data = data || '{"status":"Ready"}' where kind='cabatch' and key='2026-11';
select t.check((select data->>'status' from org_items where kind='cabatch')='Ready', 'Finance can change the CA batch status');
select t.logout();
commit;
begin;
select t.login('00000000-0000-0000-0000-00000000000c');
select t.check(t.n($$select 1 from org_items where kind='cabatch'$$)=0, 'Team Member (no Accounts overview access) cannot see CA batches');
select t.check(t.denied($$insert into org_items (kind,key,data) values ('cabatch','2026-10','{"id":"2026-10"}')$$), 'Team Member cannot add a CA batch');
select t.logout();
commit;
begin;
select t.login('00000000-0000-0000-0000-00000000000e');
select t.check(t.n($$select 1 from org_items where kind='cabatch'$$)=0, 'a client login cannot see CA batches');
select t.check(t.denied($$insert into org_items (kind,key,data) values ('cabatch','2026-09','{"id":"2026-09"}')$$), 'a client login cannot add a CA batch');
select t.logout();
commit;
update profiles set access = access || '{"accdash":"view"}' where email='fin@goxl.test';
begin;
select t.login('00000000-0000-0000-0000-00000000000d');
select t.check(t.n($$select 1 from org_items where kind='cabatch'$$)=1, 'view access can read the CA batch');
select t.check(t.denied($$insert into org_items (kind,key,data) values ('cabatch','2026-08','{"id":"2026-08"}')$$), 'view access cannot add a CA batch');
select t.logout();
commit;
delete from org_items where kind='cabatch';
update profiles set access = access - 'accdash' where email='fin@goxl.test';

-- ---- Meeting requests and session input by a client login ----
begin;
select t.login('00000000-0000-0000-0000-00000000000e');
insert into client_items (client_id,kind,key,data) values ('cA','meeting','M-REQ1','{"id":"M-REQ1","title":"Pricing","status":"Requested","from":"client"}');
select t.check(t.n($$select 1 from client_items where key='M-REQ1'$$)=1, 'a client can request a meeting and sees their request');
select t.check(t.denied($$insert into client_items (client_id,kind,key,data) values ('cA','meeting','M-REQ2','{"id":"M-REQ2","title":"x","status":"Scheduled","from":"client"}')$$), 'a client cannot create an already-scheduled meeting');
select t.check(t.denied($$insert into client_items (client_id,kind,key,data) values ('cB','meeting','M-REQ3','{"id":"M-REQ3","title":"x","status":"Requested","from":"client"}')$$), 'a client cannot request a meeting for another client');
select t.check(t.denied($$update client_items set data = data || '{"status":"Scheduled"}' where key='M-REQ1'$$), 'a client cannot confirm their own request');
select t.logout();
commit;
begin;
select t.login('00000000-0000-0000-0000-00000000000f');
select t.check(t.n($$select 1 from client_items where key='M-REQ1'$$)=0, 'another client does not see the request');
select t.logout();
commit;
insert into client_items (client_id,kind,key,data) values ('cA','session','S-9','{"n":9,"topic":"Review","status":"Completed","decisions":[{"t":"Start in March","ack":null,"by":"goxl"}],"fb":null,"notes":"internal"}');
begin;
select t.login('00000000-0000-0000-0000-00000000000e');
update client_items set data = jsonb_set(data,'{decisions,0,ack}','"2026-12-12"') where key='S-9';
select t.check((select data->'decisions'->0->>'ack' from client_items where key='S-9')='2026-12-12', 'a client can confirm a decision');
update client_items set data = jsonb_set(data,'{decisions}', (data->'decisions') || '[{"t":"Send samples","by":"client","ack":"2026-12-12"}]'::jsonb) where key='S-9';
select t.check((select jsonb_array_length(data->'decisions') from client_items where key='S-9')=2, 'a client can add their own decision');
update client_items set data = data || '{"fb":{"rating":"Good","c":"Useful","date":"2026-12-12"}}' where key='S-9';
select t.check((select data->'fb'->>'rating' from client_items where key='S-9')='Good', 'a client can review a session');
select t.check(t.denied($$update client_items set data = jsonb_set(data,'{decisions,0,t}','"Changed"') where key='S-9'$$), 'a client cannot rewrite a GoXL decision');
select t.check(t.denied($$update client_items set data = jsonb_set(data,'{decisions}', (data->'decisions') || '[{"t":"fake","by":"goxl"}]'::jsonb) where key='S-9'$$), 'a client cannot add a decision as GoXL');
select t.check(t.denied($$update client_items set data = data || '{"topic":"Other"}' where key='S-9'$$), 'a client cannot change the session topic');
select t.check(t.denied($$update client_items set data = data || '{"fb":{"rating":"Great"}}' where key='S-9'$$), 'an invalid rating is refused');
select t.logout();
commit;
begin;
select t.login('00000000-0000-0000-0000-00000000000f');
select t.check(t.n($$select 1 from client_items where key='S-9'$$)=0, 'another client does not see the session');
select t.logout();
commit;
delete from client_items where key in ('M-REQ1','S-9');

-- ---- ordering ----
select t.check((select array_agg(key order by seq) from client_items where client_id='cA' and kind='invoice')=array['INV-001','INV-002'], 'seq preserves insertion order');

-- ---- attendance and team projects ----
begin;
select t.login('00000000-0000-0000-0000-00000000000c');
select t.check((select user_id from attendance_save()) = '00000000-0000-0000-0000-00000000000c', 'staff can record attendance');
select t.check((select note from attendance_save('did work')) = 'did work', 'staff can save a daily update');
select t.check(t.denied($$update attendance set check_in = now() - interval '3 hours'$$), 'staff cannot edit attendance times');
select t.check(t.denied($$insert into org_items (kind,key,data) values ('tproject','TP-X','{}')$$), 'a team member cannot create a project');
select t.logout();
select t.login('00000000-0000-0000-0000-00000000000d');
select t.check(t.n($$select 1 from attendance$$)=0, 'staff do not see each other''s attendance');
select t.logout();
select t.login('00000000-0000-0000-0000-00000000000b');
select t.check(t.n($$select 1 from attendance$$)=1, 'a project manager sees the team attendance');
select t.check(not t.denied($$insert into org_items (kind,key,data) values ('tproject','TP-1','{}')$$), 'a project manager can create a project');
select t.logout();
select t.login('00000000-0000-0000-0000-00000000000e');
select t.check(t.denied($$select attendance_save()$$), 'a client cannot record attendance');
select t.check(t.n($$select 1 from attendance$$)=0 and t.n($$select 1 from org_items where kind='tproject'$$)=0, 'a client sees neither attendance nor projects');
select t.logout();
commit;

-- ---- bank lines ----
begin;
select t.login('00000000-0000-0000-0000-00000000000d');
select t.check(t.denied($$insert into org_items (kind,key,data) values ('bankline','BL-0','{}')$$), 'staff without accounts access cannot add a bank line');
select t.logout();
select t.login('00000000-0000-0000-0000-00000000000e');
select t.check(t.n($$select 1 from org_items where kind='bankline'$$)=0 and t.denied($$insert into org_items (kind,key,data) values ('bankline','BL-1','{}')$$), 'a client cannot see or add bank lines');
select t.logout();
commit;

\set A '00000000-0000-0000-0000-0000000000f1'
\set B '00000000-0000-0000-0000-0000000000f2'
\set D '00000000-0000-0000-0000-00000000000a'
-- ---- GoXL Tech member ----
begin;
insert into auth.users(id,email) values (:'A','ayush@t.in'),(:'B','pranjal@t.in');
insert into profiles(id,email,name,role,status,access) values
 (:'A','ayush@t.in','Ayush K','Tech Member','Active','{"tasks":"edit","crm":"edit","clients":"edit"}'),
 (:'B','pranjal@t.in','Pranjal S','Tech Member','Active','{}');
insert into org_items(kind,key,data) values
 ('tproject','TP-T','{"name":"Bot","code":"GXL-C-9","biz":"GoXL Tech","notes":"secret"}'),
 ('tproject','TP-C','{"name":"Consulting job","biz":"GoXL Consulting"}'),
 ('ttask','TA','{"title":"A work","who":"Ayush K","status":"todo","due":"2020-01-01","projectId":"TP-T"}'),
 ('ttask','TB','{"title":"B waits","who":"Pranjal S","status":"todo","projectId":"TP-T","deps":["TA"],"notes":"private"}'),
 ('ttask','TC','{"title":"Unrelated","who":"Pranjal S","status":"todo","projectId":"TP-T"}'),
 ('lead','L-T','{"company":"X"}');
select t.login(:'A');
select t.check(t.n($$select 1 from org_items$$)=0 and t.n($$select 1 from client_items$$)=0 and t.n($$select 1 from clients$$)=0 and t.n($$select 1 from settings$$)=0, 'tech member reads no company tables, even with old page access left on the login');
select t.check(t.n($$select 1 from profiles$$)=1, 'tech member sees only their own profile');
select t.check(t.denied($$insert into org_items (kind,key,data) values ('comm','C-X','{}')$$), 'tech member cannot append company records');
select t.check(jsonb_array_length(tech_home()->'tasks')=1, 'tech member sees own task only');
select t.check(tech_home()->'tasks'->0->'blocks'->0->>'title'='B waits', 'tech member sees the task they are blocking');
select t.check(not (tech_home()::text ilike '%private%') and not (tech_home()::text ilike '%Unrelated%') and not (tech_home()::text ilike '%secret%') and not (tech_home()::text ilike '%Consulting job%'), 'no hidden task, note or project leaks');
select tech_set_status('TA','progress');
select tech_timer('TA');
select t.check(tech_home()->>'running'='TA', 'timer runs');
select tech_set_status('TA','done');
select t.check(tech_home()->>'running' is null and tech_home()->'tasks'->0->>'status'='done', 'done stops the timer');
select t.check(t.denied($$select tech_set_status('TB','done')$$) and t.denied($$select tech_timer('TC')$$) and t.denied($$select tech_set_status('nope','done')$$), 'tech member cannot touch other tasks');
select t.check(t.denied($$select tech_require_own('TA')$$), 'internal helpers are not callable');
select t.check(t.denied($$insert into tech_grants values (auth.uid(),'dash','','')$$) and t.denied($$select tech_dashboard(current_date,current_date)$$), 'tech member cannot grant themselves anything');
select t.check(t.denied(format($$insert into storage.objects(bucket_id,name) values ('client-files','_tech/%s/x/a.pdf')$$, :'B')) and t.denied($$insert into storage.objects(bucket_id,name) values ('client-files','_team/x/a.pdf')$$), 'tech member uploads only into own folder');
insert into storage.objects(bucket_id,name) values ('client-files','_tech/' || :'A' || '/x/a.pdf');
select t.check(t.denied(format($$select tech_add_file(null,'_tech/%s/x/a.pdf','a')$$, :'B')) and t.denied(format($$select tech_add_file('TB','_tech/%s/x/a.pdf','a')$$, :'A')), 'file records only for own folder and own task');
select tech_send_review(tech_add_file('TA','_tech/' || :'A' || '/x/a.pdf','a.pdf'));
select t.check(tech_home()->'files'->0->>'status'='review', 'file sent for review');
select t.check(t.denied($$select tech_review((select id from tech_files limit 1), true)$$), 'member cannot approve own file');
select t.check((select note from attendance_save('x'))='x', 'tech member records attendance');
select t.logout();
select t.login(:'B');
select t.check(t.n($$select 1 from storage.objects$$)=0 and t.n($$select 1 from tech_files$$)=0 and t.n($$select 1 from tech_time$$)=0 and t.n($$select 1 from attendance$$)=0, 'one member sees nothing of another');
select t.check((tech_home()->'tasks') @> '[{"id":"TB"}]' and (tech_home()->'tasks')::text like '%A work%', 'member sees what their task depends on');
select t.logout();
select t.login(:'D');
select tech_review((select id from tech_files limit 1), false, 'fix page 2');
insert into tech_grants values (:'B','project','TP-C',''),(:'B','doc','_tech/' || :'A' || '/x/a.pdf','a.pdf');
select t.check((tech_dashboard('2000-01-01','2100-01-01')->>'projects')::int=1 and (tech_dashboard('2000-01-01','2100-01-01')->>'blocked')::int=0 and (tech_dashboard('2000-01-01','2100-01-01')->>'done')::int=1, 'admin dashboard counts Tech work');
select t.check(jsonb_array_length(tech_dashboard(current_date-1,current_date+1,:'A')->'people')=1, 'dashboard filters by person');
select t.logout();
select t.login(:'B');
select t.check(t.n($$select 1 from storage.objects$$)=1, 'a shared document becomes visible');
select t.check(not ((tech_home()->'projects')::text like '%Consulting%'), 'a Consulting project is never listed, even if granted');
select t.logout();
update profiles set name='Ayush K' where id=:'B';
select t.login(:'A');
select t.check(jsonb_array_length(tech_home()->'tasks')=0, 'two logins with one name match no tasks');
select t.logout();
update profiles set status='Disabled' where id=:'A';
select t.login(:'A');
select t.check(t.denied($$select tech_home()$$) and t.n($$select 1 from tech_files$$)=0, 'a disabled member gets nothing');
select t.logout();
delete from org_items where key in ('TP-T','TP-C','TA','TB','TC','L-T');
delete from storage.objects where name like '\_tech/%';
delete from profiles where id in (:'A',:'B');
commit;

-- ---- Team Space ----
\set C '00000000-0000-0000-0000-00000000000e'
\set F '00000000-0000-0000-0000-0000000000f3'
\set G '00000000-0000-0000-0000-0000000000f4'
begin;
insert into auth.users(id,email) values (:'F','m1@t.in'),(:'G','m2@t.in');
insert into profiles(id,email,name,role,status) values (:'F','m1@t.in','Mem One','Tech Member','Active'),(:'G','m2@t.in','Mem Two','Tech Member','Active');
select t.login(:'D');
insert into ladder_steps(user_id,title,path) values (:'F','Deep Work','_ladder/x/a.pdf');
insert into storage.objects(bucket_id,name) values ('client-files','_ladder/x/a.pdf');
select t.logout();
select t.login(:'F');
select t.check(t.n($$select 1 from ladder_steps$$)=1 and t.n($$select 1 from storage.objects where name like '\_ladder/%'$$)=1, 'member sees own ladder step and its file');
select ladder_mark((select id from ladder_steps), 'done', 'good');
select t.check((select status from ladder_steps)='done', 'member marks own step');
select t.check(t.denied($$update ladder_steps set title='x'$$) and t.denied($$insert into ladder_steps(user_id,title) values (auth.uid(),'x')$$), 'member cannot edit or add ladder steps');
insert into chat_messages(body,space) values ('hello','tech');
insert into ideas(title,space) values ('An idea','tech');
select t.check((select by_name from chat_messages)='Mem One', 'name is stamped by the server');
select t.check(t.denied($$insert into chat_messages(body) values ('company')$$) and t.n($$select 1 from team_people('company')$$)=0, 'Tech Member cannot post or list people in the company room');
select t.check(t.n($$select 1 from team_people('tech') where name in ('Mem One','Mem Two')$$)=2, 'tagging list has the tech room');
select t.check(t.denied($$insert into chat_messages(body,by_name) values ('x','Viraj')$$) and t.denied($$update chat_messages set body='y'$$) and t.denied($$update ideas set title='y'$$), 'nobody can post as another person or edit posts');
update ideas set status='Building';
select t.check((select status from ideas)='New', 'member cannot set idea status');
insert into storage.objects(bucket_id,name) values ('client-files','_hub/' || :'F' || '/x/n.pdf');
insert into hub_items(title,path,space) values ('Note','_hub/' || :'F' || '/x/n.pdf','tech');
select t.logout();
select t.login(:'G');
select t.check(t.n($$select 1 from ladder_steps$$)=0 and t.n($$select 1 from storage.objects where name like '\_ladder/%'$$)=0, 'ladder is private to each person');
select t.check(t.denied($$select ladder_mark((select 1), 'done')$$), 'cannot mark another person''s step');
select t.check(t.n($$select 1 from chat_messages$$)=1 and t.n($$select 1 from ideas$$)=1 and t.n($$select 1 from storage.objects where name like '\_hub/%'$$)=1, 'team shares chat, ideas and hub files');
delete from chat_messages;
select t.check(t.n($$select 1 from chat_messages$$)=1, 'cannot delete another person''s message');
insert into idea_votes(idea_id) select id from ideas;
select t.check(t.denied($$insert into idea_votes(idea_id) select id from ideas$$), 'one vote per person');
select t.check(t.n($$select 1 from profiles$$)=1 and t.n($$select 1 from org_items$$)=0, 'Team Space opens nothing else');
select t.logout();
select t.login(:'C');
select t.check(t.n($$select 1 from chat_messages$$)=0 and t.n($$select 1 from ideas$$)=0 and t.n($$select 1 from hub_items$$)=0 and t.denied($$insert into chat_messages(body) values ('x')$$), 'a client sees nothing of Team Space');
select t.logout();
delete from storage.objects where name like '\_ladder/%' or name like '\_hub/%';
delete from chat_messages; delete from ideas; delete from hub_items;
delete from profiles where id in (:'F',:'G');
commit;

-- ---------- Tech Hub: Blocked and Project Lab ----------
begin;
insert into profiles(id,email,name,role,status) values (:'F','m1@t.in','Mem One','Tech Member','Active'),(:'G','m2@t.in','Mem Two','Tech Member','Active');
select t.login(:'D');
insert into tech_skills values (:'F','AWS'),(:'G','AI');
insert into chat_messages(body) values ('company only');
select t.logout();
select t.login(:'F');
select t.check(t.n($$select 1 from chat_messages$$)=0 and t.n($$select 1 from tech_skills$$)=0, 'member sees no company chat and no skills list');
select t.check(t.denied($$select lab_create(auth.uid(),'x','', '[{"title":"a"}]')$$) and t.denied($$select lab_roster()$$), 'members cannot call the splitter functions directly');
select t.logout();
select t.check(jsonb_array_length(lab_roster())=2, 'roster lists people with skills');
select t.check((lab_create(:'F','Bot','brief.pdf','[{"title":"Setup","who":"mem two","due":"2027-01-05","deps":[0,1]},{"title":"Ship","who":"Nobody","due":"soon","deps":[0],"pri":"High"}]')->'tasks'->0->>'who')='Mem Two', 'split assigns by name');
select t.check((select count(*) from org_items where kind='ttask' and data->>'project'='Bot')=2, 'two tasks created');
select t.check((select data->>'who'='' and data->>'due'='' and jsonb_array_length(data->'deps')=1 from org_items where kind='ttask' and data->>'title'='Ship'), 'unknown owner and bad date left blank, dependency kept');
select t.check((select jsonb_array_length(data->'deps')=0 from org_items where kind='ttask' and data->>'title'='Setup'), 'a task cannot depend on itself or a later one');
select t.login(:'G');
select t.check(t.denied($$select tech_set_status((select 'x'),'blocked','why')$$), 'cannot block a task that is not mine');
select t.check(t.denied($$select tech_set_status(tech_home()->'tasks'->0->>'id','blocked','  ')$$), 'blocked needs a reason');
select tech_set_status(tech_home()->'tasks'->0->>'id','blocked','waiting for keys');
select t.check(tech_home()->'tasks'->0->>'reason'='waiting for keys', 'reason is kept');
select t.check(t.denied($$select lab_undo(1)$$) , 'members cannot undo a split');
select tech_set_status(tech_home()->'tasks'->0->>'id','progress');
select t.check(tech_home()->'tasks'->0->>'reason' is null, 'unblocking clears the reason');
select t.logout();
select t.login(:'D');
select t.check(lab_undo((select id from tech_lab))=1, 'undo removes only tasks not started');
select t.check(t.n($$select 1 from org_items where kind='ttask' and data->>'project'='Bot'$$)=1 and t.n($$select 1 from tech_lab$$)=1, 'started work and its project stay');
select t.logout();
delete from org_items where kind in ('ttask','tproject'); delete from tech_lab; delete from tech_time; delete from tech_activity; delete from chat_messages;
delete from profiles where id in (:'F',:'G');
commit;

-- ---------- calendar tags ----------
begin;
insert into profiles(id,email,name,role,status) values (:'F','m1@t.in','Mem One','Tech Member','Active');
select t.login(:'D');
insert into calendar_bookings(title,date,space) values ('Client day','2027-01-04','company'),('Demo day','2027-01-05','tech');
select t.logout();
select t.login(:'F');
select t.check(t.n($$select 1 from calendar_bookings$$)=1 and t.n($$select 1 from calendar_bookings where title='Demo day'$$)=1, 'Tech Member sees only Tech events');
select t.check(t.denied($$insert into calendar_bookings(title,date,space) values ('x','2027-01-06','company')$$), 'Tech Member cannot book a Consulting event');
select t.check(t.denied($$insert into calendar_bookings(title,date,space,by_name) values ('x','2027-01-06','tech','Someone')$$), 'cannot fake who booked');
insert into calendar_bookings(title,date,time,space) values ('Sprint review','2027-01-07','15:30','tech');
select t.check((select by_name from calendar_bookings where title='Sprint review')='Mem One', 'booking is stamped with the person');
delete from calendar_bookings;
select t.check(t.n($$select 1 from calendar_bookings$$)=1, 'can remove own booking, not someone else''s');
select t.check(tech_my_hours()=0, 'own hours');
insert into calendar_bookings(title,date,space,with_founder) values ('1:1','2027-01-08','tech',true);
select t.check((select status from calendar_bookings where title='1:1')='requested', 'meeting with the founder starts as a request');
update calendar_bookings set status='accepted' where title='1:1';
select t.check((select status from calendar_bookings where title='1:1')='requested', 'cannot accept own request');
select t.logout();
insert into profiles(id,email,name,role,status) values (:'G','m2@t.in','Mem Two','Tech Member','Active');
select t.login(:'G');
select t.check(t.n($$select 1 from calendar_bookings where title='1:1'$$)=0, 'another member cannot see the request');
select t.logout();
select t.login(:'D');
update calendar_bookings set status='accepted' where title='1:1';
select t.check((select status from calendar_bookings where title='1:1')='accepted', 'founder accepts');
select t.logout();
delete from profiles where id=:'G';
delete from calendar_bookings; delete from profiles where id=:'F';
commit;

-- ---------- tech documents for review and view-only tech leads ----------
begin;
insert into profiles(id,email,name,role,status) values (:'F','m1@t.in','Mem One','Tech Member','Active'), (:'G','m2@t.in','Mem Two','Tech Member','Active');
insert into org_items(kind,key,data) values ('lead','LT1','{"company":"Robo Works","biz":"GoXL Tech","stage":"New lead"}'), ('lead','LC1','{"company":"Consult Co"}');
select t.login(:'D');
insert into tech_docs(path,name) values ('_tech/review/all.pdf','All.pdf');
insert into tech_docs(path,name,to_user) values ('_tech/review/one.pdf','One.pdf',:'F');
select id as one from tech_docs where name='One.pdf' \gset
select t.logout();
select t.login(:'G');
select t.check(t.n($$select 1 from tech_docs$$)=1, 'member sees only team documents and their own');
select t.check(t.denied($$insert into tech_docs(path,name) values ('_tech/review/x.pdf','x')$$), 'member cannot send a document for review');
select t.check(t.denied(format('select public.tech_doc_reply(%s, true)', :one)), 'cannot answer a document sent to someone else');
select t.check(tech_leads() is null, 'no leads without a grant');
select t.check(t.denied(format('insert into public.tech_doc_comments(doc_id,body) values (%s,''x'')', :one)), 'cannot comment on a document you cannot see');
select t.check(t.n($$select 1 from org_items$$)=0, 'member still cannot read company records');
select t.logout();
select t.login(:'F');
select tech_doc_reply(id, false, 'fix page 2') from tech_docs where name='One.pdf';
select tech_doc_reply(id, true) from tech_docs where name='One.pdf';
select t.check((select ok from tech_doc_replies) and t.n($$select 1 from tech_doc_replies$$)=1, 'recipient answers, and can change the answer');
insert into tech_doc_comments(doc_id,body) select id, 'Try a shorter intro' from tech_docs where name='All.pdf';
select t.logout();
select t.login(:'G');
select t.check((select by_name from tech_doc_comments)='Mem One', 'team sees a suggestion on a team document, with the name');
delete from tech_doc_comments;
select t.check(t.n($$select 1 from tech_doc_comments$$)=1, 'cannot delete someone else''s suggestion');
select t.logout();
insert into tech_grants(user_id,type,label) values (:'F','leads','GoXL Tech leads');
select t.login(:'F');
select t.check(jsonb_array_length(tech_leads())=1 and tech_leads()->0->>'company'='Robo Works', 'granted member views only Tech leads');
select t.logout();
delete from tech_docs; delete from org_items where key in ('LT1','LC1'); delete from profiles where id in (:'F',:'G');
-- Vision Board: each login reads and writes only its own board
insert into auth.users(id,email) values ('00000000-0000-0000-0000-0000000000b1','vb1@t.in'),('00000000-0000-0000-0000-0000000000b2','vb2@t.in');
insert into profiles(id,email,name,role,status) values ('00000000-0000-0000-0000-0000000000b1','vb1@t.in','VB One','Team Member','Active'),('00000000-0000-0000-0000-0000000000b2','vb2@t.in','VB Two','Tech Member','Active')
  on conflict (id) do update set role=excluded.role, status='Active';
select t.login('00000000-0000-0000-0000-0000000000b1');
insert into vision_boards(user_id,data) values ('00000000-0000-0000-0000-0000000000b1','{"goals":[]}');
select t.check(t.n($$select 1 from vision_boards$$)=1, 'owner saves and reads their vision board');
select t.logout();
select t.login('00000000-0000-0000-0000-0000000000b2');
select t.check(t.n($$select 1 from vision_boards$$)=0, 'another login cannot read the board');
select t.check(t.denied($$update vision_boards set data='{}'$$), 'another login cannot change the board');
select t.check(t.denied($$delete from vision_boards$$), 'another login cannot delete the board');
select t.check(t.denied($$insert into vision_boards(user_id,data) values ('00000000-0000-0000-0000-0000000000b1','{}') on conflict (user_id) do update set data='{}'$$), 'cannot write a board under another name');
select t.logout();
update profiles set status='Disabled' where id='00000000-0000-0000-0000-0000000000b1';
select t.login('00000000-0000-0000-0000-0000000000b1');
select t.check(t.n($$select 1 from vision_boards$$)=0, 'a disabled login cannot read its board');
select t.logout();
update profiles set status='Active' where id='00000000-0000-0000-0000-0000000000b1';
select t.login('00000000-0000-0000-0000-0000000000b1');
select t.check(t.n($$select 1 from announcements$$)=1, 'an active login reads announcements');
select t.check(t.denied($$insert into announcements(title) values ('x')$$), 'a non admin cannot announce');
select t.check(t.denied($$delete from announcements$$), 'a non admin cannot remove an announcement');
select t.check(t.denied($$update announcements set stopped=true$$), 'a non admin cannot stop an announcement');
select t.check(t.denied($$update announcements set title='x'$$), 'announcement wording cannot be edited');
select t.logout();
update profiles set status='Disabled' where id='00000000-0000-0000-0000-0000000000b1';
select t.login('00000000-0000-0000-0000-0000000000b1');
select t.check(t.n($$select 1 from announcements$$)=0, 'a disabled login sees no announcements');
select t.logout();
select t.login('00000000-0000-0000-0000-00000000000a');
insert into announcements(title,link) values ('Hello','vision/');
select t.check(t.n($$select 1 from announcements$$)=2, 'super admin can announce');
select t.check(t.denied($$insert into announcements(title,link) values ('x','https://example.com')$$), 'no outside links in announcements');
select t.check(t.denied($$delete from announcements where title='Hello'$$), 'announcement history is never deleted');
select t.check(t.denied($$update announcements set emailed_at=now()$$), 'the app cannot fake an email record');
select t.check(t.denied($$insert into announcements(title,starts_on,ends_on) values ('x','2027-02-02','2027-02-01')$$), 'end date cannot be before start');
insert into announcements(title,starts_on) values ('Later', current_date + 30);
select t.check(not t.denied($$update announcements set stopped=true where title='Hello'$$), 'super admin can stop an announcement');
select t.logout();
update profiles set status='Active' where id='00000000-0000-0000-0000-0000000000b1';
select t.login('00000000-0000-0000-0000-0000000000b1');
select t.check(t.n($$select 1 from announcements where title in ('Hello','Later')$$)=0, 'stopped and upcoming announcements are hidden from others');
select t.logout();
delete from profiles where id in ('00000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-0000000000b2');
commit;

select ok, name from t.results where not ok;
select format('%s checks, %s failed', count(*), count(*) filter (where not ok)) as summary from t.results;
