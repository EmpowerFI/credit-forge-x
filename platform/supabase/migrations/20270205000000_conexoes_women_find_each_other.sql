-- Conexões: women find each other's businesses (PLAN_DIARY_NEXT.md, feature 1).
--
-- She picks, from one list, what her business offers and what it is looking
-- for. The diary shows the businesses whose offer meets her search, and the
-- other way round: mutual first, then the same city, the same state, the rest
-- of Brazil. Each card shows the business's name, city and what fits, never
-- her full name or address. A WhatsApp button appears only on a business
-- whose owner allowed it.
--
-- Founder's decisions, 15/12/2026:
--   * D8: the first list, 31 options, general and by sector, as seeded here.
--   * D9: only a business that joined Conexões sees the others.
--   * Contact: a wa.me link to her own WhatsApp, built here and only for a
--     business whose owner allowed it, so a number never travels otherwise.
--     (The EmpowerFI WhatsApp channel is discontinued; this is only a link.)
--   * At most 5 contacts revealed per woman per day: a directory of women's
--     phone numbers is a target.
--
-- A profile belongs to a business, so a woman with two trades joins with
-- each apart. Everything hangs off public.diary_businesses ON DELETE
-- CASCADE, so deleting her account deletes her Conexões too.
--
-- Hide and report are on every card. A woman she hid, or who hid her, never
-- comes back, either way. Reports go to the console (empowerfi-dashboard):
-- keeping one removes the business from Conexões, reversibly; a marketplace
-- ban (public.users.status = 'banned') hides her too.
--
-- Every table is reached only through the functions below (RLS on, no grant).

-- ---------------------------------------------------------------------------
-- The list
-- ---------------------------------------------------------------------------

create table public.match_options (
  slug          text primary key check (slug ~ '^[a-z][a-z0-9_]{1,40}$'),
  label_pt      text not null check (char_length(label_pt) between 2 and 60),
  label_en      text not null check (char_length(label_en) between 2 and 60),
  -- The app's category slugs (public.categories) the option belongs to; empty is general.
  sectors       text[] not null default '{}',
  display_order smallint not null default 100,
  active        boolean not null default true
);
alter table public.match_options enable row level security;
revoke all on table public.match_options from anon, authenticated;
grant all on table public.match_options to service_role;

insert into public.match_options (slug, label_pt, label_en, sectors, display_order) values
  -- General
  ('materia_prima',      'Matéria-prima e insumos',                 'Raw materials and supplies',        '{}', 10),
  ('embalagens',         'Embalagens',                              'Packaging',                         '{}', 11),
  ('revenda',            'Revenda e consignação',                   'Resale and consignment',            '{}', 12),
  ('divulgacao',         'Parceria de divulgação',                  'Promotion partnership',             '{}', 13),
  ('entrega',            'Entrega e motoboy',                       'Delivery',                          '{}', 14),
  ('foto_video',         'Foto e vídeo de produto',                 'Product photos and video',          '{}', 15),
  ('redes_sociais',      'Redes sociais e marketing',               'Social media and marketing',        '{}', 16),
  ('contabilidade',      'Contabilidade e MEI',                     'Accounting and MEI',                '{}', 17),
  ('espaco',             'Espaço ou ponto de venda compartilhado',  'Shared space or point of sale',     '{}', 18),
  ('feiras',             'Feiras e eventos',                        'Fairs and events',                  '{}', 19),
  ('compra_coletiva',    'Compra coletiva',                         'Group buying',                      '{}', 20),
  ('identidade_visual',  'Logo e identidade visual',                'Logo and visual identity',          '{}', 21),
  ('socia',              'Sócia para o negócio',                    'A business partner',                '{}', 22),
  ('mentoria',           'Mentoria',                                'Mentoring',                         '{}', 23),
  ('equipamento',        'Aluguel ou empréstimo de equipamento',    'Equipment to rent or borrow',       '{}', 24),
  -- Food
  ('encomendas_festas',  'Encomendas para festas e eventos',        'Orders for parties and events',     '{confeitaria,marmita}', 30),
  ('doces_revenda',      'Doces e salgados para revenda',           'Sweets and savouries for resale',   '{confeitaria,marmita}', 31),
  ('cozinha',            'Cozinha compartilhada',                   'Shared kitchen',                    '{confeitaria,marmita}', 32),
  ('topo_bolo',          'Topo de bolo e decoração',                'Cake toppers and decoration',       '{confeitaria,artesanato}', 33),
  -- Beauty and health
  ('domicilio',          'Atendimento a domicílio',                 'Home visits',                       '{beleza,saude}', 40),
  ('beleza_revenda',     'Produtos de beleza para revenda',         'Beauty products for resale',        '{beleza,saude}', 41),
  ('sala_cadeira',       'Sala ou cadeira para alugar',             'A room or chair to rent',           '{beleza,saude}', 42),
  ('terapias',           'Terapias e bem-estar',                    'Therapies and wellbeing',           '{beleza,saude}', 43),
  -- Sewing, jewellery and crafts
  ('costura_encomenda',  'Costura sob encomenda',                   'Made-to-order sewing',              '{costura,joias,artesanato}', 50),
  ('ajustes',            'Ajustes e consertos',                     'Alterations and repairs',           '{costura,joias,artesanato}', 51),
  ('tecidos',            'Tecidos e aviamentos',                    'Fabrics and trimmings',             '{costura,joias,artesanato}', 52),
  ('artesanato_revenda', 'Peças artesanais para revenda',           'Handmade pieces for resale',        '{costura,joias,artesanato}', 53),
  ('brindes',            'Brindes personalizados',                  'Custom gifts',                      '{costura,joias,artesanato}', 54),
  -- Education, technology, consulting and services
  ('aulas',              'Aulas e cursos',                          'Classes and courses',               '{educacao,tecnologia,consultoria,servicos}', 60),
  ('site_loja',          'Site e loja virtual',                     'Website and online shop',           '{educacao,tecnologia,consultoria,servicos}', 61),
  ('limpeza',            'Limpeza e organização',                   'Cleaning and organising',           '{educacao,tecnologia,consultoria,servicos}', 62);

