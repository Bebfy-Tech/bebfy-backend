import {BadRequestException,ConflictException} from '@nestjs/common';
import {z} from 'zod';
import {dataComercial,diaComercial} from '../atacado/precos-regras';

export const idComodato=z.string().uuid();
const rev=z.number().int().min(0).max(2147483646);
const motivo=z.string().trim().min(3).max(500);
const data=z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const texto=(max:number)=>z.string().trim().min(1).max(max).nullable();
const codigo=(max:number)=>z.string().trim().min(1).max(max).transform(s=>s.toUpperCase());
const dinheiro=z.union([z.string().regex(/^\d{1,12}(\.\d{1,2})?$/),z.number().finite().nonnegative().max(999999999999).refine(v=>Math.abs(v*100-Math.round(v*100))<0.001)]).nullable();
export const condicao=z.enum(['NOVO','BOM','REGULAR','AVARIADO','INUTILIZAVEL']);
export const statusEquipamento=z.enum(['DISPONIVEL','CEDIDO','MANUTENCAO','INATIVO','PERDIDO']);
const ficha=z.object({
 patrimonio:codigo(60),tipo:z.string().trim().min(2).max(80),marca:texto(80),modelo:texto(100),numeroSerie:codigo(100).nullable(),
 descricao:texto(500),valorReferencia:dinheiro,condicao
}).strict();
export const criarEquipamentoDto=ficha;
export const editarEquipamentoDto=ficha.omit({condicao:true}).extend({revisao:rev}).strict();
export const situacaoEquipamentoDto=z.object({revisao:rev,status:z.enum(['DISPONIVEL','INATIVO']),motivo}).strict();
export const cederDto=z.object({revisao:rev,clienteId:idComodato,inicio:data,vencimento:data.nullable(),enderecoInstalacao:z.string().trim().min(3).max(500),recebedor:z.string().trim().min(2).max(150),observacao:texto(500)}).strict();
export const renovarDto=z.object({revisao:rev,vencimento:data,motivo}).strict();
export const encerrarContratoDto=z.discriminatedUnion('tipo',[
 z.object({tipo:z.literal('DEVOLVIDO'),revisao:rev,condicao,motivo}).strict(),
 z.object({tipo:z.literal('PERDIDO'),revisao:rev,motivo}).strict()
]);
export const abrirManutencaoDto=z.object({revisao:rev,tipo:z.enum(['PREVENTIVA','CORRETIVA']),descricao:motivo,prestador:texto(150),previsao:data.nullable()}).strict();
export const encerrarManutencaoDto=z.discriminatedUnion('tipo',[
 z.object({tipo:z.literal('CONCLUIDA'),revisao:rev,condicao,custoInformado:dinheiro,resultado:motivo}).strict(),
 z.object({tipo:z.literal('CANCELADA'),revisao:rev,resultado:motivo}).strict()
]);
export const filtrosEquipamentos=z.object({pagina:z.coerce.number().int().min(1).max(100000).default(1),q:z.string().trim().max(120).default(''),status:statusEquipamento.optional()}).strict();
export const filtrosContratos=z.object({pagina:z.coerce.number().int().min(1).max(100000).default(1),q:z.string().trim().max(120).default(''),status:z.enum(['ATIVO','VENCIDO','DEVOLVIDO','PERDIDO']).optional(),clienteId:idComodato.optional()}).strict();
export const filtrosManutencoes=z.object({pagina:z.coerce.number().int().min(1).max(100000).default(1),q:z.string().trim().max(120).default(''),status:z.enum(['ABERTA','ATRASADA','CONCLUIDA','CANCELADA']).optional()}).strict();
export const paginaComodato=z.object({pagina:z.coerce.number().int().min(1).max(100000).default(1)}).strict();
export type Condicao=z.infer<typeof condicao>;
export const apto=(c:string)=>['NOVO','BOM','REGULAR'].includes(c);
export function exigirRevisao(r:{revisao:number},revisao:number){if(r.revisao!==revisao)throw new ConflictException('Registro alterado. Atualize a consulta.');}
export function validarCessao(e:{status:string;condicao:string;revisao:number},revisao:number,contratoAtivo:boolean,manutencaoAberta:boolean){
 exigirRevisao(e,revisao);
 if(e.status!=='DISPONIVEL'||!apto(e.condicao)||contratoAtivo||manutencaoAberta)throw new ConflictException('Equipamento indisponível para cessão.');
}
export function datasCessao(inicio:string,vencimento:string|null,hoje=diaComercial()){
 const i=dataComercial(inicio),v=vencimento?dataComercial(vencimento):null;
 if(i>hoje)throw new BadRequestException('A entrega efetiva não pode estar no futuro.');
 if(v&&(v<i||v<hoje))throw new BadRequestException('Vencimento anterior à entrega ou à data atual.');
 return {inicio:i,vencimento:v};
}
export function novoVencimento(inicio:Date,anterior:Date|null,novo:string,hoje=diaComercial()){
 const d=dataComercial(novo);
 if(d<inicio||d<hoje||anterior&&d<=anterior)throw new BadRequestException('Informe vencimento posterior ao atual, sem retroagir.');
 return d;
}
export function validarManutencao(e:{status:string;revisao:number},revisao:number,aberta:boolean,contratoAtivo:boolean){
 exigirRevisao(e,revisao);
 // Maintenance is performed after physical return; no ambiguous custody.
 if(!['DISPONIVEL','INATIVO'].includes(e.status)||aberta||contratoAtivo)throw new ConflictException('Devolva o equipamento antes de iniciar a manutenção.');
}
export function situacaoAposInspecao(c:Condicao){return apto(c)?'DISPONIVEL':'INATIVO';}
