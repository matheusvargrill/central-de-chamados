-- =====================================================================
-- Central de Chamados de TI · Grupo Varanda
-- Execute este arquivo inteiro no Supabase: SQL Editor > New query > Run
-- =====================================================================

-- ---------- Domínio permitido ----------
-- Domínios liberados: para incluir outro, acrescente na lista e rode de novo
create or replace function public.allowed_domains()
returns text[] language sql immutable as $$
  select array['@varandagrill.com.br', '@intermezzogourmet.com.br']::text[]
$$;

create or replace function public.email_allowed(p_email text)
returns boolean language sql immutable as $$
  select coalesce(
    p_email is not null
    and lower(p_email) ~ '^[^@\s]+@[^@\s]+$'
    and ('@' || split_part(lower(p_email), '@', 2)) = any (public.allowed_domains()),
    false)
$$;

-- ---------- Departamentos ----------
create table if not exists public.departments (
  id          bigint generated always as identity primary key,
  name        text not null unique check (char_length(name) between 2 and 60),
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

insert into public.departments (name) values
  ('Administrativo'), ('Atendimento / salão'), ('Compras'), ('Comercial'),
  ('Cozinha / produção'), ('Diretoria'), ('Estoque / logística'),
  ('Financeiro'), ('Marketing'), ('RH'), ('TI')
on conflict (name) do nothing;

-- ---------- Perfis (1 por usuário do Microsoft 365) ----------
create table if not exists public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  email       text not null unique,
  full_name   text,
  department  text,
  role        text not null default 'user' check (role in ('user', 'gestor', 'admin')),
  manager_departments text[] not null default '{}',  -- gestor: departamentos acompanhados (vazio = todos)
  created_at  timestamptz not null default now()
);
-- bases criadas antes do papel "gestor"
alter table public.profiles add column if not exists manager_departments text[] not null default '{}';
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role in ('user', 'gestor', 'admin'));

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
$$;

-- Gestor: acompanha (somente leitura) os chamados dos seus departamentos
create or replace function public.is_manager_of(p_department text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'gestor'
      and (cardinality(manager_departments) = 0 or p_department = any (manager_departments))
  );
$$;

create or replace function public.is_company()
returns boolean language sql stable as $$
  select public.email_allowed(auth.jwt() ->> 'email');
$$;

-- Bloqueia o cadastro de qualquer email fora do domínio e cria o perfil
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not public.email_allowed(new.email) then
    raise exception 'Acesso permitido apenas para emails %', array_to_string(public.allowed_domains(), ', ');
  end if;
  insert into public.profiles (id, email, full_name)
  values (
    new.id,
    lower(new.email),
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', split_part(new.email, '@', 1))
  )
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Usuário comum não pode mudar o próprio papel nem email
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

drop trigger if exists protect_profile on public.profiles;
create trigger protect_profile
  before update on public.profiles
  for each row execute function public.protect_profile();

