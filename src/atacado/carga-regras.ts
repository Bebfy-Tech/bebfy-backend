import {BadRequestException,ConflictException} from '@nestjs/common';
import {z} from 'zod';
import {id,revisao} from './comercial.dto';
import {dataComercial,diaComercial} from './precos-regras';
import {motivosVeiculo} from './frota-regras';
const dia=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(s=>{try{dataComercial(s);return true}catch{return false}});
const parada=z.object({pedidoId:id,pesoGramas:z.number().int().min(1).max(1000000000),volumeLitros:z.number().int().min(1).max(10000000).nullable()}).strict();
export const cargaDto=z.object({depositoId:id,veiculoId:id,motoristaId:id,descricao:z.string().trim().min(2).max(120),dataProgramada:dia,observacao:z.string().trim().max(500).nullable(),paradas:z.array(parada).min(1).max(100)}).strict();
export const cargaEdicaoDto=cargaDto.extend({revisao}).strict();
export const iniciarCargaDto=z.object({revisao}).strict();
export const cancelarCargaDto=z.object({revisao,motivo:z.string().trim().min(3).max(500)}).strict();
export type CargaDto=z.infer<typeof cargaDto>;
export const ATIVAS=['PLANEJADA','EM_ROTA'];
export function totalizarCarga(paradas:{pedidoId:string;pesoGramas:number;volumeLitros?:number|null}[],capacidadeKg:number,capacidadeLitros:number|null){
 if(!paradas.length||paradas.length>100)throw new BadRequestException('Informe de 1 a 100 pedidos.');
 if(new Set(paradas.map(p=>p.pedidoId)).size!==paradas.length)throw new BadRequestException('Não repita pedidos na carga.');
 let pesoGramas=0,volume=0,completo=true;
 for(const p of paradas){
  if(!Number.isInteger(p.pesoGramas)||p.pesoGramas<1||p.pesoGramas>1000000000)throw new BadRequestException('Informe o peso bruto de cada pedido.');
  pesoGramas+=p.pesoGramas;
  if(p.volumeLitros==null){completo=false;continue;}
  if(!Number.isInteger(p.volumeLitros)||p.volumeLitros<1||p.volumeLitros>10000000)throw new BadRequestException('Volume inválido.');
  volume+=p.volumeLitros;
 }
 if(pesoGramas>1000000000||pesoGramas>capacidadeKg*1000)throw new BadRequestException('Peso bruto excede a capacidade do veículo.');
 if(capacidadeLitros!=null&&!completo)throw new BadRequestException('Informe o volume de todos os pedidos para este veículo.');
 if(volume>10000000||(capacidadeLitros!=null&&volume>capacidadeLitros))throw new BadRequestException('Volume excede a capacidade do veículo.');
 return {pesoGramas,volumeLitros:completo?volume:null};
}
type MotoristaCarga={categoriaCnh:string;ativo:boolean;disponivel:boolean;validadeCnh:Date;funcionario:{ativo:boolean;cargo:string}};
type VeiculoCarga={situacao:string;licenciamentoAte:Date;categoriaCnh:string;capacidadeKg:number;capacidadeLitros:number|null};
export function validarFrotaCarga(v:VeiculoCarga,m:MotoristaCarga,data:Date,hoje=diaComercial()){
 if(data<hoje)throw new BadRequestException('Data programada não pode estar no passado.');
 const motivos=motivosVeiculo({...v,motorista:m},data);
 if(motivos.length)throw new ConflictException('Frota indisponível: '+motivos.join('; ')+'.');
}
export function validarTransicaoCarga(status:string,acao:'EDITAR'|'INICIAR'|'CANCELAR'){
 if(status!=='PLANEJADA')throw new ConflictException('Somente cargas planejadas permitem '+acao.toLowerCase()+'.');
}
