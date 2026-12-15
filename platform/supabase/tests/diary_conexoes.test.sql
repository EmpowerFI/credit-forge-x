-- Conexões (20270205): women find each other's businesses.
--   npx supabase test db --workdir platform
--
-- Ana bakes in São Paulo; Bia (São Paulo) and Dani (Rio) deliver and want
-- packaging, as Ana offers; Cris (Campinas) photographs products, as Ana
-- wants. Eva, Fia and Gio only fill the daily contact limit.
begin;
set local role postgres;
create extension if not exists pgtap with schema extensions;
select set_config(
  'search_path',
  'public, extensions, ' || (select extnamespace::regnamespace::text from pg_extension where extname = 'pgtap'),
  true
);

select plan(29);

-- The mobile app's tables, which production has and this stack does not.
create table if not exists public.categories (slug text primary key, label_pt text not null, active boolean not null default true);
insert into public.categories (slug, label_pt) values ('confeitaria', 'Confeitaria'), ('servicos', 'Serviços gerais'), ('outros', 'Outros')
  on conflict do nothing;
create table if not exists public.users (id uuid primary key, status text not null default 'active', phone text);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000c0a01', 'c-ana@test.dev'),
  ('00000000-0000-0000-0000-0000000c0a02', 'c-bia@test.dev'),
  ('00000000-0000-0000-0000-0000000c0a03', 'c-cris@test.dev'),
  ('00000000-0000-0000-0000-0000000c0a04', 'c-dani@test.dev'),
  ('00000000-0000-0000-0000-0000000c0a05', 'c-eva@test.dev');
insert into entrepreneurs (id, profile_id, display_name, business_name, business_sector, city, state) values
  ('00000000-0000-0000-0000-0000000c0e01', '00000000-0000-0000-0000-0000000c0a01', 'pgTAP Ana Souza', 'Doces da Ana', 'Confeitaria', 'São Paulo', 'SP'),
  ('00000000-0000-0000-0000-0000000c0e02', '00000000-0000-0000-0000-0000000c0a02', 'pgTAP Bia', 'Bia Entregas', 'Serviços gerais', 'sao paulo ', 'SP'),
  ('00000000-0000-0000-0000-0000000c0e03', '00000000-0000-0000-0000-0000000c0a03', 'pgTAP Cris', 'Cris Foto', 'Serviços gerais', 'Campinas', 'SP'),
  ('00000000-0000-0000-0000-0000000c0e04', '00000000-0000-0000-0000-0000000c0a04', 'pgTAP Dani', 'Dani Leva', 'Serviços gerais', 'Rio de Janeiro', 'RJ'),
  ('00000000-0000-0000-0000-0000000c0e05', '00000000-0000-0000-0000-0000000c0a05', 'pgTAP Eva', 'Eva', 'Outros', 'Recife', 'PE'),
  ('00000000-0000-0000-0000-0000000c0e06', null, 'pgTAP Fia', 'Fia', 'Outros', 'Recife', 'PE'),
  ('00000000-0000-0000-0000-0000000c0e07', null, 'pgTAP Gio', 'Gio', 'Outros', 'Recife', 'PE');