-- ---------------------------------------------------------------------------
-- What each business offers and looks for, and whether it may be contacted
-- ---------------------------------------------------------------------------

create table public.match_profiles (
  business_id   uuid primary key references public.diary_businesses(id) on delete cascade,
  offers        text[] not null default '{}' check (cardinality(offers) <= 10),
  wants         text[] not null default '{}' check (cardinality(wants) <= 10),
  visible       boolean not null default true,
  whatsapp_ok   boolean not null default false,
  whatsapp_e164 text check (whatsapp_e164 is null or whatsapp_e164 ~ '^\+55[0-9]{10,11}$'),
  -- Set by the console when a report is kept: she is out of Conexões until restored.
  removed_at    timestamptz,
  removed_by    uuid,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  -- Turning WhatsApp off removes the number at once.
  check (whatsapp_ok = (whatsapp_e164 is not null))
);
alter table public.match_profiles enable row level security;
revoke all on table public.match_profiles from anon, authenticated;
grant all on table public.match_profiles to service_role;

create table public.match_hidden (
  business_id        uuid not null references public.diary_businesses(id) on delete cascade,
  hidden_business_id uuid not null references public.diary_businesses(id) on delete cascade,
  created_at         timestamptz not null default now(),
  primary key (business_id, hidden_business_id)
);
create index match_hidden_by_hidden on public.match_hidden (hidden_business_id);
alter table public.match_hidden enable row level security;
revoke all on table public.match_hidden from anon, authenticated;
grant all on table public.match_hidden to service_role;

create table public.match_reports (
  id                   uuid primary key default gen_random_uuid(),
  reporter_business_id uuid not null references public.diary_businesses(id) on delete cascade,
  reported_business_id uuid not null references public.diary_businesses(id) on delete cascade,
  reason               text not null check (reason in ('spam', 'fake', 'abuse', 'other')),
  details              text check (details is null or char_length(details) <= 500),
  status               text not null default 'open' check (status in ('open', 'reviewed_kept', 'reviewed_dismissed')),
  created_at           timestamptz not null default now(),
  resolved_at          timestamptz,
  resolved_by          uuid
);
create unique index match_reports_one_open on public.match_reports (reporter_business_id, reported_business_id) where status = 'open';
create index match_reports_against on public.match_reports (reported_business_id);
alter table public.match_reports enable row level security;
revoke all on table public.match_reports from anon, authenticated;
grant all on table public.match_reports to service_role;

