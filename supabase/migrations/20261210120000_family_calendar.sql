begin;
create table public.calendar_subscriptions (
 family uuid not null,
 person uuid not null default auth.uid(),
 token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
 primary key (family, person),
 foreign key (family, person) references public.memberships(family, person) on delete cascade
);
alter table public.calendar_subscriptions enable row level security;
revoke all on public.calendar_subscriptions from public, anon, authenticated;
grant select, delete, insert(family, token_hash), update(token_hash)
 on public.calendar_subscriptions to authenticated;
create policy manage_own_calendar on public.calendar_subscriptions to authenticated
 using (person=(select auth.uid()) and pf_internal.member(family))
 with check (person=(select auth.uid()) and pf_internal.member(family));

create function public.calendar_events(link_hash text) returns jsonb
language sql stable security definer set search_path = '' as $$
 select coalesce((
   select jsonb_agg(jsonb_build_object(
     'id', e.id, 'title', left(e.data->>'title', 180), 'due', e.data->>'due',
     'planned', e.data->>'planned', 'reminder', e.data->>'reminder',
     'updated', e.changed_at, 'version', e.version
   ) order by e.id)
   from public.entries e
   where e.family=s.family and (e.owner=s.person or e.shared)
     and e.kind='task' and e.data->>'deleted' is distinct from 'true'
     and coalesce(e.data->>'status','Neu') not in ('Erledigt','Archiviert')
     and coalesce(nullif(e.data->>'due',''),nullif(e.data->>'planned',''),nullif(e.data->>'reminder','')) is not null
 ),'[]'::jsonb)
 from public.calendar_subscriptions s where s.token_hash=link_hash;
$$;
revoke all on function public.calendar_events(text) from public, anon, authenticated;
grant execute on function public.calendar_events(text) to service_role;
commit;
