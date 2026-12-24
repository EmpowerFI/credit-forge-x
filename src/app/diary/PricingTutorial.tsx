import TutorialVideo from "./TutorialVideo";

// The Preços tutorial (founder, 24/12/2026): a ~2 min motion video, narrated by
// the same local voice as the Meu MEI one, on how to fill in each step of the
// pricing assistant, with Bia's bolo de pote as the example. Made in
// ../precos-tutorial-video (Remotion); the captions and this transcript come
// from its lines.json. The captions are burned into the video (24/12/2026), so
// they show wherever the file plays.

const SRC = "/app/diario-tutoriais/precos-tutorial";

/** What the narrator says, line by line: the same text as the captions. */
export const TRANSCRIPT = [
  "Quanto cobrar pelo que você vende? O assistente de preços calcula um preço que paga os seus custos, o seu pró-labore, e ainda deixa lucro.",
  "São quatro passos. Vamos preencher juntas, com um exemplo.",
  "Primeiro, o nome: por exemplo, bolo de pote.",
  "Depois, escolha produto ou serviço. Produto é algo que você faz ou revende. Serviço é o seu tempo: unha, conserto, aula.",
  "Em unidade de venda, diga como você vende: por unidade, por quilo, pela dúzia. Se vende por unidade, pode deixar em branco.",
  "Agora, o custo de fazer um só: tudo o que vai em um bolo de pote, os ingredientes e o pote. No exemplo, quatro reais.",
  "Se você revende, é quanto pagou por uma peça.",
  "Se for serviço, você coloca o material de um atendimento, quantas horas ele leva, e quantas horas você trabalha por dia.",
  "O terceiro passo já vem preenchido com o que você anotou no diário. Só confira.",
  "Despesas do negócio são as contas que chegam todo mês, mesmo sem vender: aluguel, luz, internet, gás.",
  "Pró-labore é quanto você tira do negócio para você, o seu salário. Sem ele, o preço fica baixo demais.",
  "Quanto você vende por mês é o total de todas as vendas. As contas do mês são divididas por ele.",
  "Na taxa da maquininha, coloque a porcentagem que ela cobra. Se você só recebe em dinheiro ou Pix, deixe zero.",
  "E a margem é o lucro além dos custos. Se estiver em dúvida, comece com vinte por cento.",
  "Pronto: o assistente mostra dois preços. Abaixo do mínimo, você perde dinheiro. O outro já tem a sua margem.",
  "No exemplo, o mínimo é oito reais, e com vinte por cento de margem, treze e vinte.",
  "Toque em pesquisar preços, e veja quanto se cobra na sua cidade, com os sites de onde vieram os preços. São dez pesquisas por mês.",
  "Por fim, você decide o preço que vai cobrar. Pode arredondar, e salvar.",
  "Ele fica na sua lista. Quando um custo mudar, toque nele e refaça a conta.",
];

/** On top of the Preços list, above "Calcular um preço". */
export default function PricingTutorial() {
  return (
    <TutorialVideo src={SRC} transcript={TRANSCRIPT} burnedCaptions
      title={{ en: "How to fill in the pricing assistant", pt: "Como preencher o assistente de preços" }} />
  );
}
