import { tr } from "../i18n";
import { ChevronDown, PlayCircle } from "lucide-react";

// The Meu MEI tutorial (founder, 17/12/2026): a ~2 min motion video, narrated
// in Portuguese by a local synthetic voice (Piper, pt_BR-faber), on what the
// monthly report, the DAS and the DASN-SIMEI are for and what she does with
// each. Every MEI sees it, Premium or not. Made in ../mei-tutorial-video
// (Remotion); the captions and this transcript come from its lines.json.

const SRC = "/app/diario-tutoriais/meu-mei-tutorial";

/** What the narrator says, line by line: the same text as the captions. */
export const TRANSCRIPT = [
  "Se você é MEI, três documentos fazem parte da sua rotina: o relatório mensal, o DAS e a DASN.",
  "Em dois minutos, você vai entender para que serve cada um, e o que você precisa fazer.",
  "O relatório mensal das receitas brutas mostra quanto você vendeu no mês: com nota fiscal e sem nota.",
  "Ele é preenchido até o dia 20 do mês seguinte.",
  "E não é enviado para ninguém: você imprime, assina e guarda junto com as notas do mês. Se a Receita pedir, ele está pronto.",
  "No Diário EmpowerFI, as vendas que você anota já viram o relatório.",
  "Você só diz quanto teve nota fiscal. Se o seu MEI tem comércio e serviços, você digita a parte do comércio, e o diário calcula o resto.",
  "O DAS é o imposto mensal do MEI: um valor fixo que paga o INSS e o ICMS ou o ISS.",
  "Ele vence todo dia 20. Você emite a guia no site oficial, o PGMEI, com o seu CNPJ, e paga por Pix, boleto ou débito.",
  "Pagar em dia garante os seus direitos, como aposentadoria e auxílio-doença.",
  "Uma vez por ano, até 31 de maio, você envia a DASN-SIMEI: quanto vendeu no ano anterior, e se teve empregado.",
  "Mesmo que não tenha vendido nada, a declaração é obrigatória.",
  "O diário soma os seus relatórios e prepara os números. Você entra no Portal do Empreendedor, no gov.br, confere, envia e guarda o recibo.",
  "Resumindo: todo mês, relatório guardado e DAS pago. Todo ano, a DASN até 31 de maio.",
  "O diário prepara os números; quem paga e envia é você, no site oficial. A EmpowerFI nunca envia nada ao governo no seu nome.",
];

/** A closed row until she opens it, so the video does not take the screen. */
export default function MeiTutorial() {
  return (
    <details className="group rounded-xl border border-border bg-card px-4 text-sm">
      <summary className="flex min-h-12 cursor-pointer list-none items-center gap-3 font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        <PlayCircle size={20} className="shrink-0 text-accent" aria-hidden="true" />
        <span className="flex-1">{tr({ en: "What the MEI reports are for", pt: "Para que servem os relatórios do MEI" })}</span>
        <span className="text-xs font-normal text-muted-foreground">{tr({ en: "video · 2 min", pt: "vídeo · 2 min" })}</span>
        <ChevronDown size={16} className="shrink-0 transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      <div className="space-y-2 pb-4">
        <video className="aspect-square w-full rounded-lg border border-border bg-secondary" controls playsInline preload="none"
          poster={`${SRC}.jpg`} width={1080} height={1080}
          aria-label={tr({ en: "Video: what the MEI reports are for", pt: "Vídeo: para que servem os relatórios do MEI" })}>
          <source src={`${SRC}.mp4`} type="video/mp4" />
          <track kind="captions" src={`${SRC}.pt.vtt`} srcLang="pt" label="Português" default />
        </video>
        <details>
          <summary className="flex min-h-11 cursor-pointer items-center font-semibold text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            {tr({ en: "Read the transcript (Portuguese)", pt: "Ler o texto do vídeo" })}
          </summary>
          <div className="space-y-2 pt-1">
            {TRANSCRIPT.map((t) => <p key={t}>{t}</p>)}
          </div>
        </details>
      </div>
    </details>
  );
}
