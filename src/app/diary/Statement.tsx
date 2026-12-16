import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, CircleCheck, FileUp, Loader2, ShieldCheck, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { tr } from "../i18n";
import { Card, Money } from "./ui";
import { BusinessSwitcher } from "./business";
import { businessLabel, useBusiness } from "./businessState";
import {
  addDays, CATEGORIES, type Category, diary, diaryErrorText, longDay, newRequestId, PAYMENT_METHODS, type PaymentMethod, PROFILE_KEY,
} from "./diary";
import {
  confirmedDays, isPdf, maskStatement, parseStatement, type Statement as Parsed, statementFromPdf, type Suggestion, suggest,
} from "./statement";
import { pdfLines } from "./pdfText";

// Importar extrato (PLAN_DIARY_NEXT.md, feature 2). She picks her bank's OFX
// or CSV; it is read here, on her phone. A PDF's text is taken out here too,
// cut to the lines with a date or an amount and with what identifies her
// hidden (maskStatement); only that text, with the AI on and once she agrees
// for that file, goes to statement-pdf to be read, and nothing is kept (D6). Each movement is suggested as a sale or an
// expense of the business on screen; she marks what was personal (an expense
// then goes in as Gasto pessoal), leaves out what should not be recorded, and
// confirms the rest. Only those lines are sent, one call per day, without the
// bank's description.

const selectClass =
  "h-10 w-full rounded-lg border border-input bg-background px-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";

/** A timestamp's day in São Paulo, where the diary's days are counted. */
const spDay = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });

export default function Statement() {
  const { current } = useBusiness();
  const queryClient = useQueryClient();
  const me = useQuery({ queryKey: [...PROFILE_KEY, "reminders"], queryFn: diary.profile });
  const today = me.data?.today;
  const since = current ? spDay(current.created_at) : undefined;

  const [file, setFile] = useState<{ name: string; format: "ofx" | "csv" | "pdf"; statement: Parsed } | null>(null);
  // A PDF's masked text, waiting for her yes before it is sent to be read.
  const [pdf, setPdf] = useState<{ name: string; text: string } | null>(null);
  const [list, setList] = useState<Suggestion[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ lines: number; days: number } | null>(null);
  // Kept across a retry, so a day sent twice is recognised and not written twice.
  const importId = useRef<string | null>(null);
  const requests = useRef(new Map<string, string>());
  const input = useRef<HTMLInputElement>(null);

  const reset = () => {
    setFile(null);
    setPdf(null);
    setList([]);
    setDone(null);
    setError(null);
    importId.current = null;
    requests.current.clear();
    if (input.current) input.current.value = "";
  };

  /** The statement's movements as suggestions, setting aside what she already wrote in its days. */
  const show = async (name: string, format: "ofx" | "csv" | "pdf", statement: Parsed) => {
    if (!today || !since) return;
    const span = Math.min(400, Math.max(1, Math.round((Date.parse(today) - Date.parse(statement.from)) / 86_400_000) + 1));
    const history = await diary.history(span);
    setFile({ name, format, statement });
    // A statement may fill up to 400 days back (20270202); days before her diary are history only.
    setList(suggest(statement, history, addDays(today, -400), today));
  };

  const read = async (f: File) => {
    if (!today || !since) return;
    reset();
    setBusy(true);
    try {
      const bytes = await f.arrayBuffer();
      if (isPdf(bytes)) {
        if (me.data?.ai_reading === false) throw new Error("ai_off");
        if (bytes.byteLength > 15 * 1024 * 1024) throw new Error("pdf_too_large");
        setPdf({ name: f.name, text: maskStatement(await pdfLines(bytes), me.data?.name) });
        return;
      }
      const { format, statement } = parseStatement(bytes);
      await show(f.name, format, statement);
    } catch (e) {
      setError(diaryErrorText(e));
    } finally {
      setBusy(false);
    }
  };

  /** She said yes for this PDF: its masked text is read by the AI, and comes back as movements to confirm. */
  const readPdf = async () => {
    if (!pdf) return;
    setBusy(true);
    setError(null);
    try {
      const answer = await diary.readStatementText(pdf.text);
      await show(pdf.name, "pdf", statementFromPdf(answer));
      setPdf(null);
    } catch (e) {
      setError(diaryErrorText(e));
    } finally {
      setBusy(false);
    }
  };

  const change = (id: string, patch: Partial<Suggestion>) =>
    setList((l) => l.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  const setAll = (business: boolean) =>
    setList((l) => l.map((s) => (s.outOfRange ? s : { ...s, use: business && !s.duplicate ? "business" : "skip" })));

  const days = confirmedDays(list);
  // Movements from before the business joined the diary fill her history but count for no reward or credit.
  const early = list.filter((s) => !s.outOfRange && s.day < (since ?? "")).length;
  const open = list.filter((s) => !s.outOfRange).length;
  const lines = days.reduce((n, d) => n + d.lines.length, 0);

  const save = async () => {
    if (!file || days.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      if (!importId.current) {
        const opened = await diary.statementStart({
          format: file.format, bank: file.statement.bank, from: file.statement.from, to: file.statement.to,
          suggested: file.statement.movements.length,
        });
        importId.current = opened.id;
      }
      for (const d of days) {
        let requestId = requests.current.get(d.day);
        if (!requestId) {
          requestId = newRequestId();
          requests.current.set(d.day, requestId);
        }
        await diary.statementRecord({ importId: importId.current, requestId, day: d.day, lines: d.lines });
      }
      await queryClient.invalidateQueries({ queryKey: ["diary", "history"] });
      await queryClient.invalidateQueries({ queryKey: ["diary", "month"] });
      await queryClient.invalidateQueries({ queryKey: PROFILE_KEY });
      setDone({ lines, days: days.length });
    } catch (e) {
      setError(diaryErrorText(e));
    } finally {
      setBusy(false);
    }
  };

  const byDay = new Map<string, Suggestion[]>();
  for (const s of list) byDay.set(s.day, [...(byDay.get(s.day) ?? []), s]);

  return (
    <div className="space-y-4">
      <Link to="/app/diario" className="inline-flex min-h-10 items-center gap-1 text-sm text-muted-foreground underline-offset-4 hover:underline">
        <ArrowLeft size={16} aria-hidden="true" /> {tr({ en: "Today", pt: "Hoje" })}
      </Link>
      <BusinessSwitcher />

      <Card labelledBy="statement-title">
        <h1 id="statement-title" className="font-heading text-xl font-semibold">{tr({ en: "Import a bank statement", pt: "Importar extrato" })}</h1>
        <p className="text-sm text-muted-foreground">
          {tr({
            en: `Your bank's movements become sales and expenses of ${businessLabel(current)}. You choose which ones are the business's.`,
            pt: `Os movimentos do seu banco viram vendas e gastos de ${businessLabel(current)}. Você escolhe quais são do negócio.`,
          })}
        </p>
        <p className="flex gap-2 rounded-lg bg-secondary px-3 py-2 text-sm">
          <ShieldCheck size={18} className="mt-0.5 shrink-0 text-positive" aria-hidden="true" />
          {tr({
            en: "OFX and CSV files are read on this phone and are not sent. Only what you confirm is saved, without the bank's description. Personal movements are not saved.",
            pt: "Arquivos OFX e CSV são lidos neste celular e não são enviados. Só o que você confirmar é guardado, sem a descrição do banco. Movimentos pessoais não são guardados.",
          })}
        </p>
        {!done && (
          <>
            <input ref={input} id="statement-file" type="file" accept=".ofx,.OFX,.csv,.CSV,.txt,.pdf,.PDF,application/x-ofx,text/csv,application/pdf" className="sr-only"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) void read(f); }} />
            <Button asChild variant={file ? "outline" : "default"} className="h-12 w-full text-base">
              <label htmlFor="statement-file" className="cursor-pointer">
                <FileUp aria-hidden="true" />
                {file ? tr({ en: "Choose another file", pt: "Escolher outro arquivo" }) : tr({ en: "Choose the statement file", pt: "Escolher o arquivo do extrato" })}
              </label>
            </Button>
            {pdf && !file && (
              <div className="space-y-3 rounded-lg border border-border p-3">
                <p className="flex items-center gap-2 font-medium">
                  <Sparkles size={18} className="shrink-0 text-primary" aria-hidden="true" />
                  {tr({ en: "Read this PDF with the AI?", pt: "Ler este PDF com a inteligência artificial?" })}
                </p>
                <p className="text-sm">
                  {tr({
                    en: "The PDF stays on this phone. We send the AI service only its lines with a date or an amount, after hiding your name, CPF, agency, account, address, e-mail, phone and long numbers. The AI copies the movements; they come back to you here, and only those you confirm are saved, without the description. We do not keep the text.",
                    pt: "O PDF fica neste celular. Enviamos ao serviço de inteligência artificial só as linhas com data ou valor, depois de esconder seu nome, CPF, agência, conta, endereço, e-mail, telefone e números longos. A IA copia os movimentos; eles voltam para você aqui, e só os que você confirmar são guardados, sem a descrição. Nós não guardamos o texto.",
                  })}
                </p>
                <details className="text-sm">
                  <summary className="cursor-pointer font-medium text-primary">{tr({ en: "See exactly what will be sent", pt: "Ver exatamente o que será enviado" })}</summary>
                  <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap rounded bg-secondary p-2 font-mono text-xs">{pdf.text}</pre>
                </details>
                <div className="grid grid-cols-2 gap-2">
                  <Button variant="outline" className="h-11" disabled={busy} onClick={reset}>{tr({ en: "Cancel", pt: "Cancelar" })}</Button>
                  <Button className="h-11" disabled={busy} onClick={() => void readPdf()}>{tr({ en: "Read with the AI", pt: "Ler com IA" })}</Button>
                </div>
              </div>
            )}
            {!file && !pdf && (
              <p className="text-sm text-muted-foreground">
                {tr({
                  en: "In your bank's app, look for Statement, then Export or Share. OFX or CSV (Excel) are read on this phone; a PDF is read by the AI, without your personal details.",
                  pt: "No app do seu banco, procure Extrato, depois Exportar ou Compartilhar. OFX ou CSV (Excel) são lidos neste celular; PDF é lido pela inteligência artificial, sem seus dados pessoais.",
                })}
              </p>
            )}
          </>
        )}
        {busy && <Loader2 className="mx-auto animate-spin text-muted-foreground" aria-label={tr({ en: "Working", pt: "Processando" })} />}
        {error && <p role="alert" className="text-sm font-medium text-destructive">{error}</p>}
      </Card>

      {done && (
        <Card labelledBy="statement-done">
          <h2 id="statement-done" className="flex items-center gap-2 font-heading text-lg font-semibold">
            <CircleCheck className="text-positive" aria-hidden="true" />
            {tr({ en: "Statement recorded", pt: "Extrato registrado" })}
          </h2>
          <p className="text-sm">
            {tr({
              en: `${done.lines} ${done.lines === 1 ? "movement" : "movements"} on ${done.days} ${done.days === 1 ? "day" : "days"}. They now show in your history and reports.`,
              pt: `${done.lines} ${done.lines === 1 ? "movimento" : "movimentos"} em ${done.days} ${done.days === 1 ? "dia" : "dias"}. Eles já aparecem no seu histórico e nos relatórios.`,
            })}
          </p>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" className="h-12" onClick={reset}>{tr({ en: "Import another", pt: "Importar outro" })}</Button>
            <Button asChild className="h-12"><Link to="/app/diario/historico">{tr({ en: "See history", pt: "Ver histórico" })}</Link></Button>
          </div>
        </Card>
      )}

      {file && !done && (
        <>
          <Card labelledBy="statement-list">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="statement-list" className="font-heading text-lg font-semibold">
                {file.statement.bank ?? file.name}
              </h2>
              <span className="text-sm text-muted-foreground">
                {tr({ en: `${list.length} movements`, pt: `${list.length} movimentos` })}
              </span>
            </div>
            {early > 0 && since && (
              <p role="status" className="rounded-lg bg-secondary px-3 py-2 text-sm">
                {tr({
                  en: `${early === list.length ? "All of these movements are" : early === 1 ? "1 movement is" : `${early} movements are`} from before ${businessLabel(current)} joined the diary (${longDay(since, "en-GB")}). Days from before you started the diary go into your history and reports, but count for no reward and not for credit.`,
                  pt: `${early === list.length ? "Todos os movimentos deste extrato são" : early === 1 ? "1 movimento é" : `${early} movimentos são`} de antes de ${businessLabel(current)} entrar no diário (${longDay(since, "pt-BR")}). Dias de antes de você começar o diário vão para o histórico e os relatórios, mas não contam para recompensas nem para o crédito.`,
                })}
              </p>
            )}
            {open > 0 && (
            <div className="flex gap-4 text-sm">
              <button type="button" className="min-h-10 font-semibold text-accent underline-offset-4 hover:underline" onClick={() => setAll(true)}>
                {tr({ en: "All are the business's", pt: "Todos são do negócio" })}
              </button>
              <button type="button" className="min-h-10 font-semibold text-accent underline-offset-4 hover:underline" onClick={() => setAll(false)}>
                {tr({ en: "None", pt: "Nenhum" })}
              </button>
            </div>
            )}
          </Card>

          {[...byDay.entries()].map(([day, items]) => (
            <Card key={day} labelledBy={`day-${day}`}>
              <h3 id={`day-${day}`} className="text-sm font-semibold">
                {day === today ? tr({ en: "Today", pt: "Hoje" }) : day === (today && addDays(today, -1)) ? tr({ en: "Yesterday", pt: "Ontem" }) : longDay(day, tr({ en: "en-GB", pt: "pt-BR" }))}
              </h3>
              <ul className="divide-y divide-border">
                {items.map((s) => <Row key={s.id} s={s} onChange={(p) => change(s.id, p)} />)}
              </ul>
            </Card>
          ))}

          <div className="sticky bottom-20 z-10 space-y-2 rounded-xl border border-border bg-card p-3 shadow-sm">
            <Button className="h-12 w-full text-base" disabled={busy || lines === 0} onClick={() => void save()}>
              {open === 0
                ? tr({ en: "No movement here can be recorded", pt: "Nenhum movimento pode ser registrado" })
                : lines === 0
                ? tr({ en: "Choose at least one movement", pt: "Escolha pelo menos um movimento" })
                : tr({
                    en: `Record ${lines} ${lines === 1 ? "movement" : "movements"} on ${days.length} ${days.length === 1 ? "day" : "days"}`,
                    pt: `Registrar ${lines} ${lines === 1 ? "movimento" : "movimentos"} em ${days.length} ${days.length === 1 ? "dia" : "dias"}`,
                  })}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

function Row({ s, onChange }: { s: Suggestion; onChange: (p: Partial<Suggestion>) => void }) {
  const off = s.outOfRange;
  return (
    <li className={`space-y-2 py-3 ${s.use === "skip" ? "opacity-70" : ""}`}>
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 break-words text-sm">{s.memo || "—"}</p>
        <Money cents={s.kind === "sale" ? s.amount_cents : -s.amount_cents} tone={s.kind === "sale" ? "sales" : "expense"} size="sm" />
      </div>
      {off ? (
        <p className="text-xs text-muted-foreground">
          {tr({ en: "More than 400 days ago, or still to come: cannot be recorded.", pt: "Mais de 400 dias atrás, ou no futuro: não dá para registrar." })}
        </p>
      ) : (
        <>
          <div role="radiogroup" aria-label={tr({ en: "Whose movement", pt: "De quem é o movimento" })}
            className={`grid gap-2 ${s.kind === "expense" ? "grid-cols-3" : "grid-cols-2"}`}>
            {(s.kind === "expense" ? (["business", "personal", "skip"] as const) : (["business", "skip"] as const)).map((u) => (
              <button key={u} type="button" role="radio" aria-checked={s.use === u} onClick={() => onChange({ use: u })}
                className={`min-h-10 rounded-lg border px-1 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  s.use === u ? "border-primary bg-primary text-primary-foreground" : "border-input bg-background"}`}>
                {u === "business" ? tr({ en: "Business", pt: "Do negócio" })
                  : u === "personal" ? tr({ en: "Personal", pt: "Pessoal" })
                  : tr({ en: "Don't record", pt: "Não registrar" })}
              </button>
            ))}
          </div>
          {s.use === "personal" && (
            <p className="text-xs text-muted-foreground">{tr({ en: "Goes in as Personal spending.", pt: "Entra como Gasto pessoal." })}</p>
          )}
          {s.duplicate && (
            <p className="text-xs text-muted-foreground">
              {tr({ en: "Already noted: a line with this amount is in the diary that day.", pt: "Já anotado: o diário já tem um lançamento com este valor nesse dia." })}
            </p>
          )}
          {s.use === "business" && (
            <div className="grid grid-cols-2 gap-2">
              <select className={selectClass} aria-label={tr({ en: "Sale or expense", pt: "Venda ou gasto" })} value={s.kind}
                onChange={(e) => {
                  const kind = e.target.value as "sale" | "expense";
                  onChange({ kind, category: kind === "expense" ? s.category ?? "other" : undefined });
                }}>
                <option value="sale">{tr({ en: "Sale", pt: "Venda" })}</option>
                <option value="expense">{tr({ en: "Expense", pt: "Gasto" })}</option>
              </select>
              <select className={selectClass} aria-label={tr({ en: "How it was paid", pt: "Forma de pagamento" })} value={s.payment_method}
                onChange={(e) => onChange({ payment_method: e.target.value as PaymentMethod })}>
                {PAYMENT_METHODS.filter((m) => m.id !== "fiado").map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
              </select>
              {s.kind === "expense" ? (
                <select className={`${selectClass} col-span-2`} aria-label={tr({ en: "Category", pt: "Categoria" })} value={s.category ?? "other"}
                  onChange={(e) => onChange({ category: e.target.value as Category })}>
                  {CATEGORIES.filter((c) => c.id !== "withdrawal").map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
                </select>
              ) : null}
            </div>
          )}
        </>
      )}
    </li>
  );
}