-- Each contact she revealed, by São Paulo day: the daily limit counts these.
create table public.match_contacts (
  entrepreneur_id       uuid not null references public.entrepreneurs(id) on delete cascade,
  business_id           uuid not null references public.diary_businesses(id) on delete cascade,
  contacted_business_id uuid not null references public.diary_businesses(id) on delete cascade,
  revealed_on           date not null,
  created_at            timestamptz not null default now(),
  primary key (entrepreneur_id, contacted_business_id, revealed_on)
);
alter table public.match_contacts enable row level security;
revoke all on table public.match_contacts from anon, authenticated;
grant all on table public.match_contacts to service_role;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- The app's category slug for a business's sector, which is stored as its label.
create function private.match_sector_slug(p_sector text)
returns text
language plpgsql stable security definer set search_path = ''
as $$
declare
  v text;
begin
  if to_regclass('public.categories') is null or nullif(btrim(p_sector), '') is null then
    return null;
  end if;
  execute 'select c.slug from public.categories c where lower(c.label_pt) = lower(btrim($1)) limit 1'
    into v using p_sector;
  return v;
end $$;

-- Whether the marketplace banned her. That table belongs to the app's
-- repository; it is looked up by name so this applies without it.
create function private.match_banned(p_entrepreneur_id uuid)
returns boolean
language plpgsql stable security definer set search_path = ''
as $$
declare
  v boolean;
begin
  if to_regclass('public.users') is null then
    return false;
  end if;
  execute 'select exists (select 1 from public.users u join public.entrepreneurs e on e.profile_id = u.id
                           where e.id = $1 and u.status = ''banned'')'
    into v using p_entrepreneur_id;
  return coalesce(v, false);
end $$;

-- A Brazilian mobile or landline as +55 and the digits, or null when it is not one.
create function private.match_phone(p_text text)
returns text
language sql immutable set search_path = ''
as $$
  select case
           when d ~ '^[0-9]{10,11}$' then '+55' || d
           when d ~ '^55[0-9]{10,11}$' then '+' || d
         end
    from (select regexp_replace(coalesce(p_text, ''), '[^0-9]', '', 'g') as d) x
$$;

-- Whether a business is in Conexões and can see the others (D9): visible,
-- not removed, with something offered or looked for.
create function private.match_joined(p_business_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.match_profiles p
     where p.business_id = p_business_id and p.visible and p.removed_at is null
       and (cardinality(p.offers) > 0 or cardinality(p.wants) > 0))
$$;

-- The businesses that fit hers, best first, at most 20. Never a number.
create function private.match_candidates(p_business_id uuid)
returns table (
  business_id uuid, name text, sector text, city text, state text,
  they_offer text[], they_want text[], mutual boolean, can_contact boolean)
language sql stable security definer set search_path = ''
as $$
  with me as (
    select b.id, b.entrepreneur_id, lower(btrim(b.city)) as city, b.state, b.is_simulated, p.offers, p.wants
      from public.diary_businesses b join public.match_profiles p on p.business_id = b.id
     where b.id = p_business_id
  ), c as (
    select o.id, o.name, o.sector, o.city, o.state, p.whatsapp_ok,
           lower(btrim(o.city)) = me.city and o.state is not distinct from me.state as same_city,
           o.state = me.state as same_state,
           array(select x from unnest(p.offers) x where x = any (me.wants) order by x) as they_offer,
           array(select x from unnest(p.wants) x where x = any (me.offers) order by x) as they_want
      from me
      join public.match_profiles p on p.visible and p.removed_at is null
      join public.diary_businesses o on o.id = p.business_id
     where o.entrepreneur_id <> me.entrepreneur_id
       and o.archived_at is null
       and o.is_simulated = me.is_simulated
       and not exists (select 1 from public.match_hidden h
                        where (h.business_id = me.id and h.hidden_business_id = o.id)
                           or (h.business_id = o.id and h.hidden_business_id = me.id))
       and not private.match_banned(o.entrepreneur_id)
  )
  select c.id, c.name, c.sector, c.city, c.state, c.they_offer, c.they_want,
         cardinality(c.they_offer) > 0 and cardinality(c.they_want) > 0, c.whatsapp_ok
    from c
   where cardinality(c.they_offer) > 0 or cardinality(c.they_want) > 0
   order by cardinality(c.they_offer) > 0 and cardinality(c.they_want) > 0 desc,
            coalesce(c.same_city, false) desc, coalesce(c.same_state, false) desc,
            cardinality(c.they_offer) + cardinality(c.they_want) desc, c.id
   limit 20
