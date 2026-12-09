import {BadRequestException} from '@nestjs/common';
import {z} from 'zod';
// The commercial calendar currently uses America/Sao_Paulo. These are preferences,
// never reservations of capacity; the store must confirm before the buyer travels.
export const horarioSolicitadoDto=z.string().regex(/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/);
type ConfigAgenda={retiradaAtiva:boolean;agendamentoRetiradaAtivo?:boolean;preparacaoRetiradaMinutos?:number|null;horariosRetirada:{dia:number;inicio:string;fim:string}[]};
const local=(d:Date)=>new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(d).replace(' ','T');
const minutos=(h:string)=>Number(h.slice(0,2))*60+Number(h.slice(3,5));
const hora=(n:number)=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
export function horariosSolicitaveis(c:ConfigAgenda,agora=new Date()){
 if(!c.retiradaAtiva||!c.agendamentoRetiradaAtivo)return [];
 const inicio=local(agora),dia=new Date(inicio.slice(0,10)+'T00:00:00Z');
 const minimo=local(new Date(agora.getTime()+Math.max(15,c.preparacaoRetiradaMinutos??0)*60000));
 const resultado:string[]=[];
 for(let i=0;i<7;i++){
  const data=new Date(dia.getTime()+i*86400000),prefixo=data.toISOString().slice(0,10);
  for(const p of c.horariosRetirada.filter(h=>h.dia===data.getUTCDay())){
   for(let m=Math.ceil(minutos(p.inicio)/15)*15;m+15<=minutos(p.fim);m+=15){
    const slot=prefixo+'T'+hora(m);
    if(slot>minimo)resultado.push(slot);
   }
  }
 }
 return [...new Set(resultado)].sort();
}
export function validarHorarioSolicitado(c:ConfigAgenda,horario:string,agora=new Date()){
 if(!horarioSolicitadoDto.safeParse(horario).success||!horariosSolicitaveis(c,agora).includes(horario))throw new BadRequestException('Horário de retirada indisponível. Escolha outro período.');
 return horario;
}
