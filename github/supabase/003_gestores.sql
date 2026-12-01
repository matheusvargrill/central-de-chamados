-- =====================================================================
-- Migração 003: papel "Gestor" (acompanha chamados, somente leitura)
-- Rode no Supabase: SQL Editor > New query > Run
-- Pode rodar mais de uma vez sem problema.
-- =====================================================================

-- Novo papel e departamentos acompanhados pelo gestor
-- (lista vazia = acompanha todos os departamentos)
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role in ('user', 'gestor', 'admin'));
alter table public.profiles add column if not exists manager_departments text[] not null default '{}';

create or replace function public.is_manager_of(p_department text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'gestor'
      and (cardinality(manager_departments) = 0 or p_department = any (manager_departments))
  );
$$;

-- Ninguém além do admin muda papel, email ou departamentos acompanhados
create or replace function public.protect_profile()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    new.role                := old.role;
    new.email               := old.email;
    new.manager_departments := old.manager_departments;
  end if;
  return new;
end $$;

-- Chamados: gestor também vê os dos seus departamentos
drop policy if exists tk_select on public.tickets;
create policy tk_select on public.tickets for select to authenticated
  using (public.is_company() and (requester_id = auth.uid() or public.is_admin() or public.is_manager_of(department)));

-- Comentários: só o solicitante e a TI escrevem (gestor apenas lê)
drop policy if exists cm_insert on public.ticket_comments;
create policy cm_insert on public.ticket_comments for insert to authenticated
  with check (author_id = auth.uid() and exists (
    select 1 from public.tickets t where t.id = ticket_id and (t.requester_id = auth.uid() or public.is_admin())));

-- Acesso da API às tabelas (as regras de RLS acima continuam valendo)
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant execute on all functions in schema public to authenticated;
