-- A day she worked for a client who had already paid.
--
-- A professional who sells packages of sessions is paid up front and then
-- delivers the sessions over the following weeks. On a delivery day no money
-- comes in, and until now the only honest answers were "opened, no sales" or
-- "did not open", which read as if she had not worked. 'prepaid' is a third
-- reason for a day without money: she worked, and the client had paid before.
--
-- Nothing else changes. The money of the package stays where it entered (the
-- sale on the day she was paid), so the month's cash result is untouched.
-- Only 'closed' takes a day out of the days her business opened, so a
-- 'prepaid' day counts as an open, recorded day, as 'no_sales' does.

alter table public.journal_days
  drop constraint journal_days_quiet_reason_check,
  add constraint journal_days_quiet_reason_check
    check (quiet_reason in ('closed', 'no_sales', 'prepaid'));
