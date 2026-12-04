import {BadRequestException,ConflictException,Injectable,NotFoundException} from '@nestjs/common';
import {Prisma} from '@prisma/client';
import {z} from 'zod';
import {PrismaService} from '../../core/prisma/prisma.service';
import {apurarPosseRetornaveis} from './retornaveis-regras';
import type {FaixaRetorno,MovimentoRetornavel} from './retornaveis-regras';
export const filtrosRetornaveis=z.object({
 pagina:z.coerce.number().int().min(1).max(100000).default(1),
 q:z.string().trim().max(120).default(''),
 tipo:z.union([z.literal('LEGADO'),z.coerce.number().int().positive().max(2147483647)]).optional(),
 faixa:z.enum(['semData','ate30','de31a60','de61a90','acima90']).optional(),
 situacao:z.enum(['ATIVOS','INATIVOS','TODOS']).default('TODOS'),
 inconsistentes:z.enum(['SIM','NAO','TODOS']).default('TODOS')
}).strict();
type Filtros=z.infer<typeof filtrosRetornaveis>;
type Tx=Prisma.TransactionClient;
const clienteSelect={id:true,nome:true,codigoCliente:true,ativo:true,telefone:true,cascosEmPosse:true} satisfies Prisma.ClienteSelect;
type Cliente=Prisma.ClienteGetPayload<{select:typeof clienteSelect}>;
const movSelect={id:true,clienteId:true,tipoVasilhameId:true,quantidade:true,origem:true,criadoEm:true} satisfies Prisma.MovimentacaoCascoSelect;
const vazio=():FaixaRetorno=>({semData:0,ate30:0,de31a60:0,de61a90:0,acima90:0});
const keys=Object.keys(vazio()) as (keyof FaixaRetorno)[];
const MAX_CLIENTES=2000,MAX_MOVIMENTOS=100000;
@Injectable()
export class RetornaveisGerencialService{
 constructor(private readonly db:PrismaService){}
 private apurar(c:Cliente,movimentos:MovimentoRetornavel[],tipos:Map<number,string>,agora:Date){
  try{
   const r=apurarPosseRetornaveis(c.cascosEmPosse,movimentos,agora);
   if(r.tipos.some(t=>!tipos.has(t.tipoVasilhameId)))throw new BadRequestException('Tipo de vasilhame não pertence à empresa.');
   return {cliente:c,resultado:{...r,tipos:r.tipos.map(t=>({...t,nome:tipos.get(t.tipoVasilhameId)!}))},inconsistencia:null};
  }catch(e){
   if(!(e instanceof BadRequestException))throw e;
   return {cliente:c,resultado:null,inconsistencia:e.message};
  }
 }
 private async referencias(tx:Tx,e:number){
  return new Map((await tx.tipoVasilhame.findMany({where:{empresaId:e},select:{id:true,nome:true},orderBy:{id:'asc'}})).map(t=>[t.id,t.nome]));
 }
 async posse(e:number,id:string){
  return this.db.$transaction(async tx=>{
   const c=await tx.cliente.findFirst({where:{empresaId:e,id},select:clienteSelect});
   if(!c)throw new NotFoundException('Cliente não encontrado.');
   const tipos=await this.referencias(tx,e);
   const movimentos=await tx.movimentacaoCasco.findMany({where:{empresaId:e,clienteId:id},select:movSelect,orderBy:[{criadoEm:'asc'},{id:'asc'}],take:MAX_MOVIMENTOS+1});
   if(movimentos.length>MAX_MOVIMENTOS)throw new ConflictException('Histórico superior ao limite de consulta. Solicite revisão administrativa.');
   const agora=new Date();
   return {...this.apurar(c,movimentos,tipos,agora),referenciaEm:agora};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead,timeout:20000});
 }
 async painel(e:number,f:Filtros){
  return this.db.$transaction(async tx=>{
   const tipos=await this.referencias(tx,e);
   if(typeof f.tipo==='number'&&!tipos.has(f.tipo))throw new NotFoundException('Tipo de vasilhame não encontrado.');
   // Include zero-position clients with a ledger so discrepancies remain visible.
   const where:Prisma.ClienteWhereInput={empresaId:e,...(f.situacao==='TODOS'?{}:{ativo:f.situacao==='ATIVOS'}),AND:[{OR:[{cascosEmPosse:{not:0}},{movimentacoesCasco:{some:{empresaId:e}}}]},...(f.q?[{OR:[{nome:{contains:f.q,mode:'insensitive' as const}},...(/^\d{1,10}$/.test(f.q)&&Number(f.q)<=2147483647?[{codigoCliente:Number(f.q)}]:[])]}]:[])]};
   const clientes=await tx.cliente.findMany({where,select:clienteSelect,orderBy:[{nome:'asc'},{id:'asc'}],take:MAX_CLIENTES+1});
   if(clientes.length>MAX_CLIENTES)throw new ConflictException('Consulta ampla demais. Refine pelo nome ou código do cliente.');
   const movimentos=await tx.movimentacaoCasco.findMany({where:{empresaId:e,clienteId:{in:clientes.map(c=>c.id)}},select:movSelect,orderBy:[{criadoEm:'asc'},{id:'asc'}],take:MAX_MOVIMENTOS+1});
   if(movimentos.length>MAX_MOVIMENTOS)throw new ConflictException('Histórico amplo demais. Refine pelo nome ou código do cliente.');
   const agrupados=new Map<string,MovimentoRetornavel[]>();
   for(const m of movimentos){const grupo=agrupados.get(m.clienteId)??[];grupo.push(m);agrupados.set(m.clienteId,grupo)}
   const agora=new Date(),faixas=vazio();
   let unidades=0,inconsistentes=0,clientesComPosse=0;
   const itens=clientes.flatMap<ReturnType<RetornaveisGerencialService['apurar']>&{quantidadeFiltrada:number|null;faixasFiltradas:FaixaRetorno|null}>(c=>{
    const linha=this.apurar(c,agrupados.get(c.id)??[],tipos,agora);
    if(linha.inconsistencia){
     if(f.inconsistentes==='NAO'||f.tipo!==undefined||f.faixa)return [];
     inconsistentes++;return [{...linha,quantidadeFiltrada:null,faixasFiltradas:null}];
    }
    if(f.inconsistentes==='SIM'||!linha.resultado)return [];
    const r=linha.resultado;
    const base=f.tipo==='LEGADO'?{...vazio(),semData:r.legado}:typeof f.tipo==='number'?r.tipos.find(t=>t.tipoVasilhameId===f.tipo)?.faixas??vazio():r.faixas;
    const selecionadas=f.faixa?{...vazio(),[f.faixa]:base[f.faixa]}:base;
    const quantidade=keys.reduce((s,k)=>s+selecionadas[k],0);
    if(!quantidade)return [];
    clientesComPosse++;unidades+=quantidade;for(const k of keys)faixas[k]+=selecionadas[k];
    return [{...linha,quantidadeFiltrada:quantidade,faixasFiltradas:selecionadas}];
   });
   return {pagina:f.pagina,limite:30,total:itens.length,itens:itens.slice((f.pagina-1)*30,f.pagina*30),indicadores:{clientesComPosse,unidades,inconsistentes,faixas},referenciaEm:agora,metodo:'FIFO_ANALITICO',limitesConsulta:{clientes:MAX_CLIENTES,movimentos:MAX_MOVIMENTOS},tipos:[...tipos].map(([id,nome])=>({id,nome}))};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead,timeout:20000});
 }
}
