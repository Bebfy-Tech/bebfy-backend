import {ConflictException} from '@nestjs/common';
import {z} from 'zod';
import {revisao,id} from './comercial.dto';
export const motivos=['CLIENTE_AUSENTE','ENDERECO_INCORRETO','RECUSA','ACESSO_IMPEDIDO','AVARIA','OUTRO'] as const;
export const tiposOcorrencia=['ATRASO','ENDERECO','AVARIA','DIVERGENCIA','CLIENTE','OUTRO'] as const;
const observacao=z.string().trim().max(500).nullable();
export const entregaDto=z.discriminatedUnion('statusEntrega',[
 z.object({revisao,statusEntrega:z.literal('ENTREGUE'),recebedor:z.string().trim().min(2).max(120),observacao}).strict(),
 z.object({revisao,statusEntrega:z.literal('FRUSTRADA'),motivo:z.enum(motivos),observacao:z.string().trim().min(3).max(500)}).strict()
]);
export const ocorrenciaDto=z.object({revisao,tipo:z.enum(tiposOcorrencia),descricao:z.string().trim().min(3).max(500)}).strict();
export const concluirRotaDto=z.object({revisao}).strict();
export const filtrosEntregas=z.object({pagina:z.coerce.number().int().min(1).max(100000).default(1),q:z.string().trim().max(120).default(''),status:z.enum(['EM_ROTA','CONCLUIDA']).optional(),motoristaId:id.optional(),veiculoId:id.optional(),clienteId:z.coerce.number().int().positive().optional()}).strict();
export type EntregaDto=z.infer<typeof entregaDto>;
export type OcorrenciaDto=z.infer<typeof ocorrenciaDto>;
export type FiltrosEntregas=z.infer<typeof filtrosEntregas>;
export function exigirParadaPendente(carga:string,parada:{vinculada:boolean;statusEntrega:string;revisao:number},rev:number){
 if(carga!=='EM_ROTA')throw new ConflictException('A carga não está em rota.');
 if(!parada.vinculada||parada.statusEntrega!=='PENDENTE')throw new ConflictException('Parada já tratada ou desvinculada.');
 if(parada.revisao!==rev)throw new ConflictException('Parada alterada. Atualize a consulta.');
}
export function exigirConclusao(carga:{status:string;revisao:number;paradas:{vinculada:boolean;statusEntrega:string}[]},rev:number){
 if(carga.status!=='EM_ROTA'||carga.revisao!==rev)throw new ConflictException('Rota encerrada ou alterada. Atualize a consulta.');
 if(!carga.paradas.length||carga.paradas.some(p=>!p.vinculada||!['ENTREGUE','FRUSTRADA'].includes(p.statusEntrega)))throw new ConflictException('Registre o resultado de todas as entregas antes de concluir.');
}