$$;

-- A profile as the app shows it to its owner.
create function private.match_profile_json(p_business_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v public.match_profiles%rowtype;
  v_phone text;
begin
  select * into v from public.match_profiles where business_id = p_business_id;
  -- Her phone from the app, to pre-fill the WhatsApp number she confirms.
  if to_regclass('public.users') is not null then
    execute 'select phone from public.users where id = auth.uid()' into v_phone;
  end if;
  return jsonb_build_object(
    'joined', private.match_joined(p_business_id),
    'offers', to_jsonb(coalesce(v.offers, '{}')),
    'wants', to_jsonb(coalesce(v.wants, '{}')),
    'visible', coalesce(v.visible, true),
    'whatsapp_ok', coalesce(v.whatsapp_ok, false),
    'whatsapp', coalesce(v.whatsapp_e164, private.match_phone(v_phone)),
    'removed', v.removed_at is not null);
end $$;

-- ---------------------------------------------------------------------------
-- For her diary
-- ---------------------------------------------------------------------------

/** The list, her business's sector first, then the general options, then the rest. */
create function public.diary_match_options(p_business_id uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_slug text := private.match_sector_slug(
    (select sector from public.diary_businesses where id = private.diary_business(p_business_id)));
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object('slug', o.slug, 'label_pt', o.label_pt, 'label_en', o.label_en,
                                        'mine', v_slug = any (o.sectors), 'general', o.sectors = '{}')
                     order by v_slug = any (o.sectors) desc nulls last, o.sectors = '{}' desc, o.display_order)
      from public.match_options o where o.active), '[]'::jsonb);
end $$;

create function public.diary_match_profile(p_business_id uuid default null)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select private.match_profile_json(private.diary_business(p_business_id))
$$;

/**
 * What her business offers and looks for, whether it is seen, and whether it
 * may be contacted on WhatsApp. WhatsApp off removes the number at once.
 */
