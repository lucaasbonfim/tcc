import {randomInt} from 'node:crypto';

export function shuffle(list,random=randomInt) {
  const copy=[...list];
  for(let i=copy.length-1;i>0;i--){const j=random(i+1);[copy[i],copy[j]]=[copy[j],copy[i]];}
  return copy;
}
