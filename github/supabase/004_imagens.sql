-- =====================================================================
-- Migração 004: imagens na descrição do chamado (Supabase Storage)
-- Rode no Supabase: SQL Editor > New query > Run
-- Pode rodar mais de uma vez sem problema.
-- =====================================================================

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
