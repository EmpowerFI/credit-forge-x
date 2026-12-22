import { type FormEvent, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ArrowLeft, EyeOff, Flag, Loader2, MapPin, MessageCircle, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { tr } from "../i18n";
import { Card, CardTitle } from "./ui";
import { BusinessSwitcher } from "./business";
import { useBusiness } from "./businessState";
import {
  conexoesKey, diary, diaryErrorText, phoneText, type Match, type MatchOption, type MatchProfile, type MatchReportReason,
} from "./diary";

/**
 * Conexões (20270205): she picks what her business offers and looks for, and
 * sees the businesses that fit, mutual first and nearest first. A business
 * appears with its name, city and what fits; WhatsApp only where its owner
 * allowed it, and the number only reaches her when she taps.
 */
export default function Conexoes() {
  const { current } = useBusiness();
  const key = conexoesKey(current?.id);
  const options = useQuery({ queryKey: [...key, "options"], queryFn: diary.matchOptions, staleTime: 60 * 60_000 });
  const profile = useQuery({ queryKey: [...key, "profile"], queryFn: diary.matchProfile });
  const [editing, setEditing] = useState(false);

  const p = profile.data;
  const failed = options.error ?? profile.error;
  return (
    <div className="space-y-4">
      <Link to="/app/diario/perfil"
        className="inline-flex min-h-10 items-center gap-1.5 text-sm font-semibold text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <ArrowLeft size={16} aria-hidden="true" />
        {tr({ en: "Profile", pt: "Perfil" })}
      </Link>
      <h1 className="font-heading text-2xl font-semibold leading-tight">{tr({ en: "Connections", pt: "Conexões" })}</h1>
      <BusinessSwitcher />
      {failed ? (
        <p role="alert" className="text-sm text-destructive">{diaryErrorText(failed)}</p>
      ) : !p || !options.data ? (
        <Skeleton className="h-48 w-full rounded-xl" />
      ) : p.removed ? (
        <Card>
          <p className="text-sm">{tr({ en: "Your business was taken out of Conexões.", pt: "Seu negócio foi retirado de Conexões." })}</p>
        </Card>
      ) : editing || !p.joined ? (
        <Choices options={options.data} profile={p} onDone={() => setEditing(false)} canCancel={p.joined} />
      ) : (
        <>
          <Matches options={options.data} />
          <Button variant="outline" className="h-11 w-full" onClick={() => setEditing(true)}>
            <Pencil size={16} aria-hidden="true" /> {tr({ en: "Change my choices", pt: "Mudar minhas escolhas" })}
          </Button>
        </>
      )}
    </div>
  );
}

const labelOf = (o: MatchOption) => tr({ en: o.label_en, pt: o.label_pt });

/** A group of options as buttons she switches on and off. */
function Chips({ id, options, chosen, onChange }: {
  id: string; options: MatchOption[]; chosen: string[]; onChange: (next: string[]) => void;
}) {
  const groups: [string, MatchOption[]][] = [
    [tr({ en: "Your line of business", pt: "Do seu ramo" }), options.filter((o) => o.mine)],
    [tr({ en: "Every business", pt: "Para todos" }), options.filter((o) => !o.mine && o.general)],
    [tr({ en: "Other lines", pt: "Outros ramos" }), options.filter((o) => !o.mine && !o.general)],
  ];
  const toggle = (slug: string) =>
    onChange(chosen.includes(slug) ? chosen.filter((s) => s !== slug) : chosen.length >= 10 ? chosen : [...chosen, slug]);
  return (
    <div className="space-y-3">
      {groups.filter(([, list]) => list.length > 0).map(([title, list]) => (
        <div key={title} className="space-y-2" role="group" aria-label={title}>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</p>
          <div className="flex flex-wrap gap-2">
            {list.map((o) => {
              const on = chosen.includes(o.slug);
              return (
                <button key={o.slug} type="button" id={`${id}-${o.slug}`} aria-pressed={on} onClick={() => toggle(o.slug)}
                  className={`min-h-10 rounded-full border px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    on ? "border-accent bg-secondary font-semibold" : "border-border bg-background"}`}>
                  {labelOf(o)}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

/** What she offers and looks for, whether she is seen, and whether she takes WhatsApp. */
function Choices({ options, profile, onDone, canCancel }: {
  options: MatchOption[]; profile: MatchProfile; onDone: () => void; canCancel: boolean;
}) {
  const { current } = useBusiness();
  const queryClient = useQueryClient();
  const [offers, setOffers] = useState(profile.offers);
  const [wants, setWants] = useState(profile.wants);
  const [visible, setVisible] = useState(profile.visible);
  const [whatsappOk, setWhatsappOk] = useState(profile.whatsapp_ok);
  const [phone, setPhone] = useState(phoneText(profile.whatsapp));
  const save = useMutation({
    mutationFn: () => diary.matchProfileSet({ offers, wants, visible, whatsappOk, whatsapp: phone }),
    onSuccess: async (next) => {
      queryClient.setQueryData([...conexoesKey(current?.id), "profile"], next);
      await queryClient.invalidateQueries({ queryKey: [...conexoesKey(current?.id), "matches"] });
      onDone();
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };
  const empty = offers.length === 0 && wants.length === 0;
  return (
    <form onSubmit={submit} className="space-y-4">
      <Card labelledBy="cx-offers">
        <CardTitle id="cx-offers">{tr({ en: "What you offer", pt: "O que você oferece" })}</CardTitle>
        <Chips id="offer" options={options} chosen={offers} onChange={setOffers} />
      </Card>
      <Card labelledBy="cx-wants">
        <CardTitle id="cx-wants">{tr({ en: "What you look for", pt: "O que você procura" })}</CardTitle>
        <Chips id="want" options={options} chosen={wants} onChange={setWants} />
      </Card>
      <Card>
        <div className="flex items-center justify-between gap-4">
          <Label htmlFor="cx-visible" className="text-sm font-medium">{tr({ en: "Show my business", pt: "Mostrar meu negócio" })}</Label>
          <Switch id="cx-visible" checked={visible} onCheckedChange={setVisible} className="shrink-0" />
        </div>
        <div className="flex items-center justify-between gap-4">
          <Label htmlFor="cx-whatsapp" className="text-sm font-medium">{tr({ en: "Take contact on WhatsApp", pt: "Receber contato pelo WhatsApp" })}</Label>
          <Switch id="cx-whatsapp" checked={whatsappOk} onCheckedChange={setWhatsappOk} className="shrink-0" />
        </div>
        {whatsappOk && (
          <div className="space-y-2">
            <Label htmlFor="cx-phone">{tr({ en: "Your WhatsApp", pt: "Seu WhatsApp" })}</Label>
            <Input id="cx-phone" inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)}
              required placeholder="(11) 98765-4321" className="h-11 text-base" />
          </div>
        )}
      </Card>
      {save.error && <p role="alert" className="text-sm text-destructive">{diaryErrorText(save.error)}</p>}
      <div className="flex gap-3">
        {canCancel && (
          <Button type="button" variant="outline" className="h-11 flex-1" onClick={onDone}>{tr({ en: "Cancel", pt: "Cancelar" })}</Button>
        )}
        <Button type="submit" className="h-11 flex-1" disabled={empty || save.isPending}>
          {save.isPending && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
          {tr({ en: "Save", pt: "Salvar" })}
        </Button>
      </div>
    </form>
  );
}

/** The businesses that fit hers. */
export function Matches({ options }: { options: MatchOption[] }) {
  const { current } = useBusiness();
  const matches = useQuery({ queryKey: [...conexoesKey(current?.id), "matches"], queryFn: diary.matches });
  if (matches.error) return <p role="alert" className="text-sm text-destructive">{diaryErrorText(matches.error)}</p>;
  if (!matches.data) return <Skeleton className="h-32 w-full rounded-xl" />;
  if (matches.data.matches.length === 0) {
    return (
      <Card>
        <p className="text-sm">{tr({ en: "No business fits yours yet. Come back in a few days.", pt: "Ainda não há negócios que combinem com o seu. Volte em alguns dias." })}</p>
      </Card>
    );
  }
  const bySlug = new Map(options.map((o) => [o.slug, o]));
  const names = (slugs: string[]) => slugs.map((s) => (bySlug.get(s) ? labelOf(bySlug.get(s)!) : s)).join(", ");
  return (
    <ul className="space-y-3">
      {matches.data.matches.map((m) => <MatchCard key={m.business_id} match={m} names={names} />)}
    </ul>
  );
}

const REASONS: { id: MatchReportReason; label: () => string }[] = [
  { id: "spam", label: () => tr({ en: "Spam or advertising", pt: "Spam ou propaganda" }) },
  { id: "fake", label: () => tr({ en: "Fake business", pt: "Negócio falso" }) },
  { id: "abuse", label: () => tr({ en: "Abuse or harassment", pt: "Ofensa ou assédio" }) },
  { id: "other", label: () => tr({ en: "Something else", pt: "Outro motivo" }) },
];

function MatchCard({ match: m, names }: { match: Match; names: (slugs: string[]) => string }) {
  const { current } = useBusiness();
  const queryClient = useQueryClient();
  const [reporting, setReporting] = useState(false);
  const [reason, setReason] = useState<MatchReportReason | "">("");
  const [details, setDetails] = useState("");
  const gone = () => queryClient.invalidateQueries({ queryKey: [...conexoesKey(current?.id), "matches"] });
  const contact = useMutation({ mutationFn: () => diary.matchContact(m.business_id) });
  // The tab opens on the tap, before the link arrives: a browser blocks a window opened later.
  const chat = () => {
    const tab = window.open("about:blank", "_blank");
    if (tab) tab.opener = null;
    contact.mutate(undefined, {
      onSuccess: ({ url }) => {
        if (tab) tab.location.href = url;
        else window.location.href = url;
      },
      onError: () => tab?.close(),
    });
  };
  const hide = useMutation({ mutationFn: () => diary.matchHide(m.business_id), onSuccess: gone });
  const report = useMutation({
    mutationFn: () => diary.matchReport(m.business_id, reason as MatchReportReason, details.trim() || null),
    onSuccess: gone,
  });
  const name = m.name || m.sector || tr({ en: "Business", pt: "Negócio" });
  const place = [m.city, m.state].filter(Boolean).join(" · ");
  const error = contact.error ?? hide.error ?? report.error;
  return (
    <li className="space-y-3 rounded-xl border border-border bg-card p-4">
      <div className="space-y-1">
        <h2 className="font-heading text-lg font-semibold leading-snug">{name}</h2>
        {place && (
          <p className="flex items-center gap-1 text-sm text-muted-foreground"><MapPin size={14} aria-hidden="true" />{place}</p>
        )}
      </div>
      {m.mutual && (
        <p className="inline-block rounded-full bg-secondary px-2 py-0.5 text-xs font-semibold">
          {tr({ en: "Fits both ways", pt: "Combina nos dois sentidos" })}
        </p>
      )}
      <dl className="space-y-1 text-sm">
        {m.they_offer.length > 0 && (
          <div><dt className="inline font-semibold">{tr({ en: "Offers: ", pt: "Oferece: " })}</dt><dd className="inline">{names(m.they_offer)}</dd></div>
        )}
        {m.they_want.length > 0 && (
          <div><dt className="inline font-semibold">{tr({ en: "Looks for: ", pt: "Procura: " })}</dt><dd className="inline">{names(m.they_want)}</dd></div>
        )}
      </dl>
      {m.can_contact && (
        <Button className="h-11 w-full" disabled={contact.isPending} onClick={chat}>
          {contact.isPending ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <MessageCircle size={16} aria-hidden="true" />}
          {tr({ en: "Chat on WhatsApp", pt: "Conversar no WhatsApp" })}
        </Button>
      )}
      {reporting ? (
        <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); report.mutate(); }}>
          <Label htmlFor={`reason-${m.business_id}`}>{tr({ en: "Why are you reporting it?", pt: "Por que você está denunciando?" })}</Label>
          <select id={`reason-${m.business_id}`} required value={reason} onChange={(e) => setReason(e.target.value as MatchReportReason)}
            className="h-11 w-full rounded-md border border-input bg-background px-2 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <option value="">{tr({ en: "Choose", pt: "Escolha" })}</option>
            {REASONS.map((r) => <option key={r.id} value={r.id}>{r.label()}</option>)}
          </select>
          <Input aria-label={tr({ en: "Details (optional)", pt: "Detalhes (opcional)" })} value={details} maxLength={500}
            onChange={(e) => setDetails(e.target.value)} placeholder={tr({ en: "Details (optional)", pt: "Detalhes (opcional)" })} className="h-11 text-base" />
          <div className="flex gap-3">
            <Button type="button" variant="outline" className="h-11 flex-1" onClick={() => setReporting(false)}>{tr({ en: "Cancel", pt: "Cancelar" })}</Button>
            <Button type="submit" variant="destructive" className="h-11 flex-1" disabled={!reason || report.isPending}>{tr({ en: "Report", pt: "Denunciar" })}</Button>
          </div>
        </form>
      ) : (
        <div className="flex gap-3">
          <Button variant="ghost" className="h-10 flex-1 text-muted-foreground" disabled={hide.isPending} onClick={() => hide.mutate()}>
            <EyeOff size={16} aria-hidden="true" /> {tr({ en: "Hide", pt: "Ocultar" })}
          </Button>
          <Button variant="ghost" className="h-10 flex-1 text-muted-foreground" onClick={() => setReporting(true)}>
            <Flag size={16} aria-hidden="true" /> {tr({ en: "Report", pt: "Denunciar" })}
          </Button>
        </div>
      )}
      {error && <p role="alert" className="text-sm text-destructive">{diaryErrorText(error)}</p>}
    </li>
  );
}
