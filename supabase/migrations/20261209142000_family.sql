begin;
create schema pf_internal;
grant usage on schema pf_internal to authenticated;
create table public.families (
 id uuid primary key default gen_random_uuid(),
 name text not null check (length(btrim(name)) between 1 and 100),
 owner uuid not null references auth.users
);
create table public.memberships (
 family uuid references public.families on delete cascade,
 person uuid references auth.users on delete cascade,
 name text not null check (length(btrim(name)) between 1 and 100),
 color text not null default '#39725c' check (color ~ '^#[0-9a-fA-F]{6}$'),
 primary key (family,person)
);
create table public.invitations (
 token uuid primary key default gen_random_uuid(),
 family uuid not null references public.families on delete cascade,
 email text not null,
 expires timestamptz not null default now() + interval '7 days'
);
create table public.entries (
 id uuid primary key,
 family uuid not null references public.families on delete cascade,
 owner uuid not null references auth.users default auth.uid(),
 shared boolean not null,
 kind text not null check (kind in ('task','list','comparison','template','category')),
 data jsonb not null check (jsonb_typeof(data) = 'object'),
 version integer not null default 1,
 operation uuid not null,
 changed_by uuid not null references auth.users default auth.uid(),
 changed_at timestamptz not null default now()
);
create index on public.entries(family);
create table public.entry_history (
 entry uuid references public.entries on delete cascade,
 version integer not null,
 actor uuid not null references auth.users,
 at timestamptz not null,
 shared boolean not null,
 data jsonb not null,
 primary key(entry,version)
);
alter table public.families enable row level security;
alter table public.memberships enable row level security;
alter table public.invitations enable row level security;
alter table public.entries enable row level security;
alter table public.entry_history enable row level security;
revoke all on public.families,public.memberships,public.invitations,public.entries,public.entry_history from anon,authenticated;
grant select on public.families,public.memberships,public.entries,public.entry_history to authenticated;
grant update(name,color) on public.memberships to authenticated;
grant insert(id,family,shared,kind,data,operation), update(shared,data,operation) on public.entries to authenticated;
create function pf_internal.member(fid uuid) returns boolean language sql stable security definer set search_path = '' as $$
 select exists(select 1 from public.memberships where family=fid and person=(select auth.uid()));
$$;
create policy family_members on public.families for select to authenticated using (pf_internal.member(id));
create policy fellow_members on public.memberships for select to authenticated using (pf_internal.member(family));
create policy own_profile on public.memberships for update to authenticated using (person=(select auth.uid())) with check (person=(select auth.uid()));
create policy entry_read on public.entries for select to authenticated using (pf_internal.member(family) and (shared or owner=(select auth.uid())));
create policy entry_create on public.entries for insert to authenticated with check (pf_internal.member(family) and owner=(select auth.uid()));
create policy entry_edit on public.entries for update to authenticated
 using (pf_internal.member(family) and (shared or owner=(select auth.uid())))
 with check (pf_internal.member(family) and (shared or owner=(select auth.uid())));
create policy history_read on public.entry_history for select to authenticated using (
 exists(select 1 from public.entries e where e.id=entry and (entry_history.shared or e.owner=(select auth.uid())))
);
create function pf_internal.stamp() returns trigger language plpgsql set search_path = '' as $$
begin
 if tg_op='UPDATE' then
   if new.shared<>old.shared and old.owner<>auth.uid() then raise exception 'Nur der Eigentümer kann die Sichtbarkeit ändern'; end if;
   if new.operation=old.operation then raise exception 'Änderungskennung wurde bereits verwendet'; end if;
   new.version := old.version + 1;
 end if;
 new.changed_by := auth.uid();
 new.changed_at := now();
 return new;
end $$;
create trigger entry_stamp before insert or update on public.entries for each row execute function pf_internal.stamp();
create function pf_internal.audit() returns trigger language plpgsql security definer set search_path = '' as $$
begin
 if new.kind='task' then
   insert into public.entry_history values(new.id,new.version,new.changed_by,new.changed_at,new.shared,new.data);
 end if;
 return null;
end $$;
create trigger entry_audit after insert or update on public.entries for each row execute function pf_internal.audit();
create function pf_internal.create_family(label text, display_name text) returns uuid language plpgsql security definer set search_path = '' as $$
declare fid uuid;
begin
 if auth.uid() is null then raise exception 'Anmeldung erforderlich'; end if;
 insert into public.families(name,owner) values(btrim(label),auth.uid()) returning id into fid;
 insert into public.memberships(family,person,name) values(fid,auth.uid(),btrim(display_name));
 return fid;
end $$;
create function pf_internal.invite(fid uuid, address text) returns uuid language plpgsql security definer set search_path = '' as $$
declare code uuid;
begin
 if auth.uid() is null or not exists(select 1 from public.families where id=fid and owner=auth.uid()) then raise exception 'Nur die Familienleitung kann einladen'; end if;
 if btrim(address) !~ '^[^@ ]+@[^@ ]+\.[^@ ]+$' or length(address)>254 then raise exception 'Ungültige E-Mail'; end if;
 insert into public.invitations(family,email) values(fid,lower(btrim(address))) returning token into code;
 return code;
end $$;
create function pf_internal.join_family(code uuid, display_name text) returns uuid language plpgsql security definer set search_path = '' as $$
declare fid uuid;
begin
 if auth.uid() is null then raise exception 'Anmeldung erforderlich'; end if;
 delete from public.invitations i using auth.users u where i.token=code and i.expires>now() and u.id=auth.uid() and u.email_confirmed_at is not null and lower(u.email)=i.email returning i.family into fid;
 if fid is null then raise exception 'Einladung ungültig, abgelaufen oder für eine andere bestätigte E-Mail'; end if;
 insert into public.memberships(family,person,name) values(fid,auth.uid(),btrim(display_name)) on conflict do nothing;
 return fid;
end $$;
create function public.create_family(label text, display_name text) returns uuid language sql set search_path = '' as $$ select pf_internal.create_family(label,display_name); $$;
create function public.invite(fid uuid, address text) returns uuid language sql set search_path = '' as $$ select pf_internal.invite(fid,address); $$;
create function public.join_family(code uuid, display_name text) returns uuid language sql set search_path = '' as $$ select pf_internal.join_family(code,display_name); $$;
revoke execute on all functions in schema pf_internal from public,anon,authenticated;
revoke execute on function public.create_family(text,text),public.invite(uuid,text),public.join_family(uuid,text) from public,anon,authenticated;
grant execute on function pf_internal.member(uuid),pf_internal.create_family(text,text),pf_internal.invite(uuid,text),pf_internal.join_family(uuid,text),public.create_family(text,text),public.invite(uuid,text),public.join_family(uuid,text) to authenticated;
insert into storage.buckets(id,name,public,file_size_limit) values('family-files','family-files',false,10485760);
create policy pf_file_read on storage.objects for select to authenticated using (
 bucket_id='family-files' and exists(select 1 from public.entries e where e.id::text=(storage.foldername(name))[1] and e.kind='task')
);
create policy pf_file_add on storage.objects for insert to authenticated with check (
 bucket_id='family-files' and exists(select 1 from public.entries e where e.id::text=(storage.foldername(name))[1] and e.kind='task')
);
alter publication supabase_realtime add table public.entries, public.memberships;
commit;
