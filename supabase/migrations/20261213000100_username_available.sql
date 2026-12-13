-- Username availability check for the signup form (anon needs execute).
create or replace function public.is_username_available(candidate text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select candidate is not null
     and char_length(trim(candidate)) between 3 and 24
     and not exists (
       select 1 from public.profiles where lower(username) = lower(trim(candidate))
     );
$$;

revoke all on function public.is_username_available(text) from public;
grant execute on function public.is_username_available(text) to anon, authenticated;
