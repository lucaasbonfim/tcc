// Cada unidade é a lista de respostas dadas ao mesmo item. Respostas ausentes (null) são de quem não
// julgou: a unidade só entra no cálculo se restarem ao menos duas.
const pairable=units=>units.map(values=>values.filter(value=>value!==null && value!==undefined)).filter(values=>values.length>=2);

// Percentual simples: itens em que todos os que julgaram deram a mesma resposta.
export function percentAgreement(units) {
  const used=pairable(units);
  if(used.length===0)return null;
  return used.filter(values=>values.every(value=>value===values[0])).length/used.length;
}

// Alfa de Krippendorff para categorias: 1 menos a razão entre a discordância observada e a esperada ao acaso.
// Sem variação nas respostas, a discordância esperada é zero e o alfa não é calculável.
export function krippendorffAlpha(units) {
  const used=pairable(units),totals=new Map();
  let observed=0,count=0;
  for(const values of used) {
    const frequencies=new Map();
    for(const value of values){frequencies.set(value,(frequencies.get(value) ?? 0)+1);totals.set(value,(totals.get(value) ?? 0)+1);}
    count+=values.length;
    // Pares discordantes dentro da unidade, ponderados para que cada resposta conte uma vez.
    let same=0;for(const frequency of frequencies.values())same+=frequency*(frequency-1);
    observed+=(values.length*(values.length-1)-same)/(values.length-1);
  }
  if(count<2)return null;
  let agreeing=0;for(const total of totals.values())agreeing+=total*(total-1);
  const expected=count*(count-1)-agreeing;
  return expected===0 ? null : 1-(count-1)*observed/expected;
}

export function agreement(units) {
  const used=pairable(units);
  return {items:units.length,compared:used.length,not_compared:units.length-used.length,agreed:used.filter(values=>values.every(value=>value===values[0])).length,
    percent:percentAgreement(units),alpha:krippendorffAlpha(units)};
}
