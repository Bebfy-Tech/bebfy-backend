import {z} from 'zod';
import {id,revisao,percentual} from './comercial.dto';
const item=z.object({produtoId:z.number().int().positive().max(2147483647),embalagemId:id.nullable(),quantidade:z.number().int().positive().max(1000000),descontoPercentual:percentual}).strict();
export const orcamentoDto=z.object({perfilId:id,enderecoId:id.nullable().optional(),validadeAte:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),itens:z.array(item).min(1).max(100),observacao:z.string().trim().max(1000).nullable(),pagamento:z.enum(['AVISTA','PRAZO'])}).strict();
export const motivoDto=z.object({revisao,motivo:z.string().trim().min(3).max(500)}).strict();
export const conversaoDto=z.object({revisao}).strict();
export type OrcamentoDto=z.infer<typeof orcamentoDto>;
