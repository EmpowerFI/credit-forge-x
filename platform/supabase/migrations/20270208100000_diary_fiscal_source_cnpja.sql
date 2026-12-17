-- Meu MEI (20270208): the CNPJ lookup gains a third public source, CNPJá's
-- open API, for when BrasilAPI and Minha Receita refuse for a while (both
-- limit how often one phone may ask). What she saves may now come from it.
alter table public.diary_business_fiscal drop constraint diary_business_fiscal_source_check;
alter table public.diary_business_fiscal add constraint diary_business_fiscal_source_check
  check (source in ('typed', 'brasilapi', 'minhareceita', 'cnpja'));
