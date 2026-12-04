import {BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException} from '@nestjs/common';
import {Prisma} from '@prisma/client';
import {z} from 'zod';
import {PrismaService} from '../core/prisma/prisma.service';
import {consultarModulos} from '../common/modulos/plano-modulos';
import {lockEmpresaDepositos} from '../saas/depositos-entitlement';
import {dataComercial,diaComercial} from '../atacado/precos-regras';
import * as R from './comodato-regras';
type Tx=Prisma.TransactionClient;
type Criar=z.output<typeof R.criarEquipamentoDto>;
type Editar=z.output<typeof R.editarEquipamentoDto>;
type Situacao=z.output<typeof R.situacaoEquipamentoDto>;
type Ceder=z.output<typeof R.cederDto>;
type Renovar=z.output<typeof R.renovarDto>;
type Encerrar=z.output<typeof R.encerrarContratoDto>;
type AbrirManutencao=z.output<typeof R.abrirManutencaoDto>;
type EncerrarManutencao=z.output<typeof R.encerrarManutencaoDto>;
const json=(v:unknown):Prisma.InputJsonValue=>JSON.parse(JSON.stringify(v));
const selectCliente={id:true,codigoCliente:true,nome:true,cpfCnpj:true,endereco:true,telefone:true,ativo:true} satisfies Prisma.ClienteSelect;
const selectBem={id:true,patrimonio:true,tipo:true,marca:true,modelo:true,numeroSerie:true,condicao:true,status:true,valorReferencia:true,revisao:true} satisfies Prisma.EquipamentoComodatoSelect;
const contratoInclude={cliente:{select:selectCliente},equipamento:{select:selectBem}} satisfies Prisma.ContratoComodatoInclude;
const manutencaoInclude={equipamento:{select:selectBem}} satisfies Prisma.ManutencaoComodatoInclude;
const limite=30;
@Injectable()
export class ComodatoService{
 constructor(private readonly db:PrismaService){}
 private async acesso(tx:Tx,e:number,a:string){
  const m=await consultarModulos(tx,e);
  if(!m.COMODATO_EQUIPAMENTOS)throw new ForbiddenException('Módulo de comodatos indisponível.');
  const f=await tx.funcionario.findFirst({where:{empresaId:e,id:a,ativo:true},select:{cargo:true}});
  if(!f||!['PROPRIETARIO','ADMINISTRADOR','GERENTE'].includes(f.cargo))throw new ForbiddenException('Acesso restrito aos gestores.');
 }
 private async ler<T>(e:number,a:string,fn:(tx:Tx)=>Promise<T>){
  return this.db.$transaction(async tx=>{await this.acesso(tx,e,a);return fn(tx)},{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead,timeout:20000});
 }
 private async gravar<T>(e:number,a:string,fn:(tx:Tx)=>Promise<T>){
  try{return await this.db.$transaction(async tx=>{
   await lockEmpresaDepositos(tx,e);await this.acesso(tx,e,a);return fn(tx);
  },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable,timeout:20000})}
  catch(err){
   if(err instanceof Prisma.PrismaClientKnownRequestError&&(['P2002','P2034'].includes(err.code)||(err.code==='P2010'&&['40001','40P01'].includes(String(err.meta?.code)))))throw new ConflictException('Cadastro duplicado ou registro alterado por outra operação. Atualize a consulta.');
   throw err;
  }
 }
 private async bem(tx:Tx,e:number,id:string){
  const x=await tx.equipamentoComodato.findFirst({where:{empresaId:e,id}});
  if(!x)throw new NotFoundException('Equipamento não encontrado.');
  return x;
 }
 private async contrato(tx:Tx,e:number,id:string){
  const x=await tx.contratoComodato.findFirst({where:{empresaId:e,id},include:contratoInclude});
  if(!x)throw new NotFoundException('Contrato não encontrado.');
  return x;
 }
 private async manutencao(tx:Tx,e:number,id:string){
  const x=await tx.manutencaoComodato.findFirst({where:{empresaId:e,id},include:manutencaoInclude});
  if(!x)throw new NotFoundException('Manutenção não encontrada.');
  return x;
 }
 private async vinculos(tx:Tx,e:number,id:string){
  const [contrato,manutencao]=await Promise.all([
   tx.contratoComodato.findFirst({where:{empresaId:e,equipamentoId:id,status:'ATIVO'},select:{id:true}}),
   tx.manutencaoComodato.findFirst({where:{empresaId:e,equipamentoId:id,status:'ABERTA'},select:{id:true}})
  ]);
  return {contrato,manutencao};
 }
 private async evento(tx:Tx,e:number,a:string,bem:string,tipo:string,dados:unknown,v:{contratoId?:string;manutencaoId?:string}={}){
  await tx.eventoComodato.create({data:{empresaId:e,equipamentoId:bem,atorId:a,tipo,dados:json(dados),...v}});
  await tx.logAuditoria.create({data:{empresaId:e,usuarioId:a,entidade:'EquipamentoComodato',entidadeId:bem,acao:'COMODATO_'+tipo,detalhes:JSON.stringify({ ...v,dados })}});
 }
 async listarEquipamentos(e:number,a:string,f:z.output<typeof R.filtrosEquipamentos>){
  return this.ler(e,a,async tx=>{
   const where:Prisma.EquipamentoComodatoWhereInput={empresaId:e,...(f.status?{status:f.status}:{}),...(f.q?{OR:[{patrimonio:{contains:f.q,mode:'insensitive'}},{tipo:{contains:f.q,mode:'insensitive'}},{marca:{contains:f.q,mode:'insensitive'}},{modelo:{contains:f.q,mode:'insensitive'}},{numeroSerie:{contains:f.q,mode:'insensitive'}},{contratos:{some:{status:'ATIVO',cliente:{nome:{contains:f.q,mode:'insensitive'}}}}}]}:{})};
   const [total,itens,grupos,vencidos]=await Promise.all([
    tx.equipamentoComodato.count({where}),
    tx.equipamentoComodato.findMany({where,orderBy:[{patrimonio:'asc'},{id:'asc'}],skip:(f.pagina-1)*limite,take:limite,include:{contratos:{where:{status:'ATIVO'},select:{id:true,cliente:{select:{id:true,nome:true}},vencimento:true}},manutencoes:{where:{status:'ABERTA'},select:{id:true,previsao:true}}}}),
    tx.equipamentoComodato.groupBy({by:['status'],where:{empresaId:e},_count:{_all:true}}),
    tx.contratoComodato.count({where:{empresaId:e,status:'ATIVO',vencimento:{lt:diaComercial()}}})
   ]);
   const indicadores=Object.fromEntries(R.statusEquipamento.options.map(s=>[s,grupos.find(g=>g.status===s)?._count._all??0]));
   return {total,pagina:f.pagina,limite,itens,indicadores:{...indicadores,vencidos},referenciaEm:new Date()};
  });
 }
 async detalheEquipamento(e:number,a:string,id:string,pagina=1){
  return this.ler(e,a,async tx=>{
   const equipamento=await this.bem(tx,e,id),where={empresaId:e,equipamentoId:id};
   const [total,itens,contrato,manutencao]=await Promise.all([
    tx.eventoComodato.count({where}),
    tx.eventoComodato.findMany({where,orderBy:[{criadoEm:'desc'},{id:'desc'}],skip:(pagina-1)*50,take:50}),
    tx.contratoComodato.findFirst({where:{...where,status:'ATIVO'},include:contratoInclude}),
    tx.manutencaoComodato.findFirst({where:{...where,status:'ABERTA'},include:manutencaoInclude})
   ]);
   return {equipamento,contrato,manutencao,historico:{total,pagina,limite:50,itens}};
  });
 }
 async clientes(e:number,a:string,q:string,pagina=1){
  return this.ler(e,a,async tx=>{
   const where:Prisma.ClienteWhereInput={empresaId:e,ativo:true,...(q?{OR:[{nome:{contains:q,mode:'insensitive'}},...(/^\d{1,10}$/.test(q)&&Number(q)<=2147483647?[{codigoCliente:Number(q)}]:[])]}:{})};
   const [total,itens]=await Promise.all([tx.cliente.count({where}),tx.cliente.findMany({where,select:selectCliente,orderBy:[{nome:'asc'},{id:'asc'}],skip:(pagina-1)*limite,take:limite})]);
   return {total,itens,pagina,limite};
  });
 }
 async criar(e:number,a:string,d:Criar){
  return this.gravar(e,a,async tx=>{
   const r=await tx.equipamentoComodato.create({data:{empresaId:e,...d,patrimonio:d.patrimonio!,status:R.situacaoAposInspecao(d.condicao),criadoPor:a}});
   await this.evento(tx,e,a,r.id,'CADASTRO',r);return r;
  });
 }
 async editar(e:number,a:string,id:string,d:Editar){
  return this.gravar(e,a,async tx=>{
   const anterior=await this.bem(tx,e,id),{revisao,...dados}=d;
   R.exigirRevisao(anterior,revisao);
   if(!['DISPONIVEL','INATIVO'].includes(anterior.status))throw new ConflictException('Edite apenas equipamentos disponíveis ou inativos.');
   const v=await this.vinculos(tx,e,id);if(v.contrato||v.manutencao)throw new ConflictException('Equipamento com vínculo operacional.');
   const r=await tx.equipamentoComodato.update({where:{id},data:{...dados,revisao:{increment:1}}});
   await this.evento(tx,e,a,id,'EDICAO',{anterior,atual:r});return r;
  });
 }
 async situacao(e:number,a:string,id:string,d:Situacao){
  return this.gravar(e,a,async tx=>{
   const anterior=await this.bem(tx,e,id);R.exigirRevisao(anterior,d.revisao);
   if(!['DISPONIVEL','INATIVO'].includes(anterior.status)||anterior.status===d.status)throw new ConflictException('Transição indisponível.');
   const v=await this.vinculos(tx,e,id);
   if(v.contrato||v.manutencao||d.status==='DISPONIVEL'&&!R.apto(anterior.condicao))throw new ConflictException('Equipamento não está apto à disponibilização.');
   const r=await tx.equipamentoComodato.update({where:{id},data:{status:d.status,revisao:{increment:1}}});
   await this.evento(tx,e,a,id,'SITUACAO',{anterior:anterior.status,atual:r.status,motivo:d.motivo});return r;
  });
 }
 async ceder(e:number,a:string,id:string,d:Ceder){
  return this.gravar(e,a,async tx=>{
   const b=await this.bem(tx,e,id),v=await this.vinculos(tx,e,id);R.validarCessao(b,d.revisao,!!v.contrato,!!v.manutencao);
   const datas=R.datasCessao(d.inicio,d.vencimento);
   const c=await tx.cliente.findFirst({where:{empresaId:e,id:d.clienteId,ativo:true},select:selectCliente});
   if(!c)throw new NotFoundException('Cliente ativo não encontrado.');
   const empresa=await tx.empresa.findUniqueOrThrow({where:{id:e},select:{nomeFantasia:true,razaoSocial:true,cnpj:true}});
   const r=await tx.contratoComodato.create({data:{empresaId:e,equipamentoId:id,clienteId:c.id,...datas,enderecoInstalacao:d.enderecoInstalacao,recebedor:d.recebedor,observacao:d.observacao,condicaoEntrega:b.condicao,criadoPor:a,snapshotEntrega:json({empresa,cliente:c,equipamento:b,inicio:datas.inicio,vencimento:datas.vencimento,enderecoInstalacao:d.enderecoInstalacao,recebedor:d.recebedor,observacao:d.observacao})}});
   await tx.equipamentoComodato.update({where:{id},data:{status:'CEDIDO',revisao:{increment:1}}});
   await this.evento(tx,e,a,id,'CESSAO',{contrato:r.id,clienteId:c.id,inicio:r.inicio,vencimento:r.vencimento},{contratoId:r.id});return r;
  });
 }
 async listarContratos(e:number,a:string,f:z.output<typeof R.filtrosContratos>){
  return this.ler(e,a,async tx=>{
   const hoje=diaComercial();
   const where:Prisma.ContratoComodatoWhereInput={empresaId:e,...(f.status==='VENCIDO'?{status:'ATIVO',vencimento:{lt:hoje}}:f.status?{status:f.status}:{}),...(f.clienteId?{clienteId:f.clienteId}:{}),...(f.q?{OR:[{cliente:{nome:{contains:f.q,mode:'insensitive'}}},{equipamento:{patrimonio:{contains:f.q,mode:'insensitive'}}},{equipamento:{tipo:{contains:f.q,mode:'insensitive'}}}]}:{})};
   const [total,registros]=await Promise.all([tx.contratoComodato.count({where}),tx.contratoComodato.findMany({where,include:contratoInclude,orderBy:[{criadoEm:'desc'},{id:'desc'}],skip:(f.pagina-1)*limite,take:limite})]);
   return {total,pagina:f.pagina,limite,itens:registros.map(r=>({...r,vencido:r.status==='ATIVO'&&!!r.vencimento&&r.vencimento<hoje}))};
  });
 }
 async detalheContrato(e:number,a:string,id:string){return this.ler(e,a,tx=>this.contrato(tx,e,id))}
 async renovar(e:number,a:string,id:string,d:Renovar){
  return this.gravar(e,a,async tx=>{
   const c=await this.contrato(tx,e,id);R.exigirRevisao(c,d.revisao);
   if(c.status!=='ATIVO'||c.equipamento.status!=='CEDIDO')throw new ConflictException('Contrato não está ativo.');
   const vencimento=R.novoVencimento(c.inicio,c.vencimento,d.vencimento);
   const r=await tx.contratoComodato.update({where:{id},data:{vencimento,revisao:{increment:1}}});
   await this.evento(tx,e,a,c.equipamentoId,'RENOVACAO',{anterior:c.vencimento,atual:vencimento,motivo:d.motivo},{contratoId:id});return r;
  });
 }
 async encerrarContrato(e:number,a:string,id:string,d:Encerrar){
  return this.gravar(e,a,async tx=>{
   const c=await this.contrato(tx,e,id);R.exigirRevisao(c,d.revisao);
   if(c.status!=='ATIVO'||c.equipamento.status!=='CEDIDO')throw new ConflictException('Contrato não está ativo.');
   const v=await this.vinculos(tx,e,c.equipamentoId);if(v.contrato?.id!==id||v.manutencao)throw new ConflictException('Vínculo operacional inconsistente.');
   const agora=new Date(),condicao=d.tipo==='DEVOLVIDO'?d.condicao:null;
   const statusBem=d.tipo==='PERDIDO'?'PERDIDO':R.situacaoAposInspecao(d.condicao);
   const r=await tx.contratoComodato.update({where:{id},data:{status:d.tipo,devolvidoEm:agora,devolvidoPor:a,condicaoDevolucao:condicao,motivoEncerramento:d.motivo,snapshotEncerramento:json({equipamento:c.equipamento,cliente:c.cliente,inicio:c.inicio,vencimento:c.vencimento,encerradoEm:agora,condicao,motivo:d.motivo,tipo:d.tipo,atorId:a}),revisao:{increment:1}}});
   await tx.equipamentoComodato.update({where:{id:c.equipamentoId},data:{status:statusBem,...(condicao?{condicao}:{}),revisao:{increment:1}}});
   await this.evento(tx,e,a,c.equipamentoId,d.tipo==='PERDIDO'?'PERDA':'DEVOLUCAO',{motivo:d.motivo,condicao,statusBem},{contratoId:id});return r;
  });
 }
 async abrirManutencao(e:number,a:string,id:string,d:AbrirManutencao){
  return this.gravar(e,a,async tx=>{
   const b=await this.bem(tx,e,id),v=await this.vinculos(tx,e,id);R.validarManutencao(b,d.revisao,!!v.manutencao,!!v.contrato);
   const previsao=d.previsao?dataComercial(d.previsao):null;
   if(previsao&&previsao<diaComercial())throw new BadRequestException('Previsão anterior à data comercial.');
   const r=await tx.manutencaoComodato.create({data:{empresaId:e,equipamentoId:id,tipo:d.tipo,descricao:d.descricao,prestador:d.prestador,previsao,criadoPor:a}});
   await tx.equipamentoComodato.update({where:{id},data:{status:'MANUTENCAO',revisao:{increment:1}}});
   await this.evento(tx,e,a,id,'MANUTENCAO_ABERTA',{anterior:b.status,manutencao:r},{manutencaoId:r.id});return r;
  });
 }
 async listarManutencoes(e:number,a:string,f:z.output<typeof R.filtrosManutencoes>){
  return this.ler(e,a,async tx=>{
   const hoje=diaComercial();
   const where:Prisma.ManutencaoComodatoWhereInput={empresaId:e,...(f.status==='ATRASADA'?{status:'ABERTA',previsao:{lt:hoje}}:f.status?{status:f.status}:{}),...(f.q?{OR:[{equipamento:{patrimonio:{contains:f.q,mode:'insensitive'}}},{equipamento:{tipo:{contains:f.q,mode:'insensitive'}}},{prestador:{contains:f.q,mode:'insensitive'}}]}:{})};
   const [total,registros]=await Promise.all([tx.manutencaoComodato.count({where}),tx.manutencaoComodato.findMany({where,include:manutencaoInclude,orderBy:[{criadoEm:'desc'},{id:'desc'}],skip:(f.pagina-1)*limite,take:limite})]);
   return {total,pagina:f.pagina,limite,itens:registros.map(r=>({...r,atrasada:r.status==='ABERTA'&&!!r.previsao&&r.previsao<hoje}))};
  });
 }
 async detalheManutencao(e:number,a:string,id:string){return this.ler(e,a,tx=>this.manutencao(tx,e,id))}
 async encerrarManutencao(e:number,a:string,id:string,d:EncerrarManutencao){
  return this.gravar(e,a,async tx=>{
   const m=await this.manutencao(tx,e,id);R.exigirRevisao(m,d.revisao);
   const v=await this.vinculos(tx,e,m.equipamentoId);
   if(m.status!=='ABERTA'||m.equipamento.status!=='MANUTENCAO'||v.manutencao?.id!==id||v.contrato)throw new ConflictException('Manutenção não está aberta ou vínculo inconsistente.');
   // Cancellation does not certify fitness. A manager can reactivate an already apt asset.
   const condicao=d.tipo==='CONCLUIDA'?d.condicao:null;
   const statusBem=d.tipo==='CONCLUIDA'?R.situacaoAposInspecao(d.condicao):'INATIVO';
   const r=await tx.manutencaoComodato.update({where:{id},data:{status:d.tipo,resultado:d.resultado,condicaoFinal:condicao,custoInformado:d.tipo==='CONCLUIDA'?d.custoInformado:null,encerradoPor:a,encerradoEm:new Date(),revisao:{increment:1}}});
   await tx.equipamentoComodato.update({where:{id:m.equipamentoId},data:{status:statusBem,...(condicao?{condicao}:{}),revisao:{increment:1}}});
   await this.evento(tx,e,a,m.equipamentoId,'MANUTENCAO_'+d.tipo,{resultado:d.resultado,condicao,statusBem,custoInformado:r.custoInformado},{manutencaoId:id});return r;
  });
 }
}
