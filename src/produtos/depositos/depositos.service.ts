import {BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException} from '@nestjs/common';
import {Prisma} from '@prisma/client';
import {PrismaService} from '../../core/prisma/prisma.service';
import {travarProduto,planejarBaixaLivre} from '../lotes/rastreabilidade';
import {AcessoDepositoDto,AcaoTransferenciaDto,CriarTransferenciaDto,DepositoDto} from './depositos.dto';
type Tx=Prisma.TransactionClient;
export type AtorDeposito={id:string;funcionarioId:string;cargo:string};
const gestores=['PROPRIETARIO','ADMINISTRADOR','GERENTE'];
const gestor=(a:AtorDeposito)=>gestores.includes(a.cargo);
const json=(x:unknown)=>JSON.parse(JSON.stringify(x)) as Prisma.InputJsonValue;
const include={origem:{select:{id:true,nome:true,codigo:true}},destino:{select:{id:true,nome:true,codigo:true}},itens:{include:{produto:{select:{id:true,nome:true,codigoBarras:true}}},orderBy:{produtoId:'asc' as const}}} satisfies Prisma.TransferenciaDepositoInclude;
const pag=(p?:string)=>{const n=Number(p??1);if(!Number.isInteger(n)||n<1||n>100000)throw new BadRequestException('Página inválida.');return n};
const key=(empresaId:number,depositoId:string,produtoId:number)=>({empresaId_depositoId_produtoId:{empresaId,depositoId,produtoId}});
@Injectable()
export class DepositosService{
 constructor(private readonly db:PrismaService){}
 private gerenciar(a:AtorDeposito){if(!gestor(a))throw new ForbiddenException('Gerenciamento restrito ao responsável da empresa.')}
 private async tx<T>(fn:(tx:Tx)=>Promise<T>){try{return await this.db.$transaction(fn,{isolationLevel:Prisma.TransactionIsolationLevel.Serializable,timeout:30000})}catch(e){if(e instanceof Prisma.PrismaClientKnownRequestError&&['P2002','P2034','P2004'].includes(e.code))throw new ConflictException('Operação conflitante ou saldo indisponível. Atualize a consulta.');throw e}}
 private async dep(tx:Tx,e:number,id:string,ativo=true){const d=await tx.deposito.findFirst({where:{empresaId:e,id,...(ativo?{ativo:true}:{})}});if(!d)throw new NotFoundException('Depósito não encontrado ou inativo.');return d}
 private async lockDep(tx:Tx,e:number,ids:string[]){for(const id of [...new Set(ids)].sort())await tx.$queryRaw`SELECT "id" FROM "Deposito" WHERE "empresaId"=${e} AND "id"=${id} FOR UPDATE`}
 private async permitir(tx:Tx,e:number,id:string,a:AtorDeposito,p:string){if(gestor(a))return;const acesso=await tx.acessoDeposito.findUnique({where:{empresaId_depositoId_funcionarioId:{empresaId:e,depositoId:id,funcionarioId:a.funcionarioId}}});if(!acesso?.permissoes.includes(p))throw new ForbiddenException('Sem permissão '+p+' neste depósito.')}
 private visiveis(a:AtorDeposito):Prisma.DepositoWhereInput{return gestor(a)?{}:{acessos:{some:{funcionarioId:a.funcionarioId,permissoes:{has:'CONSULTAR'}}}}}
 async listar(e:number,a:AtorDeposito){const ds=await this.db.deposito.findMany({where:{empresaId:e,...this.visiveis(a)},orderBy:[{principal:'desc'},{nome:'asc'}],include:{_count:{select:{saldos:true}}}});const sums=await this.db.saldoDeposito.groupBy({by:['depositoId'],where:{empresaId:e,depositoId:{in:ds.map(d=>d.id)}},_sum:{quantidade:true,reservada:true,avariada:true,quarentena:true}});return ds.map(d=>({...d,quantidade:sums.find(s=>s.depositoId===d.id)?._sum.quantidade??0,reservada:sums.find(s=>s.depositoId===d.id)?._sum.reservada??0,avariada:sums.find(s=>s.depositoId===d.id)?._sum.avariada??0,quarentena:sums.find(s=>s.depositoId===d.id)?._sum.quarentena??0}))}
 async salvar(e:number,a:AtorDeposito,d:DepositoDto,id?:string){this.gerenciar(a);return this.tx(async tx=>{
  if(!d.nome.trim())throw new BadRequestException('Informe o nome.');
  let old=null;if(id){await this.lockDep(tx,e,[id]);old=await this.dep(tx,e,id,false);if(!d.ativo&&(old.principal||await tx.caixa.count({where:{empresaId:e,depositoId:id,status:'ABERTO'}})||await tx.inventarioEstoque.count({where:{empresaId:e,depositoId:id,status:'ABERTO'}})||await tx.saldoDeposito.count({where:{empresaId:e,depositoId:id,quantidade:{gt:0}}})||await tx.transferenciaDeposito.count({where:{empresaId:e,status:{notIn:['RECEBIDA','CANCELADA']},OR:[{origemId:id},{destinoId:id}]}})))throw new ConflictException('Depósito principal, com estoque ou transferências abertas não pode ser inativado.')}
  const dados={codigo:d.codigo.toUpperCase(),nome:d.nome.trim(),endereco:d.endereco||null,responsavel:d.responsavel||null,ativo:d.ativo,permiteVenda:d.permiteVenda,permiteCompra:d.permiteCompra};
  const novo=id?await tx.deposito.update({where:{id},data:dados}):await tx.deposito.create({data:{empresaId:e,...dados}});
  await tx.logAuditoria.create({data:{empresaId:e,usuarioId:a.id,acao:id?'EDITAR_DEPOSITO':'CADASTRAR_DEPOSITO',entidade:'Deposito',entidadeId:novo.id}});return novo;
 })}
 async acessos(e:number,a:AtorDeposito,id:string){this.gerenciar(a);await this.dep(this.db,e,id,false);return this.db.acessoDeposito.findMany({where:{empresaId:e,depositoId:id},include:{funcionario:{select:{id:true,nome:true,codigo:true,ativo:true}}}})}
 async acesso(e:number,a:AtorDeposito,id:string,funcionarioId:string,d:AcessoDepositoDto){this.gerenciar(a);return this.tx(async tx=>{await this.lockDep(tx,e,[id]);await this.dep(tx,e,id,false);const f=await tx.funcionario.findFirst({where:{empresaId:e,id:funcionarioId,ativo:true}});if(!f)throw new NotFoundException('Funcionário indisponível.');if(d.permissoes.length&&!d.permissoes.includes('CONSULTAR'))throw new BadRequestException('Acesso operacional requer consulta.');const where={empresaId_depositoId_funcionarioId:{empresaId:e,depositoId:id,funcionarioId}};if(!d.permissoes.length)await tx.acessoDeposito.deleteMany({where:{empresaId:e,depositoId:id,funcionarioId}});else await tx.acessoDeposito.upsert({where,create:{empresaId:e,depositoId:id,funcionarioId,permissoes:d.permissoes},update:{permissoes:d.permissoes}});await tx.logAuditoria.create({data:{empresaId:e,usuarioId:a.id,acao:'PERMISSOES_DEPOSITO',entidade:'Deposito',entidadeId:id}});return {ok:true}})}
 async saldos(e:number,a:AtorDeposito,id?:string,q?:string,pagina?:string,produtoId?:string){
  const page=pag(pagina),term=(q??'').trim().slice(0,120);
  const produto=produtoId===undefined?undefined:Number(produtoId);
  if(produtoId!==undefined&&(!/^\d+$/.test(produtoId)||!Number.isSafeInteger(produto)||produto!<1||produto!>2147483647))throw new BadRequestException('Produto inválido.');
  if(id){await this.dep(this.db,e,id,false);await this.permitir(this.db,e,id,a,'CONSULTAR')}
  const where:Prisma.SaldoDepositoWhereInput={empresaId:e,...(produto!==undefined?{produtoId:produto}:{}),...(id?{depositoId:id}:{}),deposito:this.visiveis(a),...(term?{produto:{OR:[{nome:{contains:term,mode:'insensitive'}},{codigoBarras:term}]}}:{})};
  const [total,rows]=await this.db.$transaction([this.db.saldoDeposito.count({where}),this.db.saldoDeposito.findMany({where,include:{produto:{select:{id:true,nome:true,codigoBarras:true,precoCusto:true,estoqueMinimo:true}},deposito:{select:{id:true,nome:true,codigo:true}}},orderBy:[{produtoId:'asc'},{depositoId:'asc'}],skip:(page-1)*50,take:50})]);
  const custos=gestor(a)?null:await this.db.acessoDeposito.findMany({where:{empresaId:e,funcionarioId:a.funcionarioId,permissoes:{has:'CUSTO'}},select:{depositoId:true}});
  const hoje=new Date(new Date(Date.now()-3*3600000).toISOString().slice(0,10)+'T00:00:00.000Z');const limite=new Date(hoje.getTime()+30*86400000);
  const lotes=rows.length?await this.db.loteProduto.findMany({where:{empresaId:e,quantidade:{gt:0},dataVencimento:{lte:limite},OR:rows.map(x=>({produtoId:x.produtoId,depositoId:x.depositoId}))},select:{produtoId:true,depositoId:true,quantidade:true,avariada:true,quarentena:true,dataVencimento:true}}):[];
  return {total,pagina:page,limite:50,itens:rows.map(x=>{const ls=lotes.filter(l=>l.produtoId===x.produtoId&&l.depositoId===x.depositoId);const vencidos=ls.filter(l=>l.dataVencimento!<hoje).reduce((n,l)=>n+l.quantidade-l.avariada-l.quarentena,0);const aVencer=ls.filter(l=>l.dataVencimento!>=hoje).reduce((n,l)=>n+l.quantidade-l.avariada-l.quarentena,0);return {...x,vencidos,aVencer,disponivel:x.quantidade-x.reservada-x.avariada-x.quarentena,disponivelVenda:Math.max(0,Math.min(x.quantidade-x.reservada,x.quantidade-vencidos)-x.avariada-x.quarentena),produto:{id:x.produto.id,nome:x.produto.nome,codigoBarras:x.produto.codigoBarras,estoqueMinimo:x.produto.estoqueMinimo,...(!custos||custos.some(c=>c.depositoId===x.depositoId)?{precoCusto:x.produto.precoCusto}: {})}}})};
 }
 async posicaoAjuste(e:number,a:AtorDeposito,id:string,produtoId:number){
  if(!Number.isInteger(produtoId)||produtoId<1)throw new BadRequestException('Produto inválido.');
  await this.dep(this.db,e,id);await this.permitir(this.db,e,id,a,'AJUSTAR');
  return this.db.$transaction(async tx=>{
   const produto=await tx.produto.findFirst({where:{empresaId:e,id:produtoId,ativo:true},select:{id:true}});
   if(!produto)throw new NotFoundException('Produto indisponível.');
   const saldo=await tx.saldoDeposito.findUnique({where:key(e,id,produtoId)});
   const lotes=await tx.loteProduto.findMany({where:{empresaId:e,depositoId:id,produtoId},select:{id:true,numeroLote:true,quantidade:true,avariada:true,quarentena:true,dataVencimento:true},orderBy:{id:'asc'}});
   const quantidade=saldo?.quantidade??0,reservada=saldo?.reservada??0;
   const avariada=saldo?.avariada??0,quarentena=saldo?.quarentena??0;
   return {depositoId:id,produtoId,quantidade,reservada,avariada,quarentena,minimo:saldo?.minimo??null,maximo:saldo?.maximo??null,disponivel:quantidade-reservada-avariada-quarentena,lotes};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 async posicaoVenda(e:number,a:AtorDeposito,caixaId:string){
  const caixa=await this.db.caixa.findFirst({where:{empresaId:e,id:caixaId,operadorId:a.funcionarioId,status:'ABERTO'},select:{depositoId:true}});
  if(!caixa?.depositoId)throw new NotFoundException('Caixa aberto não encontrado.');
  const id=caixa.depositoId;const d=await this.dep(this.db,e,id);if(!d.permiteVenda)throw new ForbiddenException('Depósito indisponível para vendas.');await this.permitir(this.db,e,id,a,'VENDER');
  const hoje=new Date(new Date(Date.now()-3*3600000).toISOString().slice(0,10)+'T00:00:00.000Z');
  const [saldos,vencidos]=await this.db.$transaction([
   this.db.saldoDeposito.findMany({where:{empresaId:e,depositoId:id},select:{produtoId:true,quantidade:true,reservada:true,avariada:true,quarentena:true}}),
   this.db.$queryRaw<{produtoId:number;quantidade:bigint}[]>`SELECT "produtoId",SUM("quantidade"-"avariada"-"quarentena") AS quantidade FROM "LoteProduto" WHERE "empresaId"=${e} AND "depositoId"=${id} AND "dataVencimento"<${hoje} GROUP BY "produtoId"`
  ],{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
  const mapa=new Map<number,number>(vencidos.map(l=>[l.produtoId,Number(l.quantidade)]));
  return {depositoId:id,nome:d.nome,saldos:saldos.map(x=>({produtoId:x.produtoId,disponivel:Math.max(0,Math.min(x.quantidade-x.reservada,x.quantidade-(mapa.get(x.produtoId)??0))-x.avariada-x.quarentena)}))};
 }
 async resumo(e:number,a:AtorDeposito){
  const ds=await this.listar(e,a),ids=ds.map(d=>d.id);
  const pendentes=await this.db.transferenciaDeposito.count({where:{empresaId:e,status:{notIn:['RECEBIDA','CANCELADA']},...this.filtroTransfer(a)}});
  const transito=await this.db.itemTransferenciaDeposito.aggregate({where:{empresaId:e,transferencia:{status:{in:['EM_TRANSITO','PARCIAL']},...this.filtroTransfer(a)}},_sum:{quantidade:true,recebida:true}});
  const custos=gestor(a)?ids:(await this.db.acessoDeposito.findMany({where:{empresaId:e,depositoId:{in:ids},funcionarioId:a.funcionarioId,permissoes:{has:'CUSTO'}},select:{depositoId:true}})).map(x=>x.depositoId);
  const valores=custos.length?await this.db.$queryRaw<{depositoId:string;valor:Prisma.Decimal}[]>`SELECT s."depositoId",COALESCE(SUM(s."quantidade"*p."precoCusto"),0) AS valor FROM "SaldoDeposito" s JOIN "Produto" p ON p."empresaId"=s."empresaId" AND p."id"=s."produtoId" WHERE s."empresaId"=${e} AND s."depositoId" IN (${Prisma.join(custos)}) GROUP BY s."depositoId"`:[];
  const fisico=ds.reduce((n,d)=>n+d.quantidade,0),reservado=ds.reduce((n,d)=>n+d.reservada,0),avariado=ds.reduce((n,d)=>n+d.avariada,0),quarentena=ds.reduce((n,d)=>n+d.quarentena,0);
  return {depositosAtivos:ds.filter(d=>d.ativo).length,fisico,reservado,avariado,quarentena,disponivel:fisico-reservado-avariado-quarentena,emTransito:(transito._sum.quantidade??0)-(transito._sum.recebida??0),pendentes,valorEstoque:gestor(a)||custos.length===ids.length?valores.reduce((n,v)=>n.plus(v.valor),new Prisma.Decimal(0)):null,depositos:ds.map(d=>({...d,valor: custos.includes(d.id)?valores.find(v=>v.depositoId===d.id)?.valor??'0':null}))};
 }
 private filtroTransfer(a:AtorDeposito):Prisma.TransferenciaDepositoWhereInput{return gestor(a)?{}:{OR:[{origem:this.visiveis(a)},{destino:this.visiveis(a)}]}}
 async transferencias(e:number,a:AtorDeposito,p?:string){const page=pag(p),where={empresaId:e,...this.filtroTransfer(a)};const [total,itens]=await this.db.$transaction([this.db.transferenciaDeposito.count({where}),this.db.transferenciaDeposito.findMany({where,include,orderBy:[{criadoEm:'desc'},{id:'desc'}],skip:(page-1)*20,take:20})]);return {total,pagina:page,limite:20,itens}}
 async detalhe(e:number,a:AtorDeposito,id:string){const t=await this.db.transferenciaDeposito.findFirst({where:{empresaId:e,id,...this.filtroTransfer(a)},include:{...include,eventos:{orderBy:[{criadoEm:'asc'},{id:'asc'}]}}});if(!t)throw new NotFoundException('Transferência não encontrada.');return t}
 async criarTransferencia(e:number,a:AtorDeposito,d:CriarTransferenciaDto){return this.tx(async tx=>{
  if(d.origemId===d.destinoId)throw new BadRequestException('Escolha depósitos diferentes.');
  if(new Set(d.itens.map(i=>i.produtoId)).size!==d.itens.length)throw new BadRequestException('Produto repetido.');
  await this.lockDep(tx,e,[d.origemId,d.destinoId]);await this.dep(tx,e,d.origemId);await this.dep(tx,e,d.destinoId);await this.permitir(tx,e,d.origemId,a,'SOLICITAR');await this.permitir(tx,e,d.destinoId,a,'CONSULTAR');
  if(await tx.produto.count({where:{empresaId:e,ativo:true,id:{in:d.itens.map(i=>i.produtoId)}}})!==d.itens.length)throw new BadRequestException('Produto indisponível nesta empresa.');
  const registro=await tx.transferenciaDeposito.create({data:{empresaId:e,origemId:d.origemId,destinoId:d.destinoId,observacao:d.observacao}});
  await tx.itemTransferenciaDeposito.createMany({data:d.itens.map(i=>({empresaId:e,transferenciaId:registro.id,produtoId:i.produtoId,quantidade:i.quantidade}))});
  const t=await tx.transferenciaDeposito.findUniqueOrThrow({where:{id:registro.id},include});
  await tx.eventoTransferenciaDeposito.create({data:{empresaId:e,transferenciaId:t.id,funcionarioId:a.funcionarioId,acao:'SOLICITADA',detalhes:json(d.itens)}});return t;
 })}
 private async saldoLivre(tx:Tx,e:number,p:number,id:string,quantidade:number,reservada:number,solicitada:number){
  const estado=await tx.saldoDeposito.findUnique({where:key(e,id,p)});const bloqueado=(estado?.avariada??0)+(estado?.quarentena??0);
  if(quantidade-reservada-bloqueado<solicitada)throw new ConflictException('Saldo disponível insuficiente na origem.');
  const lotes=await tx.loteProduto.findMany({where:{empresaId:e,produtoId:p,depositoId:id}});
  return planejarBaixaLivre(lotes,quantidade,solicitada,new Date().toISOString().slice(0,10),false,bloqueado);
 }
 async acao(e:number,a:AtorDeposito,id:string,d:AcaoTransferenciaDto){return this.tx(async tx=>{
  await tx.$queryRaw`SELECT "id" FROM "TransferenciaDeposito" WHERE "empresaId"=${e} AND "id"=${id} FOR UPDATE`;
  const t=await tx.transferenciaDeposito.findFirst({where:{empresaId:e,id},include:{itens:{orderBy:{produtoId:'asc'}}}});if(!t)throw new NotFoundException('Transferência não encontrada.');
  if(t.atualizadoEm.toISOString()!==d.versao)throw new ConflictException('Transferência alterada. Atualize a consulta.');
  const destino=['RECEBER','DIVERGENCIA'].includes(d.acao);
  await this.lockDep(tx,e,[t.origemId,t.destinoId]);await this.dep(tx,e,t.origemId);await this.dep(tx,e,t.destinoId);
  await this.permitir(tx,e,destino?t.destinoId:t.origemId,a,d.acao);
  const allowed:Record<string,string[]>={APROVAR:['SOLICITADA'],SEPARAR:['APROVADA'],DESPACHAR:['SEPARADA'],RECEBER:['EM_TRANSITO','PARCIAL'],DIVERGENCIA:['EM_TRANSITO','PARCIAL'],CANCELAR:['SOLICITADA','APROVADA','SEPARADA']};
  if(!allowed[d.acao]?.includes(t.status))throw new ConflictException('Ação incompatível com a situação atual.');
  if(['CANCELAR','DIVERGENCIA'].includes(d.acao)&&!d.motivo?.trim())throw new BadRequestException('Informe o motivo.');
  if(d.acao!=='RECEBER'&&d.itens!==undefined)throw new BadRequestException('Quantidades são informadas apenas no recebimento.');
  for(const i of t.itens)await travarProduto(tx,e,i.produtoId);
  let status=t.status;
  if(d.acao==='APROVAR'){
   for(const i of t.itens){const s=await tx.saldoDeposito.findUnique({where:key(e,t.origemId,i.produtoId)});if(!s)throw new ConflictException('Produto sem saldo na origem.');await this.saldoLivre(tx,e,i.produtoId,t.origemId,s.quantidade,s.reservada,i.quantidade);await tx.saldoDeposito.update({where:key(e,t.origemId,i.produtoId),data:{reservada:{increment:i.quantidade}}})}status='APROVADA';
  }else if(d.acao==='SEPARAR')status='SEPARADA';
  else if(d.acao==='DESPACHAR'){
   for(const i of t.itens){const s=await tx.saldoDeposito.findUnique({where:key(e,t.origemId,i.produtoId)});if(!s||s.reservada<i.quantidade)throw new ConflictException('Reserva indisponível.');const baixas=await this.saldoLivre(tx,e,i.produtoId,t.origemId,s.quantidade,s.reservada-i.quantidade,i.quantidade);const alocacoes=[] as {loteId:number;numeroLote:string|null;validade:string|null;quantidade:number;recebida:number}[];for(const {lote,quantidade} of baixas){await tx.loteProduto.update({where:{id:lote.id},data:{quantidade:{decrement:quantidade}}});alocacoes.push({loteId:lote.id,numeroLote:lote.numeroLote,validade:lote.dataVencimento?.toISOString()??null,quantidade,recebida:0})}await tx.itemTransferenciaDeposito.update({where:{id:i.id},data:{lotesEmTransito:json(alocacoes)}});await tx.produto.update({where:{id:i.produtoId},data:{atualizadoEm:new Date()}});await tx.saldoDeposito.update({where:key(e,t.origemId,i.produtoId),data:{quantidade:{decrement:i.quantidade},reservada:{decrement:i.quantidade}}})}status='EM_TRANSITO';
  }else if(d.acao==='RECEBER'){
   if(!d.itens?.length||new Set(d.itens.map(i=>i.produtoId)).size!==d.itens.length)throw new BadRequestException('Informe quantidades recebidas sem duplicidades.');
   for(const i of d.itens){const item=t.itens.find(x=>x.produtoId===i.produtoId);if(!item||i.quantidade>item.quantidade-item.recebida)throw new BadRequestException('Quantidade superior ao saldo em trânsito.');await tx.saldoDeposito.upsert({where:key(e,t.destinoId,i.produtoId),create:{empresaId:e,depositoId:t.destinoId,produtoId:i.produtoId,quantidade:i.quantidade},update:{quantidade:{increment:i.quantidade}}});const lotes=(item.lotesEmTransito??[]) as unknown as {loteId:number;numeroLote:string|null;validade:string|null;quantidade:number;recebida:number}[];const semLote=item.quantidade-lotes.reduce((sum,l)=>sum+l.quantidade,0);const semLoteRecebido=item.recebida-lotes.reduce((sum,l)=>sum+l.recebida,0);let restante=Math.max(0,i.quantidade-(semLote-semLoteRecebido));for(const l of lotes){const q=Math.min(restante,l.quantidade-l.recebida);if(q<=0)continue;await tx.loteProduto.create({data:{empresaId:e,produtoId:i.produtoId,depositoId:t.destinoId,numeroLote:l.numeroLote,dataVencimento:l.validade?new Date(l.validade):null,quantidade:q}});l.recebida+=q;restante-=q}if(restante!==0)throw new ConflictException('Alocação dos lotes divergente.');await tx.itemTransferenciaDeposito.update({where:{id:item.id},data:{recebida:{increment:i.quantidade},lotesEmTransito:json(lotes)}});await tx.produto.update({where:{id:i.produtoId},data:{atualizadoEm:new Date()}});item.recebida+=i.quantidade}
   status=t.itens.every(i=>i.recebida===i.quantidade)?'RECEBIDA':'PARCIAL';
  }else if(d.acao==='CANCELAR'){
   if(t.status!=='SOLICITADA')for(const i of t.itens)await tx.saldoDeposito.update({where:key(e,t.origemId,i.produtoId),data:{reservada:{decrement:i.quantidade}}});status='CANCELADA';
  }
  // Product consolidated balance includes goods in transit. Transfers never create or destroy stock.
  const novo=await tx.transferenciaDeposito.update({where:{id},data:{status,atualizadoEm:new Date(Math.max(Date.now(),t.atualizadoEm.getTime()+1))},include});
  await tx.eventoTransferenciaDeposito.create({data:{empresaId:e,transferenciaId:id,funcionarioId:a.funcionarioId,acao:d.acao,detalhes:json({anterior:t.status,status,motivo:d.motivo??null,itens:d.itens??[]})}});
  return novo;
 })}
}
