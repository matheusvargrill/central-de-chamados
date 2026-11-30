-- =====================================================================
-- Migração 002: libera o domínio @intermezzogourmet.com.br
-- Rode SOMENTE se você já executou o schema.sql antes desta alteração.
-- (Instalação nova: basta rodar o schema.sql atualizado.)
-- =====================================================================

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

drop function if exists public.allowed_domain();
