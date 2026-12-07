import {z} from 'zod';
import {Prisma} from '@prisma/client';
export const filtrosEstoqueBi=z.object({dias:z.coerce.number().int().min(7).max(180).default(30),pagina:z.coerce.number().int().min(1).max(100000).default(1),q:z.string().trim().max(120).default(''),situacao:z.enum(['REPOSICAO','SEM_SAIDA','BAIXA_COBERTURA','ADEQUADO','INCONSISTENTE']).optional()}).strict();
type Saldo={quantidade:number;reservada:number;avariada:number;quarentena:number;vencida:number;habilitadoVenda:boolean};
export type EntradaEstoqueBi={id:number;nome:string;codigoBarras:string|null;estoqueAtual:number;estoqueMinimo:number;saldos:Saldo[];saidas:number;movimentos:number;saidasInvalidas:number};
type Filtros=z.output<typeof filtrosEstoqueBi>;
const inteiro=(v:number)=>Number.isSafeInteger(v)&&v>=0;
export function apurarEstoqueBi(produtos:EntradaEstoqueBi[],f:Filtros){
 const linhas=produtos.map(p=>{
  const fisico=p.saldos.reduce((n,s)=>n+s.quantidade,0);
  const inconsistente=!inteiro(p.estoqueAtual)||!inteiro(p.estoqueMinimo)||!inteiro(p.saidas)||p.saidasInvalidas>0||fisico!==p.estoqueAtual||p.saldos.some(s=>![s.quantidade,s.reservada,s.avariada,s.quarentena,s.vencida].every(inteiro)||s.reservada+s.avariada+s.quarentena>s.quantidade||s.vencida+s.avariada+s.quarentena>s.quantidade);
  // Conservative: do not assume reserved and expired units overlap.
  const livre=inconsistente?null:p.saldos.reduce((n,s)=>n+(s.habilitadoVenda?Math.max(0,s.quantidade-s.reservada-s.avariada-s.quarentena-s.vencida):0),0);
  const media=inconsistente?null:new Prisma.Decimal(p.saidas).div(f.dias);
  const cobertura=livre!==null&&media&&media.gt(0)?new Prisma.Decimal(livre).div(media):null;
  const situacao=inconsistente?'INCONSISTENTE':livre!==null&&(livre<p.estoqueMinimo||livre===0&&p.saidas>0)?'REPOSICAO':p.saidas===0?'SEM_SAIDA':cobertura?.lt(7)?'BAIXA_COBERTURA':'ADEQUADO';
  return {id:p.id,nome:p.nome,codigoBarras:p.codigoBarras,estoqueAtual:p.estoqueAtual,estoqueMinimo:p.estoqueMinimo,disponivelEstimado:livre,saidasBrutas:p.saidas,movimentos:p.movimentos,mediaDiaria:media?.toFixed(3)??null,coberturaDias:cobertura?.toFixed(1)??null,situacao,abaixoMinimo:livre!==null&&livre<p.estoqueMinimo};
 });
 const q=f.q.toLocaleLowerCase('pt-BR'),filtradas=linhas.filter(p=>(!f.situacao||p.situacao===f.situacao)&&(!q||[p.nome,p.codigoBarras??'',String(p.id)].some(s=>s.toLocaleLowerCase('pt-BR').includes(q))));
 const prioridade:Record<string,number>={INCONSISTENTE:0,REPOSICAO:1,BAIXA_COBERTURA:2,SEM_SAIDA:3,ADEQUADO:4};
 filtradas.sort((a,b)=>prioridade[a.situacao]-prioridade[b.situacao]||Number(a.coberturaDias??Infinity)-Number(b.coberturaDias??Infinity)||a.id-b.id);
 return {pagina:f.pagina,limite:30,total:filtradas.length,itens:filtradas.slice((f.pagina-1)*30,f.pagina*30),indicadores:{produtos:linhas.length,reposicao:linhas.filter(p=>p.situacao==='REPOSICAO').length,baixaCobertura:linhas.filter(p=>p.situacao==='BAIXA_COBERTURA').length,semSaida:linhas.filter(p=>p.situacao==='SEM_SAIDA').length,semSaidaComEstoque:linhas.filter(p=>p.saidasBrutas===0&&p.estoqueAtual>0&&p.situacao!=='INCONSISTENTE').length,inconsistentes:linhas.filter(p=>p.situacao==='INCONSISTENTE').length},metodo:'COBERTURA_CONSERVADORA_SAIDAS_BRUTAS' as const};
}
