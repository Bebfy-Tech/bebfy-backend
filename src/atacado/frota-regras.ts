import {z} from 'zod';
import {id,revisao} from './comercial.dto';
import {diaComercial,dataComercial} from './precos-regras';
export const categorias=['B','C','D','E','AB','AC','AD','AE'] as const;
export const tipos=['UTILITARIO','VAN','CAMINHAO','CARRETA','OUTRO'] as const;
export const situacoes=['DISPONIVEL','MANUTENCAO','INATIVO'] as const;
const dia=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(s=>{try{return dataComercial(s).toISOString().slice(0,10)===s}catch{return false}});
const obs=z.string().trim().max(500).nullable();
export const motoristaDto=z.object({funcionarioId:id,categoriaCnh:z.enum(categorias),validadeCnh:dia,disponivel:z.boolean(),ativo:z.boolean(),observacao:obs}).strict();
export const veiculoDto=z.object({placa:z.string().trim().toUpperCase().transform(s=>s.replace(/-/g,'')).pipe(z.string().regex(/^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/)),descricao:z.string().trim().min(2).max(120),tipo:z.enum(tipos),capacidadeKg:z.number().int().min(1).max(1000000),capacidadeLitros:z.number().int().min(1).max(10000000).nullable(),categoriaCnh:z.enum(['B','C','D','E']),licenciamentoAte:dia,situacao:z.enum(situacoes),motoristaId:id.nullable(),observacao:obs}).strict();
export const motoristaEdicao=motoristaDto.extend({revisao}).strict();
export const veiculoEdicao=veiculoDto.extend({revisao}).strict();
export type MotoristaDto=z.infer<typeof motoristaDto>;
export type VeiculoDto=z.infer<typeof veiculoDto>;
// Operational screening, not a legal determination of authorization to drive.
export function habilitacaoCompativel(cnh:string,exigida:string){
 const ordem=['B','C','D','E'],c=cnh.replace(/^A/,'');
 return ordem.includes(c)&&ordem.includes(exigida)&&ordem.indexOf(c)>=ordem.indexOf(exigida);
}
export function motivoMotorista(m:{ativo:boolean;disponivel:boolean;validadeCnh:Date;funcionario:{ativo:boolean;cargo:string}},hoje=diaComercial()){
 if(!m.ativo||!m.funcionario.ativo||m.funcionario.cargo!=='ENTREGADOR')return 'Motorista inativo ou sem cargo de entregador';
 if(!m.disponivel)return 'Motorista indisponível';
 if(m.validadeCnh<hoje)return 'CNH vencida';
 return null;
}
export function motivosVeiculo(v:{situacao:string;licenciamentoAte:Date;categoriaCnh:string;motorista?:({categoriaCnh:string;ativo:boolean;disponivel:boolean;validadeCnh:Date;funcionario:{ativo:boolean;cargo:string}})|null},hoje=diaComercial()){
 const motivos:string[]=[];
 if(v.situacao!=='DISPONIVEL')motivos.push(v.situacao==='MANUTENCAO'?'Em manutenção':'Veículo inativo');
 if(v.licenciamentoAte<hoje)motivos.push('Licenciamento vencido');
 if(!v.motorista)motivos.push('Sem motorista vinculado');
 else{const m=motivoMotorista(v.motorista,hoje);if(m)motivos.push(m);if(!habilitacaoCompativel(v.motorista.categoriaCnh,v.categoriaCnh))motivos.push('Categoria de CNH incompatível');}
 return motivos;
}
export function diasAte(data:Date,hoje=diaComercial()){return Math.round((data.getTime()-hoje.getTime())/86400000);}