-- ---------- Chamados ----------
create table if not exists public.tickets (
  id           bigint generated always as identity primary key,
  code         text generated always as ('CH-' || lpad(id::text, 5, '0')) stored,
  requester_id uuid not null default auth.uid() references public.profiles (id),
  title        text not null check (char_length(title) between 3 and 150),
  description  text not null check (char_length(description) between 1 and 5000),
  department   text not null,
  category     text not null,
  priority     text not null default 'media' check (priority in ('baixa', 'media', 'alta', 'urgente')),
  location     text check (char_length(location) <= 100),
  status       text not null default 'aberto' check (status in ('aberto', 'andamento', 'aguardando', 'resolvido')),
  assignee_id  uuid references public.profiles (id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  resolved_at  timestamptz
);

create index if not exists tickets_requester_idx on public.tickets (requester_id);
create index if not exists tickets_status_idx    on public.tickets (status);
create index if not exists tickets_dept_idx      on public.tickets (department);

create table if not exists public.ticket_comments (
  id         bigint generated always as identity primary key,
  ticket_id  bigint not null references public.tickets (id) on delete cascade,
  author_id  uuid not null default auth.uid() references public.profiles (id),
  body       text not null check (char_length(body) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index if not exists ticket_comments_ticket_idx on public.ticket_comments (ticket_id);

create table if not exists public.ticket_events (
  id         bigint generated always as identity primary key,
  ticket_id  bigint not null references public.tickets (id) on delete cascade,
  actor_id   uuid references public.profiles (id),
  action     text not null,          -- created | status | assignee | priority
  old_value  text,
  new_value  text,
  created_at timestamptz not null default now()
);
create index if not exists ticket_events_ticket_idx on public.ticket_events (ticket_id);

-- Histórico automático
create or replace function public.ticket_after_insert()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.ticket_events (ticket_id, actor_id, action, new_value)
  values (new.id, new.requester_id, 'created', new.status);
  update public.profiles set department = new.department where id = new.requester_id;
  return new;
end $$;

drop trigger if exists ticket_after_insert on public.tickets;
create trigger ticket_after_insert
  after insert on public.tickets
  for each row execute function public.ticket_after_insert();

create or replace function public.ticket_before_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now();
  if new.status is distinct from old.status then
    insert into public.ticket_events (ticket_id, actor_id, action, old_value, new_value)
    values (new.id, auth.uid(), 'status', old.status, new.status);
    new.resolved_at := case when new.status = 'resolvido' then now() else null end;
  end if;
  if new.assignee_id is distinct from old.assignee_id then
    insert into public.ticket_events (ticket_id, actor_id, action, old_value, new_value)
    values (new.id, auth.uid(), 'assignee', old.assignee_id::text, new.assignee_id::text);
  end if;
  if new.priority is distinct from old.priority then
    insert into public.ticket_events (ticket_id, actor_id, action, old_value, new_value)
    values (new.id, auth.uid(), 'priority', old.priority, new.priority);
  end if;
  -- campos que nunca mudam
  new.requester_id := old.requester_id;
  new.created_at   := old.created_at;
  return new;
end $$;

drop trigger if exists ticket_before_update on public.tickets;
create trigger ticket_before_update
  before update on public.tickets
  for each row execute function public.ticket_before_update();

-- Comentário: atualiza o chamado; se o solicitante responde um chamado
-- "aguardando", ele volta para "em andamento"
create or replace function public.comment_after_insert()
returns trigger language plpgsql security definer set search_path = public as $$
declare t public.tickets;
begin
  select * into t from public.tickets where id = new.ticket_id;
  if t.requester_id = new.author_id and t.status = 'aguardando' then
    update public.tickets set status = 'andamento' where id = t.id;
  else
    update public.tickets set updated_at = now() where id = t.id;
  end if;
  return new;
end $$;

drop trigger if exists comment_after_insert on public.ticket_comments;
create trigger comment_after_insert
  after insert on public.ticket_comments
  for each row execute function public.comment_after_insert();

-- ---------- Segurança (RLS) ----------
alter table public.departments     enable row level security;
alter table public.profiles        enable row level security;
alter table public.tickets         enable row level security;
alter table public.ticket_comments enable row level security;
alter table public.ticket_events   enable row level security;

-- Departamentos: todos da empresa leem; só admin altera
drop policy if exists dep_select on public.departments;
create policy dep_select on public.departments for select to authenticated using (public.is_company());
drop policy if exists dep_admin on public.departments;
create policy dep_admin on public.departments for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- Perfis: nomes visíveis para colegas (exibir solicitante/técnico); cada um edita o seu; admin edita todos
drop policy if exists prof_select on public.profiles;
create policy prof_select on public.profiles for select to authenticated using (public.is_company());
drop policy if exists prof_update on public.profiles;
create policy prof_update on public.profiles for update to authenticated
  using (id = auth.uid() or public.is_admin()) with check (id = auth.uid() or public.is_admin());

-- Chamados: colaborador vê só os seus; gestor vê os dos seus departamentos; admin vê todos
drop policy if exists tk_select on public.tickets;
create policy tk_select on public.tickets for select to authenticated
  using (public.is_company() and (requester_id = auth.uid() or public.is_admin() or public.is_manager_of(department)));
drop policy if exists tk_insert on public.tickets;
create policy tk_insert on public.tickets for insert to authenticated
  with check (public.is_company() and requester_id = auth.uid() and status = 'aberto' and assignee_id is null);
drop policy if exists tk_update on public.tickets;
create policy tk_update on public.tickets for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists tk_delete on public.tickets;
create policy tk_delete on public.tickets for delete to authenticated using (public.is_admin());

-- Comentários e histórico: visíveis a quem vê o chamado; só solicitante e TI comentam
drop policy if exists cm_select on public.ticket_comments;
create policy cm_select on public.ticket_comments for select to authenticated
  using (exists (select 1 from public.tickets t where t.id = ticket_id));
drop policy if exists cm_insert on public.ticket_comments;
create policy cm_insert on public.ticket_comments for insert to authenticated
  with check (author_id = auth.uid() and exists (
    select 1 from public.tickets t where t.id = ticket_id and (t.requester_id = auth.uid() or public.is_admin())));

drop policy if exists ev_select on public.ticket_events;
create policy ev_select on public.ticket_events for select to authenticated
  using (exists (select 1 from public.tickets t where t.id = ticket_id));

-- ---------- Acesso da API (as regras de RLS acima continuam valendo) ----------
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant execute on all functions in schema public to authenticated;

-- ---------- Imagens dos chamados (Supabase Storage) ----------
-- Bucket privado: até 5 MB por imagem, só PNG, JPG, GIF e WEBP
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('anexos', 'anexos', false, 5242880, array['image/png', 'image/jpeg', 'image/gif', 'image/webp'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- As imagens ficam em anexos/<id do chamado>/<arquivo>.
-- Quem vê o chamado vê as imagens (solicitante, TI e gestor do departamento),
-- porque a consulta abaixo passa pelas mesmas regras (RLS) da tabela tickets.
drop policy if exists anexos_select on storage.objects;
create policy anexos_select on storage.objects for select to authenticated
  using (bucket_id = 'anexos' and exists (
    select 1 from public.tickets t where t.id::text = (storage.foldername(name))[1]));

-- Só o solicitante e a TI enviam imagens (gestor apenas vê)
drop policy if exists anexos_insert on storage.objects;
create policy anexos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'anexos' and exists (
    select 1 from public.tickets t where t.id::text = (storage.foldername(name))[1]
      and (t.requester_id = auth.uid() or public.is_admin())));

-- Só a TI apaga imagens
drop policy if exists anexos_delete on storage.objects;
create policy anexos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'anexos' and public.is_admin());

-- Imagens nos comentários: caminhos das imagens do comentário no bucket "anexos" (<chamado>/c/<arquivo>)
alter table public.ticket_comments add column if not exists images text[] not null default '{}';

-- Só aceita imagens da pasta do próprio chamado, no máximo 6 por comentário
create or replace function public.comment_images_ok(p_images text[], p_ticket bigint)
returns boolean language sql immutable as $$
  select cardinality(p_images) <= 6
     and coalesce(bool_and(p ~ ('^' || p_ticket::text || '/c/[A-Za-z0-9._-]+$')), true)
  from unnest(p_images) as p
$$;

alter table public.ticket_comments drop constraint if exists ticket_comments_images_check;
alter table public.ticket_comments add constraint ticket_comments_images_check
  check (public.comment_images_ok(images, ticket_id));

grant execute on function public.comment_images_ok(text[], bigint) to authenticated;

-- ---------- Tempo real ----------
do $$
begin
  begin alter publication supabase_realtime add table public.tickets;         exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.ticket_comments; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.ticket_events;   exception when duplicate_object then null; end;
end $$;

-- =====================================================================
-- PRIMEIRO ADMINISTRADOR: depois de entrar uma vez no sistema, rode
--   update public.profiles set role = 'admin' where email = 'seu.email@varandagrill.com.br';
-- Os próximos administradores podem ser promovidos pela tela "Equipe".
-- =====================================================================
