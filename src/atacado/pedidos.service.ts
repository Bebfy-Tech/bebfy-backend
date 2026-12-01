import {BadRequestException,ConflictException,Injectable,NotFoundException,ForbiddenException} from '@nestjs/common';
import {Prisma} from '@prisma/client';
import {PrismaService} from '../core/prisma/prisma.service';
import {ComercialService} from './comercial.service';
import {consultarModulos} from '../common/modulos/plano-modulos';
import {dataComercial,diaComercial} from './precos-regras';
import type {OrcamentoDto} from './pedidos.dto';
type Tx=Prisma.TransactionClient;
const json=(x:unknown):Prisma.InputJsonValue=>JSON.parse(JSON.stringify(x));
type ItemSnapshot={produtoId:number;produtoNome:string;embalagemId:string|null;embalagemNome:string;quantidade:number;fator:number;unidades:number;total:string;precoUnitario:string;descontoPercentual:string};
@Injectable()
export class PedidosService{
 constructor(private readonly db:PrismaService,private readonly comercial:ComercialService){}
 private async permitido(tx:Tx,e:number){const m=await consultarModulos(tx,e);if(!m.PEDIDOS_ATACADO)throw new ForbiddenException('Pedidos de atacado indisponíveis.');return m}
 private async perfil(tx:Tx,e:number,id:string){const p=await tx.perfilClienteB2B.findFirst({where:{empresaId:e,id,ativo:true,cliente:{ativo:true}},include:{cliente:{select:{nome:true}},vendedor:{include:{funcionario:{select:{nome:true,ativo:true}}}}}});if(!p||!p.tabelaId)throw new BadRequestException('Perfil ativo com tabela de preços é obrigatório.');if(p.vendedorId&&(!p.vendedor?.ativo||!p.vendedor.funcionario.ativo))throw new BadRequestException('Vendedor vinculado indisponível.');return p}
 private async calcular(tx:Tx,e:number,d:OrcamentoDto){
  const m=await this.permitido(tx,e),p=await this.perfil(tx,e,d.perfilId);
  if(new Set(d.itens.map(i=>i.produtoId)).size!==d.itens.length)throw new BadRequestException('Informe cada produto uma única vez.');
  const validadeAte=dataComercial(d.validadeAte),hoje=diaComercial();
  if(validadeAte<hoje||validadeAte.getTime()>hoje.getTime()+90*86400000)throw new BadRequestException('Validade deve estar entre hoje e 90 dias.');
  if(d.pagamento==='PRAZO'&&(!m.CREDITO_B2B||p.prazoDias<1))throw new BadRequestException('Venda a prazo indisponível.');
  const itens=[] as Awaited<ReturnType<ComercialService['calcular']>>[];
  for(const item of d.itens)itens.push(await this.comercial.calcular(tx,e,{...item,tabelaId:p.tabelaId!}));
  const total=itens.reduce((v,i)=>v.plus(i.total),new Prisma.Decimal(0));
  if(total.lt(p.pedidoMinimo)||total.gt(9999999999999999.99))throw new BadRequestException('Total fora dos limites comerciais.');
  const condicoes={clienteId:p.clienteId,clienteNome:p.cliente.nome,tabelaId:p.tabelaId,tabelaRevisao:itens[0].tabelaRevisao,perfilRevisao:p.revisao,vendedorId:p.vendedorId,vendedorNome:p.vendedor?.funcionario.nome??null,comissaoPercentual:p.vendedor?.comissaoPercentual.toString()??'0',pagamento:d.pagamento,prazoDias:d.pagamento==='PRAZO'?p.prazoDias:0,enderecoEntrega:p.enderecoEntrega,pedidoMinimo:p.pedidoMinimo.toString()};
  // Snapshot contains the negotiated price; costs never enter the customer-facing document.
  const linhas=itens.map(({custoTotal,margemPercentual,...i})=>i);
  return {perfilId:p.id,validadeAte,itens:json(linhas),condicoes:json(condicoes),total,observacao:d.observacao};
 }
 async listarOrcamentos(e:number,pagina:number){const where={empresaId:e};const [total,itens]=await this.db.$transaction([this.db.orcamentoAtacado.count({where}),this.db.orcamentoAtacado.findMany({where,orderBy:[{criadoEm:'desc'},{id:'desc'}],skip:(pagina-1)*20,take:20,include:{pedido:{select:{id:true,status:true}}}})]);return {total,pagina,limite:20,itens}}
 async fichaOrcamento(tx:Tx,e:number,id:string){const o=await tx.orcamentoAtacado.findFirst({where:{empresaId:e,id},include:{pedido:{select:{id:true,status:true}}}});if(!o)throw new NotFoundException('Orçamento não encontrado.');return o}
 async salvar(e:number,a:string,d:OrcamentoDto,id?:string,rev?:number){return this.comercial.serial(async tx=>{
  const dados=await this.calcular(tx,e,d);
  if(id){const o=await this.fichaOrcamento(tx,e,id);if(o.status!=='ABERTO'||o.revisao!==rev)throw new ConflictException('Orçamento encerrado ou alterado.');const novo=await tx.orcamentoAtacado.update({where:{id},data:{...dados,revisao:{increment:1}}});await this.comercial.audit(tx,e,a,'OrcamentoAtacado',id,'ALTERAR_ORCAMENTO',{anterior:o,atual:novo});return novo}
  const novo=await tx.orcamentoAtacado.create({data:{empresaId:e,criadoPor:a,...dados}});await this.comercial.audit(tx,e,a,'OrcamentoAtacado',novo.id,'CRIAR_ORCAMENTO',novo);return novo
 })}
 async cancelar(e:number,a:string,id:string,rev:number,motivo:string){return this.comercial.serial(async tx=>{await this.permitido(tx,e);const o=await this.fichaOrcamento(tx,e,id);if(o.status!=='ABERTO'||o.revisao!==rev)throw new ConflictException('Orçamento encerrado ou alterado.');const novo=await tx.orcamentoAtacado.update({where:{id},data:{status:'CANCELADO',revisao:{increment:1}}});await this.comercial.audit(tx,e,a,'OrcamentoAtacado',id,'CANCELAR_ORCAMENTO',{motivo});return novo})}
 async converter(e:number,a:string,id:string,rev:number){return this.comercial.serial(async tx=>{
  const m=await this.permitido(tx,e),o=await this.fichaOrcamento(tx,e,id);
  if(o.status==='CONVERTIDO'&&o.pedido)return this.fichaPedido(tx,e,o.pedido.id);
  if(o.status!=='ABERTO'||o.revisao!==rev||o.validadeAte<diaComercial())throw new ConflictException('Orçamento encerrado, alterado ou vencido.');
  const p=await this.perfil(tx,e,o.perfilId),c=o.condicoes as {perfilRevisao:number;tabelaId:string;tabelaRevisao:number;pagamento:string};
  if(p.revisao!==c.perfilRevisao||p.tabelaId!==c.tabelaId)throw new ConflictException('Condições do cliente alteradas. Revise o orçamento.');
  const t=await this.comercial.tabela(tx,e,c.tabelaId);
  if(t.revisao!==c.tabelaRevisao)throw new ConflictException('Tabela alterada. Revise o orçamento.');
  const linhas=o.itens as unknown as ItemSnapshot[];
  // Revalidate current product/packaging, margin, validity and prices before acceptance.
  for(const i of linhas){const atual=await this.comercial.calcular(tx,e,{tabelaId:t.id,produtoId:i.produtoId,embalagemId:i.embalagemId,quantidade:i.quantidade,descontoPercentual:Number(i.descontoPercentual)});if(atual.unidades!==i.unidades||!atual.total.eq(i.total))throw new ConflictException('Preço ou embalagem alterados. Revise o orçamento.')}
  if(c.pagamento==='PRAZO'&&!m.CREDITO_B2B)throw new ForbiddenException('Crédito B2B indisponível.');
  const pedido=await tx.pedidoAtacado.create({data:{empresaId:e,perfilId:p.id,orcamentoId:id,criadoPor:a,condicoes:json(o.condicoes),total:o.total,valorPrazo:c.pagamento==='PRAZO'?o.total:0,itens:{create:linhas.map(i=>({empresaId:e,produtoId:i.produtoId,unidades:i.unidades,snapshot:json(i),total:new Prisma.Decimal(i.total)}))}},include:{itens:true}});
  await tx.orcamentoAtacado.update({where:{id},data:{status:'CONVERTIDO',revisao:{increment:1}}});
  await this.comercial.audit(tx,e,a,'PedidoAtacado',pedido.id,'CONVERTER_ORCAMENTO',{orcamentoId:id,total:o.total});return pedido;
 })}
 async fichaPedido(tx:Tx,e:number,id:string){const p=await tx.pedidoAtacado.findFirst({where:{empresaId:e,id},include:{itens:{orderBy:{produtoId:'asc'}}}});if(!p)throw new NotFoundException('Pedido não encontrado.');return p}
 async listarPedidos(e:number,pagina:number){const where={empresaId:e};const [total,itens]=await this.db.$transaction([this.db.pedidoAtacado.count({where}),this.db.pedidoAtacado.findMany({where,orderBy:[{criadoEm:'desc'},{id:'desc'}],skip:(pagina-1)*20,take:20,include:{_count:{select:{itens:true}}}})]);return {total,pagina,limite:20,itens}}
 async cancelarRascunho(e:number,a:string,id:string,rev:number,motivo:string){return this.comercial.serial(async tx=>{await this.permitido(tx,e);const p=await this.fichaPedido(tx,e,id);if(p.status!=='RASCUNHO'||p.revisao!==rev)throw new ConflictException('Pedido não está em rascunho ou foi alterado.');const novo=await tx.pedidoAtacado.update({where:{id},data:{status:'CANCELADO',revisao:{increment:1}}});await this.comercial.audit(tx,e,a,'PedidoAtacado',id,'CANCELAR_PEDIDO',{motivo});return novo})}
}
