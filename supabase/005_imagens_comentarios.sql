-- =====================================================================
-- Migração 005: imagens nos comentários
-- Precisa da 004_imagens.sql. Pode rodar mais de uma vez sem problema.
-- =====================================================================

-- Caminhos das imagens do comentário no bucket "anexos" (<chamado>/c/<arquivo>)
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
