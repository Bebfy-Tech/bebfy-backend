import {BadRequestException} from '@nestjs/common';
import {OrigemCasco} from '@prisma/client';

export type MovimentoRetornavel={id:string;tipoVasilhameId:number|null;quantidade:number;origem:OrigemCasco;criadoEm:Date};
export type FaixaRetorno={semData:number;ate30:number;de31a60:number;de61a90:number;acima90:number};
type Partida={quantidade:number;data:Date|null};
const inteiro=(n:number)=>Number.isSafeInteger(n)&&n>=0;
// Age is analytical FIFO, not identification of individual containers or a contractual due date.
function diaComercial(d:Date){const partes=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'numeric',day:'numeric'}).formatToParts(d);const n=(t:string)=>Number(partes.find(p=>p.type===t)?.value);return Date.UTC(n('year'),n('month')-1,n('day'))}
function vazio():FaixaRetorno{return {semData:0,ate30:0,de31a60:0,de61a90:0,acima90:0}}
export function apurarPosseRetornaveis(total:number,movimentos:MovimentoRetornavel[],agora:Date){
 if(!inteiro(total)||!Number.isFinite(agora.getTime()))throw new BadRequestException('Saldo ou data de referência inválida.');
 const porTipo=new Map<number,Partida[]>(),vistos=new Set<string>();
 const ordenados=[...movimentos].sort((a,b)=>a.criadoEm.getTime()-b.criadoEm.getTime()||a.id.localeCompare(b.id));
 // The current customer total includes legacy balances. Typed balances must be
 // supported by the typed movement ledger; never manufacture a dated opening balance.
 for(const m of ordenados){
  if(vistos.has(m.id)||!Number.isSafeInteger(m.quantidade)||!m.quantidade||!Number.isFinite(m.criadoEm.getTime())||m.criadoEm>agora)throw new BadRequestException('Histórico de vasilhames inconsistente.');
  vistos.add(m.id);
  if(m.tipoVasilhameId===null)continue;
  if(!inteiro(m.tipoVasilhameId)||m.tipoVasilhameId===0)throw new BadRequestException('Tipo de vasilhame inválido.');
  const fila=porTipo.get(m.tipoVasilhameId)??[];
  if(m.quantidade>0){
   const conhecida=m.origem==='VENDA'||m.origem==='EMPRESTIMO_SAIDA';
   fila.push({quantidade:m.quantidade,data:conhecida?m.criadoEm:null});
  }else{
   let restante=-m.quantidade;
   // Undated entries are consumed first; then known dates in FIFO order.
   const ordem=[...fila.filter(p=>p.data===null),...fila.filter(p=>p.data!==null)];
   for(const p of ordem){const usado=Math.min(p.quantidade,restante);p.quantidade-=usado;restante-=usado;if(!restante)break;}
   if(restante)throw new BadRequestException('Histórico por tipo contém devolução superior à posse.');
  }
  porTipo.set(m.tipoVasilhameId,fila.filter(p=>p.quantidade>0));
 }
 const hoje=diaComercial(agora),geral=vazio();
 const tipos=[...porTipo].map(([tipoVasilhameId,fila])=>{
  const faixas=vazio();let diasMaior:number|null=null;
  for(const p of fila){
   if(!p.data){faixas.semData+=p.quantidade;continue;}
   const dias=Math.max(0,Math.floor((hoje-diaComercial(p.data))/86400000));
   const k=dias<=30?'ate30':dias<=60?'de31a60':dias<=90?'de61a90':'acima90';
   faixas[k]+=p.quantidade;diasMaior=Math.max(diasMaior??0,dias);
  }
  const quantidade=Object.values(faixas).reduce((a,b)=>a+b,0);
  for(const k of Object.keys(faixas) as (keyof FaixaRetorno)[])geral[k]+=faixas[k];
  return {tipoVasilhameId,quantidade,faixas,diasMaior};
 }).filter(t=>t.quantidade>0).sort((a,b)=>a.tipoVasilhameId-b.tipoVasilhameId);
 const legado=total-tipos.reduce((a,t)=>a+t.quantidade,0);
 if(legado<0)throw new BadRequestException('Saldo classificado superior à posse registrada.');
 geral.semData+=legado;
 return {total,legado,tipos,faixas:geral,metodo:'FIFO_ANALITICO' as const};
}
