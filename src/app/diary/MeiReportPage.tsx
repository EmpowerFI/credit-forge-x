import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { tr } from "../i18n";
import { formatCnpj } from "./cnpj";
import { brl, diary, diaryErrorText, type MeiActivity, type MeiReport } from "./diary";
import { reportTitle } from "./MeiReports";

// One report she made (20270209), laid out to print or save as PDF. The
// monthly report follows the official Relatório Mensal das Receitas Brutas
// (Resolução CGSN 140/2018), so its labels stay in Portuguese whatever the
// diary's language: it is a Brazilian legal form. Opening one never asks for
// Premium (D7).

const BACK = "/app/diario/perfil/mei";

/** "novembro de 2026": the official form is in Portuguese. */
const ptMonth = (month: number, year: number) =>
  `${new Date(Date.UTC(2026, month - 1, 15)).toLocaleDateString("pt-BR", { month: "long", timeZone: "UTC" })} de ${year}`;

export default function MeiReportPage() {
  const { id = "" } = useParams();
  const q = useQuery({ queryKey: ["diary", "history", "mei-report", id], queryFn: () => diary.meiReport(id), retry: false });
  return (
    <main className="mx-auto max-w-2xl space-y-4 px-4 py-6 print:max-w-none print:p-0">
      <div className="no-print flex flex-wrap items-center justify-between gap-2">
        <Link to={BACK}
          className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-accent underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <ArrowLeft size={16} aria-hidden="true" /> {tr({ en: "Meu MEI", pt: "Meu MEI" })}
        </Link>
        {q.data && (
          <Button className="h-11 gap-2" onClick={() => window.print()}>
            <Printer aria-hidden="true" /> {tr({ en: "Print or save as PDF", pt: "Imprimir ou salvar em PDF" })}
          </Button>
        )}
      </div>
      {q.isLoading ? <Skeleton className="h-96 w-full rounded-xl" /> : q.error ? (
        <p role="alert" className="text-sm text-destructive">{diaryErrorText(q.error)}</p>
      ) : q.data ? (
        <article className="space-y-4 rounded-xl [-webkit-print-color-adjust:exact] [print-color-adjust:exact] border border-border bg-card p-5 text-card-foreground print:border-0 print:p-0">
          {q.data.kind === "month" ? <MonthReport r={q.data} /> : <Dasn r={q.data} />}
          <Footer r={q.data} />
        </article>
      ) : null}
    </main>
  );
}

function Head({ r, title, period }: { r: MeiReport; title: string; period: string }) {
  return (
    <header className="space-y-2">
      <h1 className="font-heading text-xl font-semibold uppercase leading-snug">{title}</h1>
      <dl className="grid gap-1 text-sm sm:grid-cols-[auto_1fr] sm:gap-x-4">
        <dt className="font-semibold">CNPJ</dt><dd className="tabular-nums">{formatCnpj(r.cnpj)}</dd>
        <dt className="font-semibold">Empreendedor individual</dt><dd>{r.legal_name ?? "—"}</dd>
        <dt className="font-semibold">{period}</dt><dd className="first-letter:uppercase">{r.kind === "month" ? ptMonth(r.month!, r.year) : r.year}</dd>
      </dl>
    </header>
  );
}

const BLOCKS: { act: MeiActivity; title: string; rows: [string, string, string]; n: [string, string, string] }[] = [
  {
    act: "comercio", title: "Receita bruta mensal – revenda de mercadorias (comércio)", n: ["I", "II", "III"],
    rows: ["Revenda de mercadorias com dispensa de emissão de documento fiscal", "Revenda de mercadorias com documento fiscal emitido", "Total das receitas com revenda de mercadorias (I + II)"],
  },
  {
    act: "industria", title: "Receita bruta mensal – venda de produtos industrializados (indústria)", n: ["IV", "V", "VI"],
    rows: ["Venda de produtos industrializados com dispensa de emissão de documento fiscal", "Venda de produtos industrializados com documento fiscal emitido", "Total das receitas com venda de produtos industrializados (IV + V)"],
  },
  {
    act: "servicos", title: "Receita bruta mensal – prestação de serviços", n: ["VII", "VIII", "IX"],
    rows: ["Receita com prestação de serviços com dispensa de emissão de documento fiscal", "Receita com prestação de serviços com documento fiscal emitido", "Total das receitas com prestação de serviços (VII + VIII)"],
  },
];

/** The lines (I, II, IV…) are shaded so each reads apart from its total; it prints too. */
function Row({ n, label, cents, strong = false }: { n: string; label: string; cents: number; strong?: boolean }) {
  return (
    <tr className={`border-t border-border ${strong ? "" : "bg-secondary"}`}>
      <th scope="row" className={`py-2 pl-2 pr-3 text-left align-top ${strong ? "font-semibold" : "font-normal"}`}>
        <span className="mr-1 inline-block min-w-8 font-semibold">{n} –</span>{label}
      </th>
      <td className={`whitespace-nowrap py-2 pr-2 text-right align-top tabular-nums ${strong ? "font-semibold" : ""}`}>{brl(cents)}</td>
    </tr>
  );
}