create function public.diary_match_profile_set(
  p_business_id uuid, p_offers text[], p_wants text[], p_visible boolean,
  p_whatsapp_ok boolean, p_whatsapp text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_b uuid := private.diary_business(p_business_id, true);
  v_offers text[] := array(select distinct x from unnest(coalesce(p_offers, '{}')) x order by x);
  v_wants text[] := array(select distinct x from unnest(coalesce(p_wants, '{}')) x order by x);
  v_phone text;
begin
  if exists (select 1 from public.match_profiles where business_id = v_b and removed_at is not null) then
    raise exception 'match_removed' using errcode = '42501';
  end if;
  if cardinality(v_offers) > 10 or cardinality(v_wants) > 10
     or exists (select 1 from unnest(v_offers || v_wants) x
                 where not exists (select 1 from public.match_options o where o.slug = x and o.active)) then
    raise exception 'match_options_invalid' using errcode = '22023';
  end if;
  if coalesce(p_whatsapp_ok, false) then
    v_phone := private.match_phone(p_whatsapp);
    if v_phone is null then
      raise exception 'match_phone_invalid' using errcode = '22023';
    end if;
  end if;
  insert into public.match_profiles as m (business_id, offers, wants, visible, whatsapp_ok, whatsapp_e164)
  values (v_b, v_offers, v_wants, coalesce(p_visible, true), v_phone is not null, v_phone)
  on conflict (business_id) do update
     set offers = excluded.offers, wants = excluded.wants, visible = excluded.visible,
         whatsapp_ok = excluded.whatsapp_ok, whatsapp_e164 = excluded.whatsapp_e164, updated_at = now();
  return private.match_profile_json(v_b);
end $$;

/** The businesses that fit hers. Empty, with joined false, until she joins (D9). */
create function public.diary_matches(p_business_id uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_b uuid := private.diary_business(p_business_id);
begin
  if not private.match_joined(v_b) then
    return jsonb_build_object('joined', false, 'matches', '[]'::jsonb);
  end if;
  return jsonb_build_object('joined', true, 'matches', coalesce((
    select jsonb_agg(jsonb_build_object(
             'business_id', m.business_id, 'name', m.name, 'sector', m.sector, 'city', m.city, 'state', m.state,
             'they_offer', to_jsonb(m.they_offer), 'they_want', to_jsonb(m.they_want),
             'mutual', m.mutual, 'can_contact', m.can_contact))
      from private.match_candidates(v_b) m), '[]'::jsonb));
end $$;

/**
 * The WhatsApp link to a business that fits hers and allowed it. At most 5
 * different businesses a day per woman; the same one again that day is free.
 */
create function public.diary_match_contact(p_business_id uuid, p_other_business_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_me uuid := private.diary_me();
  v_b uuid := private.diary_business(p_business_id, true);
  v_today date := private.sp_today();
  v_phone text;
begin
  if not private.match_joined(v_b) then
    raise exception 'match_not_joined' using errcode = '42501';
  end if;
  if not exists (select 1 from private.match_candidates(v_b) m
                  where m.business_id = p_other_business_id and m.can_contact) then
    raise exception 'match_no_contact' using errcode = 'P0002';
  end if;
  if not exists (select 1 from public.match_contacts
                  where entrepreneur_id = v_me and contacted_business_id = p_other_business_id
                    and revealed_on = v_today)
     and (select count(*) from public.match_contacts
           where entrepreneur_id = v_me and revealed_on = v_today) >= 5 then
    raise exception 'match_contact_limit' using errcode = 'P0001';
  end if;
  insert into public.match_contacts (entrepreneur_id, business_id, contacted_business_id, revealed_on)
  values (v_me, v_b, p_other_business_id, v_today)
  on conflict do nothing;
  select whatsapp_e164 into v_phone from public.match_profiles where business_id = p_other_business_id;
  return jsonb_build_object('url',
    'https://wa.me/' || substr(v_phone, 2)
    || '?text=Oi%21%20Vi%20seu%20neg%C3%B3cio%20no%20EmpowerFI%20Conex%C3%B5es%20e%20queria%20conversar.');
end $$;

/** She never sees that business again, and it never sees hers. */
create function public.diary_match_hide(p_business_id uuid, p_other_business_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_b uuid := private.diary_business(p_business_id);
begin
  if not exists (select 1 from public.diary_businesses where id = p_other_business_id) then
    raise exception 'no_such_business' using errcode = 'P0002';
  end if;
  insert into public.match_hidden (business_id, hidden_business_id)
  values (v_b, p_other_business_id) on conflict do nothing;
  return jsonb_build_object('status', 'hidden');
end $$;

/** A report goes to the console's queue, and the business is hidden from her at once. */
create function public.diary_match_report(
  p_business_id uuid, p_other_business_id uuid, p_reason text, p_details text default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_b uuid := private.diary_business(p_business_id);
begin
  if not exists (select 1 from public.match_profiles where business_id = p_other_business_id) then
    raise exception 'no_such_business' using errcode = 'P0002';
  end if;
  if p_reason is null or p_reason not in ('spam', 'fake', 'abuse', 'other') then
    raise exception 'match_report_invalid' using errcode = '22023';
  end if;
  insert into public.match_reports (reporter_business_id, reported_business_id, reason, details)
  values (v_b, p_other_business_id, p_reason, left(nullif(btrim(p_details), ''), 500))
  on conflict do nothing;
  insert into public.match_hidden (business_id, hidden_business_id)
  values (v_b, p_other_business_id) on conflict do nothing;
  return jsonb_build_object('status', 'reported');
end $$;

-- ---------------------------------------------------------------------------
-- For empowerfi-dashboard: the moderation queue
-- ---------------------------------------------------------------------------

-- The console's admins: any may read; owners and moderators may act.
create function private.require_match_moderator(p_write boolean)
returns void
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_role text;
begin
  if coalesce(auth.role(), '') = 'service_role' or private.is_admin() then
    return;
  end if;
  if to_regprocedure('public.admin_role()') is not null then
    execute 'select public.admin_role()' into v_role;
  end if;
  if v_role in ('owner', 'moderator') or (not p_write and v_role = 'viewer') then
    return;
  end if;
  raise exception 'forbidden' using errcode = '42501';
end $$;

/** Reports on Conexões businesses, newest first; p_status null for all. */
create function public.admin_match_reports(p_status text default 'open')
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.require_match_moderator(false);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', r.id,
             'reason', r.reason,
             'details', r.details,
             'status', r.status,
             'created_at', r.created_at,
             'resolved_at', r.resolved_at,
             'reported_business_id', r.reported_business_id,
             'reported_name', coalesce(d.name, d.sector),
             'reported_city', d.city,
             'reported_state', d.state,
             'reported_removed', p.removed_at is not null,
             'reports_against', (select count(*) from public.match_reports x
                                  where x.reported_business_id = r.reported_business_id),
             'reporter_name', coalesce(s.name, s.sector))
           order by r.created_at desc)
      from public.match_reports r
      join public.diary_businesses d on d.id = r.reported_business_id
      join public.diary_businesses s on s.id = r.reporter_business_id
      left join public.match_profiles p on p.business_id = r.reported_business_id
     where p_status is null or r.status = p_status
  ), '[]'::jsonb);
end $$;

/**
 * Keeping a report removes the business from Conexões (its WhatsApp number
 * goes too) and closes every open report on it; dismissing closes this one.
 */
create function public.admin_match_report_resolve(p_report_id uuid, p_outcome text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_reported uuid;
begin
  perform private.require_match_moderator(true);
  if p_outcome not in ('reviewed_kept', 'reviewed_dismissed') then
    raise exception 'match_outcome_invalid' using errcode = '22023';
  end if;
  select reported_business_id into v_reported from public.match_reports where id = p_report_id;
  if v_reported is null then
    raise exception 'no_such_report' using errcode = 'P0002';
  end if;
  if p_outcome = 'reviewed_kept' then
    update public.match_profiles
       set removed_at = coalesce(removed_at, now()), removed_by = auth.uid(),
           whatsapp_ok = false, whatsapp_e164 = null, updated_at = now()
     where business_id = v_reported;
    update public.match_reports
       set status = 'reviewed_kept', resolved_at = now(), resolved_by = auth.uid()
     where reported_business_id = v_reported and (status = 'open' or id = p_report_id);
  else
    update public.match_reports
       set status = 'reviewed_dismissed', resolved_at = now(), resolved_by = auth.uid()
     where id = p_report_id;
  end if;
  return jsonb_build_object('status', p_outcome);
end $$;

/** Brings a removed business back. Its WhatsApp stays off until she turns it on again. */
create function public.admin_match_restore(p_business_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.require_match_moderator(true);
  update public.match_profiles set removed_at = null, removed_by = null, updated_at = now()
   where business_id = p_business_id;
  if not found then
    raise exception 'no_such_business' using errcode = 'P0002';
  end if;
  return jsonb_build_object('status', 'restored');
end $$;

-- ---------------------------------------------------------------------------
-- Who may call what
-- ---------------------------------------------------------------------------

revoke execute on function
  private.match_sector_slug(text), private.match_banned(uuid), private.match_phone(text),
  private.match_joined(uuid), private.match_candidates(uuid), private.match_profile_json(uuid),
  private.require_match_moderator(boolean)
  from public, anon, authenticated;

revoke execute on function
  public.diary_match_options(uuid), public.diary_match_profile(uuid),
  public.diary_match_profile_set(uuid, text[], text[], boolean, boolean, text),
  public.diary_matches(uuid), public.diary_match_contact(uuid, uuid),
  public.diary_match_hide(uuid, uuid), public.diary_match_report(uuid, uuid, text, text),
  public.admin_match_reports(text), public.admin_match_report_resolve(uuid, text),
  public.admin_match_restore(uuid)
  from public, anon;

grant execute on function
  public.diary_match_options(uuid), public.diary_match_profile(uuid),
  public.diary_match_profile_set(uuid, text[], text[], boolean, boolean, text),
  public.diary_matches(uuid), public.diary_match_contact(uuid, uuid),
  public.diary_match_hide(uuid, uuid), public.diary_match_report(uuid, uuid, text, text),
  public.admin_match_reports(text), public.admin_match_report_resolve(uuid, text),
  public.admin_match_restore(uuid)
  to authenticated, service_role;
