begin;

alter table public.camera_models add column image_path text unique;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'camera-model-images', 'camera-model-images', false, 3145728,
  array['image/jpeg', 'image/png', 'image/webp']
);

create policy camera_model_images_read on storage.objects
  for select to authenticated
  using (bucket_id = 'camera-model-images' and (select public.is_admin()));

create policy camera_model_images_upload on storage.objects
  for insert to authenticated
  with check (bucket_id = 'camera-model-images' and (select public.is_admin()));

create policy camera_model_images_cleanup on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'camera-model-images' and (select public.is_admin())
    and not exists (
      select 1 from public.camera_models where image_path = storage.objects.name
    )
  );

commit;