function MonthReport({ r }: { r: MeiReport }) {
  return (
    <>
      <Head r={r} title="Relatório mensal das receitas brutas" period="Período de apuração" />
      {BLOCKS.map((b) => {
        const l = r.lines[b.act];
        return (
          <table key={b.act} className="break-inside-avoid w-full text-sm">
            <caption className="pb-1 text-left text-xs font-semibold uppercase tracking-wide">{b.title}</caption>
            <tbody>
              <Row n={b.n[0]} label={b.rows[0]} cents={l?.without_nf_cents ?? 0} />
              <Row n={b.n[1]} label={b.rows[1]} cents={l?.with_nf_cents ?? 0} />
              <Row n={b.n[2]} label={b.rows[2]} cents={l?.total_cents ?? 0} strong />
            </tbody>
          </table>
        );
      })}
      <table className="break-inside-avoid w-full text-sm">
        <tbody>
          <Row n="X" label="Total geral das receitas brutas no mês (III + VI + IX)" cents={r.total_cents} strong />
        </tbody>
      </table>
      <div className="break-inside-avoid grid gap-x-6 text-sm sm:grid-cols-2">
        <p className="mt-10 border-t border-foreground pt-1">Local e data</p>
        <p className="mt-10 border-t border-foreground pt-1">Assinatura do empresário</p>
      </div>
      <div className="break-inside-avoid space-y-1 text-sm">
        <p className="font-semibold uppercase">Encontram-se anexados a este relatório:</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>Os documentos fiscais comprobatórios das entradas de mercadorias e serviços tomados referentes ao período;</li>
          <li>As notas fiscais relativas às operações ou prestações realizadas eventualmente emitidas.</li>
        </ul>
      </div>
    </>
  );
}

function Dasn({ r }: { r: MeiReport }) {
  const icms = r.lines.icms_cents ?? 0;
  const iss = r.lines.iss_cents ?? 0;
  return (
    <>
      <Head r={r} title="DASN-SIMEI: números para a declaração" period="Ano-calendário" />
      <table className="break-inside-avoid w-full text-sm">
        <tbody>
          <tr className="border-t border-border">
            <th scope="row" className="py-2 pr-3 text-left font-semibold">Receita bruta total do ano</th>
            <td className="whitespace-nowrap py-2 text-right font-semibold tabular-nums">{brl(r.total_cents)}</td>
          </tr>
          <tr className="border-t border-border">
            <th scope="row" className="py-2 pr-3 text-left font-normal">Desse total, receita de comércio e indústria (ICMS)</th>
            <td className="whitespace-nowrap py-2 text-right tabular-nums">{brl(icms)}</td>
          </tr>
          <tr className="border-t border-border">
            <th scope="row" className="py-2 pr-3 text-left font-normal">Desse total, receita de prestação de serviços (ISS)</th>
            <td className="whitespace-nowrap py-2 text-right tabular-nums">{brl(iss)}</td>
          </tr>
          <tr className="border-t border-border">
            <th scope="row" className="py-2 pr-3 text-left font-normal">Possuiu empregado no ano?</th>
            <td className="py-2 text-right">{r.lines.had_employee ? "Sim" : "Não"}</td>
          </tr>
        </tbody>
      </table>
      <div className="break-inside-avoid space-y-1 text-sm">
        <p className="font-semibold">{tr({ en: "How to send it", pt: "Como enviar" })}</p>
        <ol className="list-decimal space-y-1 pl-5">
          <li>{tr({ en: "Open the DASN-SIMEI on the Portal do Empreendedor (gov.br) and type your CNPJ.", pt: "Abra a DASN-SIMEI no Portal do Empreendedor (gov.br) e digite o seu CNPJ." })}</li>
          <li>{tr({ en: `Choose the year ${r.year} and copy the numbers above.`, pt: `Escolha o ano ${r.year} e copie os números acima.` })}</li>
          <li>{tr({ en: "Check them, send, and keep the receipt.", pt: "Confira, transmita e guarde o recibo." })}</li>
        </ol>
        <p className="text-muted-foreground">
          {tr({ en: `Deadline: 31/05/${r.year + 1}.`, pt: `Prazo: 31/05/${r.year + 1}.` })}
        </p>
      </div>
    </>
  );
}

function Footer({ r }: { r: MeiReport }) {
  const when = new Date(r.generated_at).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
  return (
    <footer className="space-y-1 border-t border-border pt-3 text-xs text-muted-foreground">
      {r.partial && (
        <p className="font-semibold text-foreground">
          {r.kind === "month"
            ? tr({ en: "Made before the month was over: it shows the sales up to that day.", pt: "Gerado antes do fim do mês: mostra as vendas até aquele dia." })
            : tr({ en: "Made before the year was over: it shows the sales up to that day.", pt: "Gerado antes do fim do ano: mostra as vendas até aquele dia." })}
        </p>
      )}
      <p>
        {tr({
          en: `${reportTitle(r)}. Prepared by the EmpowerFI Diary on ${when} from the sales you recorded, each in the month it happened. Check it before you use it.`,
          pt: `${reportTitle(r)}. Preparado pelo Diário EmpowerFI em ${when} a partir das vendas que você anotou, cada uma no mês em que aconteceu. Confira antes de usar.`,
        })}
      </p>
    </footer>
  );
}
