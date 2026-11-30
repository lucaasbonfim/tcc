// Cada unidade é a lista de respostas dadas ao mesmo item. Respostas ausentes (null) são de quem não
// julgou: a unidade só entra na comparação se restarem ao menos duas.
const valid=values=>values.filter(value=>value!==null && value!==undefined);
const pairable=units=>units.map(valid).filter(values=>values.length>=2);

// Percentual simples: itens em que todos os que julgaram deram a mesma resposta.
export function percentAgreement(units) {
  const used=pairable(units);
  if(used.length===0)return null;
  return used.filter(values=>values.every(value=>value===values[0])).length/used.length;
}

// AC1 de Gwet para categorias nominais, com vários avaliadores e respostas ausentes (Gwet, 2016, eq. 14 e 15 e
// apêndice A). A concordância observada pa é a média, nos itens com duas respostas ou mais, de
// soma(r_ik(r_ik-1))/(r_i(r_i-1)). A esperada ao acaso é pe = soma(p_k(1-p_k))/(q-1), em que p_k é a média, nos
// itens com ao menos uma resposta, da fração das respostas do item na categoria k, e q é o número de categorias
// possíveis da pergunta. AC1 = (pa-pe)/(1-pe).
export function gwetAC1(units,categories) {
  const answered=units.map(valid).filter(values=>values.length>=1),used=answered.filter(values=>values.length>=2),q=categories.length;
  if(used.length===0 || q<2)return null;
  const count=(values,category)=>values.filter(value=>value===category).length;
  const pa=used.reduce((sum,values)=>sum+categories.reduce((total,category)=>{const r=count(values,category);return total+r*(r-1);},0)/(values.length*(values.length-1)),0)/used.length;
  const pe=categories.reduce((sum,category)=>{
    const p=answered.reduce((total,values)=>total+count(values,category)/values.length,0)/answered.length;
    return sum+p*(1-p);
  },0)/(q-1);
  return pe===1 ? null : (pa-pe)/(1-pe);
}

export function agreement(units,categories) {
  const used=pairable(units);
  return {items:units.length,compared:used.length,not_compared:units.length-used.length,agreed:used.filter(values=>values.every(value=>value===values[0])).length,
    percent:percentAgreement(units),ac1:gwetAC1(units,categories)};
}
