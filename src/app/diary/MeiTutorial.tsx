import TutorialVideo from "./TutorialVideo";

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

/** On top of Resumo, the player in view: the founder wants every MEI to find it (21/12/2026). */
export default function MeiTutorial() {
  return (
    <TutorialVideo src={SRC} transcript={TRANSCRIPT} burnedCaptions
      title={{ en: "What the MEI reports are for", pt: "Para que servem os relatórios do MEI" }} />
  );
}
