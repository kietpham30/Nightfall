alter table public.profiles
  drop constraint profiles_character_check;

alter table public.profiles
  add constraint profiles_character_check
  check (
    character in (
      'dwarf', 'knight', 'wanderer', 'elf', 'sentinel', 'maiden', 'elf_maiden'
    )
  );

create or replace function public.set_character(p_character text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  if p_character is null
     or p_character not in (
       'dwarf', 'knight', 'wanderer', 'elf', 'sentinel', 'maiden', 'elf_maiden'
     ) then
    raise exception 'invalid_character';
  end if;

  update public.profiles set character = p_character where id = auth.uid();
end;
$$;

revoke all on function public.set_character(text) from public, anon;
grant execute on function public.set_character(text) to authenticated;