create function pg_temp.as_user(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;
create temp table b on commit drop as
  select e.display_name as who, d.id from diary_businesses d join entrepreneurs e on e.id = d.entrepreneur_id
   where e.display_name like 'pgTAP %' and d.is_first;
grant select on b to authenticated, service_role;
create function pg_temp.biz(p text) returns uuid language sql as $$ select id from b where who like 'pgTAP ' || p || '%' $$;
create function pg_temp.ids(p jsonb) returns uuid[] language sql as $$
  select coalesce(array_agg((x ->> 'business_id')::uuid order by n), '{}') from jsonb_array_elements(p -> 'matches') with ordinality as t(x, n)
$$;

select ok(not has_function_privilege('authenticated', 'private.match_candidates(uuid)', 'execute'),
          'nobody asks the matching helper from outside');

-- Before she joins (D9).
select pg_temp.as_user('00000000-0000-0000-0000-0000000c0a01');
set local role authenticated;
select is(public.diary_matches() -> 'joined', 'false'::jsonb, 'before she joins, she sees nobody');
select throws_ok($$ select * from public.match_profiles $$, '42501', null, 'the tables are not read directly');
select is((public.diary_match_options() -> 0 ->> 'mine')::boolean, true, 'her sector''s options come first');
select is(public.diary_match_options() -> 0 ->> 'slug', 'encomendas_festas', 'the bakery''s first option');
select throws_ok($$ select public.diary_match_profile_set(null, '{nao_existe}', '{}', true, false, null) $$,
                 '22023', null, 'an option not on the list is refused');
select is(public.diary_match_profile_set(null, '{embalagens}', '{entrega,foto_video}', true, false, null) -> 'joined',
          'true'::jsonb, 'Ana joins: packaging offered, delivery and photos wanted');

select pg_temp.as_user('00000000-0000-0000-0000-0000000c0a02');
select public.diary_match_profile_set(null, '{entrega}', '{embalagens}', true, true, '(11) 98765-4321');
select is(public.diary_match_profile() ->> 'whatsapp', '+5511987654321', 'Bia''s number, as +55');
set local role postgres;
insert into public.users (id, phone) values ('00000000-0000-0000-0000-0000000c0a03', '19 99999-0000') on conflict (id) do update set phone = excluded.phone;
set local role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000c0a03');
select is(public.diary_match_profile() ->> 'whatsapp', '+5519999990000', 'her phone from the app pre-fills the number');
select public.diary_match_profile_set(null, '{foto_video}', '{}', true, false, null);
select pg_temp.as_user('00000000-0000-0000-0000-0000000c0a04');
select public.diary_match_profile_set(null, '{entrega}', '{embalagens}', true, false, null);
select throws_ok($$ select public.diary_match_profile_set(null, '{entrega}', '{}', true, true, '123') $$,
                 '22023', null, 'WhatsApp on with no real number is refused');

-- What Ana sees.
select pg_temp.as_user('00000000-0000-0000-0000-0000000c0a01');
select is(pg_temp.ids(public.diary_matches()), array[pg_temp.biz('Bia'), pg_temp.biz('Dani'), pg_temp.biz('Cris')],
          'mutual in her city, then mutual elsewhere, then one-way');
select is(public.diary_matches() -> 'matches' -> 0 -> 'they_offer', '["entrega"]'::jsonb, 'what Bia offers that Ana wants');
select is(public.diary_matches() -> 'matches' -> 2 ->> 'mutual', 'false', 'Cris only offers what Ana wants');
select is(array(select (x ->> 'can_contact')::boolean from jsonb_array_elements(public.diary_matches() -> 'matches') x),
          array[true, false, false], 'only Bia allowed WhatsApp');
select ok(public.diary_matches()::text !~ '98765' and public.diary_matches()::text !~ 'Souza|pgTAP',
          'no number and no woman''s name travels with a match');
select throws_ok(format('select public.diary_match_contact(null, %L)', pg_temp.biz('Dani')),
                 'P0002', null, 'Dani did not allow WhatsApp: no link');
select alike(public.diary_match_contact(null, pg_temp.biz('Bia')) ->> 'url', 'https://wa.me/5511987654321?text=Oi%',
            'Bia''s link, with the greeting');

-- The daily limit: 5 different businesses; the same one again that day is free.
set local role postgres;
insert into match_contacts (entrepreneur_id, business_id, contacted_business_id, revealed_on)
select '00000000-0000-0000-0000-0000000c0e01', pg_temp.biz('Ana'), pg_temp.biz(x), private.sp_today()
  from unnest(array['Cris', 'Dani', 'Eva', 'Fia']) x;
set local role authenticated;
select lives_ok(format('select public.diary_match_contact(null, %L)', pg_temp.biz('Bia')),
                'Bia again the same day, with 5 already: free');
set local role postgres;
delete from match_contacts where contacted_business_id = pg_temp.biz('Bia');
insert into match_contacts (entrepreneur_id, business_id, contacted_business_id, revealed_on)
values ('00000000-0000-0000-0000-0000000c0e01', pg_temp.biz('Ana'), pg_temp.biz('Gio'), private.sp_today());
set local role authenticated;
select throws_ok(format('select public.diary_match_contact(null, %L)', pg_temp.biz('Bia')),
                 'P0001', 'match_contact_limit', 'a sixth business the same day is refused');

-- Hide, both ways.
select public.diary_match_hide(null, pg_temp.biz('Cris'));
select ok(not pg_temp.biz('Cris') = any (pg_temp.ids(public.diary_matches())), 'Cris, hidden, never returns');
select pg_temp.as_user('00000000-0000-0000-0000-0000000c0a03');
select ok(not pg_temp.biz('Ana') = any (pg_temp.ids(public.diary_matches())), 'and Cris no longer sees Ana');

-- WhatsApp off removes the number at once.
select pg_temp.as_user('00000000-0000-0000-0000-0000000c0a02');
select public.diary_match_profile_set(null, '{entrega}', '{embalagens}', true, false, null);
set local role postgres;
select is((select whatsapp_e164 from match_profiles where business_id = pg_temp.biz('Bia')), null,
          'Bia turned WhatsApp off: her number is gone');

-- Dani reports Ana; the console keeps the report.
select pg_temp.as_user('00000000-0000-0000-0000-0000000c0a04');
set local role authenticated;
select public.diary_match_report(null, pg_temp.biz('Ana'), 'spam', 'só propaganda');
select ok(not pg_temp.biz('Ana') = any (pg_temp.ids(public.diary_matches())), 'a woman she reported is hidden from her');
select throws_ok($$ select public.admin_match_reports() $$, '42501', null, 'a diary user cannot read the queue');

select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
set local role service_role;
select is(jsonb_array_length(public.admin_match_reports()), 1, 'the report is in the console''s queue');
select public.admin_match_report_resolve((public.admin_match_reports() -> 0 ->> 'id')::uuid, 'reviewed_kept');

select pg_temp.as_user('00000000-0000-0000-0000-0000000c0a02');
set local role authenticated;
select ok(not pg_temp.biz('Ana') = any (pg_temp.ids(public.diary_matches())), 'kept: Ana is out of Conexões');
select pg_temp.as_user('00000000-0000-0000-0000-0000000c0a01');
select throws_ok($$ select public.diary_match_profile_set(null, '{embalagens}', '{}', true, false, null) $$,
                 '42501', 'match_removed', 'and she cannot put herself back');

select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
set local role service_role;
select public.admin_match_restore(pg_temp.biz('Ana'));
select pg_temp.as_user('00000000-0000-0000-0000-0000000c0a02');
set local role authenticated;
select ok(pg_temp.biz('Ana') = any (pg_temp.ids(public.diary_matches())), 'restored, Bia sees her again');

-- A marketplace ban hides her too.
set local role postgres;
insert into public.users (id, status) values ('00000000-0000-0000-0000-0000000c0a01', 'banned');
set local role authenticated;
select ok(not pg_temp.biz('Ana') = any (pg_temp.ids(public.diary_matches())), 'banned in the app, Ana is out of Conexões');

select * from finish();
rollback;
