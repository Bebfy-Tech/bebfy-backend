import {consultarModulos} from '../common/modulos/plano-modulos';
import {assinaturaOperacao} from '../common/idempotencia';
import {CriarProdutosMassaDto,EditarProdutosMassaDto} from './produtos-massa.dto';
import {registrarPrecos} from './historico-precos';
import { Prisma } from '@prisma/client';
import { inicializarUnidades, normalizarSigla, unidadeAtiva } from './unidades-medida';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { CreateProdutoDto } from './dto/create-produto.dto';
import { UpdateProdutoDto } from './dto/update-produto.dto';
import { PrismaService } from '../core/prisma/prisma.service';

@Injectable()
export class ProdutosService {
  constructor(private readonly prisma: PrismaService) {}

  async create(createProdutoDto: CreateProdutoDto, empresaId: number, funcionarioId?:string) {
    return this.prisma.$transaction(async tx=>{
      await inicializarUnidades(tx,empresaId);
      const dados=await this.validarUnidades(tx,empresaId,createProdutoDto);
      const produto=await tx.produto.create({data:{...createProdutoDto,...dados,empresaId}});
      await registrarPrecos(tx,produto.id,'CADASTRO',null,produto,funcionarioId);
      return produto;
    });
  }

  // Confirmação vinculada à prévia e aos valores atuais. Uma mudança concorrente invalida a prévia inteira.
  async editarMassa(empresaId:number,dto:EditarProdutosMassaDto,funcionarioId?:string,usuarioId?:string){
    const {confirmacao,...dados}=dto;
    const ids=[...dto.ids].sort((a,b)=>a-b);
    return this.prisma.$transaction(async tx=>{
      if(confirmacao)for(const id of ids)await tx.$queryRaw`SELECT "id" FROM "Produto" WHERE "empresaId"=${empresaId} AND "id"=${id} FOR UPDATE`;
      const produtos=await tx.produto.findMany({where:{empresaId,id:{in:ids},ativo:true},orderBy:{id:'asc'}});
      if(produtos.length!==ids.length)throw new BadRequestException('Seleção contém produto inativo ou indisponível.');
      const inteiro=dto.campo==='estoqueMinimo'||dto.campo==='qtdAtacadoMinima';
      if(inteiro&&dto.modo!=='DEFINIR')throw new BadRequestException('Quantidades mínimas exigem valor inteiro definido.');
      const itens=produtos.map(p=>{
        const anterior=p[dto.campo];
        if(anterior===null&&dto.modo!=='DEFINIR')throw new BadRequestException('Defina primeiro o valor dos produtos sem preço de atacado.');
        const base=new Prisma.Decimal(anterior??0),v=new Prisma.Decimal(dto.valor);
        const calculado=dto.modo==='DEFINIR'?v:dto.modo==='VALOR'?base.plus(v):base.times(v.div(100).plus(1));
        const novo=inteiro?calculado:calculado.toDecimalPlaces(2,Prisma.Decimal.ROUND_HALF_UP);
        if(calculado.lt(0)||novo.gt(inteiro?2147483647:999999999)||(inteiro&&!novo.isInteger()))throw new BadRequestException('Valor inválido para '+p.nome+'.');
        return {id:p.id,nome:p.nome,anterior:anterior===null?null:String(anterior),novo:novo.toFixed(inteiro?0:2),versao:p.atualizadoEm.toISOString()};
      });
      const assinatura=assinaturaOperacao({empresaId,dados:{...dados,ids},itens});
      if(!confirmacao)return {confirmacao:assinatura,itens,alterados:0};
      if(confirmacao!==assinatura)throw new ConflictException('Produtos alterados desde a prévia. Gere uma nova prévia.');
      let alterados=0;
      for(let i=0;i<produtos.length;i++){
        const p=produtos[i],linha=itens[i];
        if(linha.anterior!==null&&new Prisma.Decimal(linha.anterior).eq(linha.novo))continue;
        const valor=inteiro?Number(linha.novo):new Prisma.Decimal(linha.novo);
        const novo=await tx.produto.update({where:{id:p.id},data:{[dto.campo]:valor}});
        await registrarPrecos(tx,p.id,'EDICAO',p,novo,funcionarioId);
        await tx.logAuditoria.create({data:{empresaId,usuarioId,acao:'EDITAR_PRODUTO_MASSA',entidade:'Produto',entidadeId:String(p.id),detalhes:JSON.stringify({campo:dto.campo,anterior:linha.anterior,novo:linha.novo})}});
        alterados++;
      }
      return {confirmacao:assinatura,itens,alterados};
    },{timeout:30000});
  }

  async criarMassa(empresaId:number,dto:CriarProdutosMassaDto,funcionarioId?:string,usuarioId?:string){
    const {confirmacao,linhas}=dto;
    const codigos=linhas.map(l=>l.codigoBarras);
    if(new Set(codigos).size!==codigos.length)throw new BadRequestException('Há códigos de barras repetidos no lote.');
    try{
      return await this.prisma.$transaction(async tx=>{
        const usados=await tx.registroCodigoBarras.findMany({where:{empresaId,codigoBarras:{in:codigos}},select:{codigoBarras:true}});
        if(usados.length)throw new ConflictException('Códigos já cadastrados: '+usados.map(x=>x.codigoBarras).join(', '));
        const assinatura=assinaturaOperacao({empresaId,linhas});
        if(!confirmacao)return {confirmacao:assinatura,itens:linhas,criados:0};
        if(confirmacao!==assinatura)throw new ConflictException('Dados diferentes da prévia.');
        await inicializarUnidades(tx,empresaId);
        const unidade=await unidadeAtiva(tx,empresaId,{sigla:'UN'});
        const itens=[];
        for(const linha of linhas){
          const p=await tx.produto.create({data:{...linha,empresaId,unidadeMedida:unidade.sigla,unidadeMedidaId:unidade.id,estoqueAtual:0}});
          await registrarPrecos(tx,p.id,'CADASTRO',null,p,funcionarioId);
          await tx.logAuditoria.create({data:{empresaId,usuarioId,acao:'CADASTRAR_PRODUTO_MASSA',entidade:'Produto',entidadeId:String(p.id)}});
          itens.push(p);
        }
        return {confirmacao:assinatura,itens,criados:itens.length};
      },{timeout:30000});
    }catch(e){
      if(e instanceof Prisma.PrismaClientKnownRequestError&&e.code==='P2002')throw new ConflictException('Código duplicado durante o cadastro. Nenhum produto do lote foi salvo.');
      throw e;
    }
  }

  // UX01: read-only, bounded management data. Keep operational PDV contracts unchanged.
  async fichaGerencial(empresaId:number,id:number,cargo:string,pagina=1,limite=20,dias=30){
    if(!['PROPRIETARIO','ADMINISTRADOR','GERENTE'].includes(cargo))throw new ForbiddenException('Ficha gerencial restrita a gestores.');
    if(!Number.isInteger(pagina)||pagina<1||pagina>100000||!Number.isInteger(limite)||limite<1||limite>20||![7,30,90].includes(dias))throw new BadRequestException('Filtros da ficha gerencial inválidos.');
    return this.prisma.$transaction(async tx=>{
      const produto=await tx.produto.findFirst({where:{empresaId,id},select:{id:true,ativo:true,nome:true}});
      if(!produto)throw new NotFoundException('Produto não encontrado nesta empresa.');
      const modulos=await consultarModulos(tx,empresaId);
      const fim=new Date(),inicio=new Date(fim.getTime()-dias*86400000);
      const compras=modulos.COMPRAS_FORNECEDORES?await (async()=>{
        const where:Prisma.ItemRecebimentoCompraWhereInput={
          itemCompra:{produtoId:id,compra:{empresaId}},
          recebimento:{empresaId,estornadoEm:null,compra:{empresaId,fornecedor:{empresaId}}}
        };
        const [total,itens]=await Promise.all([
          tx.itemRecebimentoCompra.count({where}),
          tx.itemRecebimentoCompra.findMany({where,skip:(pagina-1)*limite,take:limite,orderBy:[{recebimento:{criadoEm:'desc'}},{id:'desc'}],select:{
            id:true,unidades:true,valor:true,custoUnitario:true,
            recebimento:{select:{id:true,criadoEm:true,compra:{select:{id:true,codigoCompra:true,fornecedorId:true,fornecedorNome:true}}}}
          }})
        ]);
        return {total,pagina,limite,itens};
      })():null;
      const varejo=modulos.CAIXA_PDV&&modulos.RELATORIOS_AVANCADOS?await (async()=>{
        const where:Prisma.ItemVendaWhereInput={produtoId:id,venda:{empresaId,status:'CONCLUIDA',criadoEm:{gte:inicio,lt:fim}}};
        const [agregado,semConversao]=await Promise.all([
          tx.itemVenda.aggregate({where,_sum:{quantidade:true,unidadesEstoque:true,precoTotal:true},_count:true}),
          tx.itemVenda.count({where:{...where,unidadesEstoque:null}})
        ]);
        return {linhas:agregado._count,quantidadeComercial:agregado._sum.quantidade??0,unidadesEstoqueConhecidas:agregado._sum.unidadesEstoque??0,linhasSemConversao:semConversao,valorBrutoItens:agregado._sum.precoTotal??new Prisma.Decimal(0)};
      })():null;
      return {produto,periodo:{inicio,fim,dias},compras,varejo};
    },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
  }

  async findAll(empresaId: number) {
    return this.prisma.produto.findMany({
      where: {
        empresaId,
        ativo: true,
      },
      include: {
        categoria: true,
        lotes: true,
        embalagens: {where:{empresaId,ativo:true},select:{id:true,nome:true,codigoBarras:true,fatorConversao:true,precoVenda:true,ativo:true},orderBy:[{fatorConversao:'asc'},{nome:'asc'}]},
      },
      orderBy: {
        criadoEm: 'desc',
      },
    });
  }

  async listarGestao(empresaId: number) {
    return this.prisma.produto.findMany({
      where: { empresaId },
      include: { categoria: true, lotes: true, foto: { select: { produtoId: true } } },
      orderBy: { criadoEm: 'desc' },
    });
  }

  // UX09: bounded page, same tenant and active/management scope as the existing routes.
  async listarPaginados(empresaId:number,gestao:boolean,op:{pagina:number;limite:number;q?:string;filtro?:string;categoria?:string;ordem?:string}){
    const {pagina,limite,q='',filtro='todos',categoria='',ordem='nome'}=op;
    if(!Number.isInteger(pagina)||pagina<1||pagina>100000||!Number.isInteger(limite)||limite<1||limite>50||
       typeof q!=='string'||q.length>160||typeof categoria!=='string'||categoria.length>100||
       !['todos','ativos','inativos','baixo','validade'].includes(filtro)||!['nome','estoque','recentes'].includes(ordem)||
       (!gestao&&filtro==='inativos'))throw new BadRequestException('Filtros da listagem inválidos.');
    const termo=q.trim();
    const texto={contains:termo,mode:Prisma.QueryMode.insensitive};
    const codigo=/^\d+$/.test(termo)?Number(termo):0;
    const dia=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
    const part=(k:string)=>dia.find(p=>p.type===k)!.value;
    const inicio=new Date(part('year')+'-'+part('month')+'-'+part('day')+'T00:00:00.000Z');
    const fim=new Date(inicio.getTime()+31*86400000);
    const base:Prisma.ProdutoWhereInput={empresaId,...(!gestao?{ativo:true}:{})};
    const baixo:Prisma.ProdutoWhereInput={ativo:true,estoqueAtual:{lte:this.prisma.produto.fields.estoqueMinimo}};
    const validade:Prisma.ProdutoWhereInput={ativo:true,lotes:{some:{empresaId,quantidade:{gt:0},dataVencimento:{gte:inicio,lt:fim}}}};
    const filtroWhere:Prisma.ProdutoWhereInput=filtro==='ativos'?{ativo:true}:filtro==='inativos'?{ativo:false}:filtro==='baixo'?baixo:filtro==='validade'?validade:{};
    const where:Prisma.ProdutoWhereInput={AND:[base,filtroWhere,...(categoria?[{categoriaId:categoria,categoria:{empresaId}}]:[]),...(termo?[{OR:[{nome:texto},{codigoBarras:texto},{marca:texto},{fabricante:texto},{grupo:texto},{subgrupo:texto},{ncm:texto},{cest:texto},...(Number.isSafeInteger(codigo)&&codigo>0&&codigo<=2147483647?[{id:codigo}]:[])]}]:[])]};
    const orderBy:Prisma.ProdutoOrderByWithRelationInput[]=ordem==='estoque'?[{estoqueAtual:'asc'},{id:'asc'}]:ordem==='recentes'?[{criadoEm:'desc'},{id:'desc'}]:[{nome:'asc'},{id:'asc'}];
    return this.prisma.$transaction(async tx=>{
      const [total,totalProdutos,ativos,estoqueBaixo,proximosVencimento]=await Promise.all([
        tx.produto.count({where}),tx.produto.count({where:base}),tx.produto.count({where:{AND:[base,{ativo:true}]}}),
        tx.produto.count({where:{AND:[base,baixo]}}),tx.produto.count({where:{AND:[base,validade]}})
      ]);
      const atual=Math.min(pagina,Math.max(1,Math.ceil(total/limite)));
      const itens=await tx.produto.findMany({where,skip:(atual-1)*limite,take:limite,orderBy,
        include:{categoria:true,lotes:{where:{empresaId}},...(gestao?{foto:{select:{produtoId:true}}}:{})}});
      return {itens,total,pagina:atual,limite,resumo:{total:totalProdutos,ativos,estoqueBaixo,proximosVencimento}};
    },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
  }

  async alterarSituacao(id: number, empresaId: number, ativo: boolean) {
    const resultado = await this.prisma.produto.updateMany({
      where: { id, empresaId }, data: { ativo },
    });
    if (resultado.count !== 1) throw new NotFoundException('Produto não encontrado nesta empresa.');
    return { ok: true, ativo };
  }

  async findOne(id: number, empresaId: number) {
    const produto = await this.prisma.produto.findFirst({
      where: { id, empresaId, ativo: true },
      include: {
        categoria: true,
        lotes: true,
      },
    });

    if (!produto) {
      throw new NotFoundException(`Produto com o ID ${id} não foi encontrado nesta empresa.`);
    }

    return produto;
  }

  async buscarPorCodigoBarras(codigo: string, empresaId: number) {
    const produto = await this.prisma.produto.findFirst({
      where: {
        codigoBarras: codigo,
        empresaId,
        ativo: true,
      },
      select: {
        id: true,
        nome: true,
        codigoBarras: true,
        precoVendaVarejo: true,
        precoVendaAtacado: true,
        fardoQuantidade: true,
        retornavel: true,
        estoqueAtual: true,
      },
    });

    if (!produto) {
      const encontrado=await this.buscarCodigoEmbalagem(codigo,empresaId);
      if(encontrado)return encontrado;
      throw new NotFoundException('Produto não encontrado pelo código de barras nesta empresa.');
    }

    return produto;
  }

  private async buscarCodigoEmbalagem(codigo:string,empresaId:number){
    const embalagem=await this.prisma.produtoEmbalagem.findFirst({
      where:{empresaId,codigoBarras:codigo,ativo:true,produto:{empresaId,ativo:true}},
      select:{id:true,nome:true,codigoBarras:true,fatorConversao:true,precoVenda:true,ativo:true,
        produto:{select:{id:true,nome:true,codigoBarras:true,precoVendaVarejo:true,precoVendaAtacado:true,fardoQuantidade:true,retornavel:true,estoqueAtual:true,ativo:true,unidadeMedida:true,unidadeEmbalagemSigla:true,tipoVasilhameId:true}}}
    });
    if(!embalagem)return null;
    const {produto,...embalagemEncontrada}=embalagem;
    return {...produto,embalagemEncontrada};
  }

  async buscarInteligente(termo: string, empresaId: number) {
    if (!termo) {
      return this.findAll(empresaId);
    }

    const produtoPorCodigo = await this.prisma.produto.findFirst({
      where: {
        codigoBarras: termo,
        empresaId,
        ativo: true,
      },
      select: {
        id: true,
        nome: true,
        codigoBarras: true,
        precoVendaVarejo: true,
        precoVendaAtacado: true,
        fardoQuantidade: true,
        retornavel: true,
        estoqueAtual: true,
      },
    });

    if (produtoPorCodigo) {
      return [produtoPorCodigo];
    }
    const embalagemEncontrada=await this.buscarCodigoEmbalagem(termo,empresaId);
    if(embalagemEncontrada)return [embalagemEncontrada];

    return this.prisma.produto.findMany({
      where: {
        OR: [
          { nome: { contains: termo, mode: 'insensitive' } },
          { marca: { contains: termo, mode: 'insensitive' } },
          { fabricante: { contains: termo, mode: 'insensitive' } },
          { grupo: { contains: termo, mode: 'insensitive' } },
          { subgrupo: { contains: termo, mode: 'insensitive' } },
        ],
        empresaId,
        ativo: true,
      },
      take: 15,
      select: {
        id: true,
        nome: true,
        codigoBarras: true,
        precoVendaVarejo: true,
        precoVendaAtacado: true,
        fardoQuantidade: true,
        retornavel: true,
        estoqueAtual: true,
      },
    });
  }

  /** O guard define o tenant; todas as operações verificam o produto antes de acessar a foto. */
  async obterFoto(id: number, empresaId: number) {
    await this.findOne(id, empresaId);
    const foto = await this.prisma.produtoFoto.findFirst({
      where: { produtoId: id, produto: { empresaId, ativo: true } },
      select: { jpeg: true },
    });
    return { base64: foto ? Buffer.from(foto.jpeg).toString('base64') : null };
  }

  async salvarFoto(id: number, empresaId: number, base64: string) {
    // Apenas JPEG, sem SVG/HTML, URLs externas ou arquivos executáveis.
    const jpeg = Buffer.from(base64, 'base64');
    if (jpeg.length < 8 || jpeg.length > 65536 || jpeg.toString('base64') !== base64 ||
        jpeg[0] !== 0xff || jpeg[1] !== 0xd8 || jpeg[2] !== 0xff ||
        jpeg[jpeg.length - 2] !== 0xff || jpeg[jpeg.length - 1] !== 0xd9) {
      throw new BadRequestException('Foto JPEG inválida ou maior que 64 KB.');
    }
    await this.findOne(id, empresaId);
    await this.prisma.produtoFoto.upsert({
      where: { produtoId: id },
      create: { produtoId: id, jpeg },
      update: { jpeg },
    });
    return { ok: true };
  }

  async excluirFoto(id: number, empresaId: number) {
    await this.findOne(id, empresaId);
    await this.prisma.produtoFoto.deleteMany({ where: { produtoId: id, produto: { empresaId, ativo: true } } });
    return { ok: true };
  }

  async update(id: number, updateProdutoDto: UpdateProdutoDto, empresaId: number, funcionarioId?:string) {
    return this.prisma.$transaction(async tx=>{
      // Serialize changes to capture the actual previous committed value.
      await tx.$queryRaw`SELECT "id" FROM "Produto" WHERE "id"=${id} AND "empresaId"=${empresaId} FOR UPDATE`;
      const old=await tx.produto.findFirst({where:{id,empresaId,ativo:true}});
      if(!old)throw new NotFoundException('Produto não encontrado nesta empresa.');
      if(updateProdutoDto.estoqueAtual!==undefined&&updateProdutoDto.estoqueAtual!==old.estoqueAtual){const depositoEmpresa=await tx.empresa.findUniqueOrThrow({where:{id:empresaId},select:{modulosAtivos:{where:{modulo:'MULTI_DEPOSITOS',ativo:true},select:{modulo:true}},plano:{select:{modulosPadrao:true}}}});if(depositoEmpresa.modulosAtivos.length||depositoEmpresa.plano?.modulosPadrao.includes('MULTI_DEPOSITOS'))throw new BadRequestException('Ajuste o estoque pelo depósito, não pela ficha do produto.');const lotes=await tx.loteProduto.aggregate({where:{empresaId,produtoId:id},_sum:{quantidade:true}});if(updateProdutoDto.estoqueAtual<(lotes._sum.quantidade??0))throw new BadRequestException('Saldo inferior aos lotes cadastrados. Utilize inventário.');}
      await inicializarUnidades(tx,empresaId);
      const dados=await this.validarUnidades(tx,empresaId,updateProdutoDto,old);
      const produto=await tx.produto.update({where:{id},data:{...updateProdutoDto,...dados}});
      await registrarPrecos(tx,id,'EDICAO',old,produto,funcionarioId);
      return produto;
    });
  }

  async historicoPrecos(empresaId:number,id:number,pagina:number){
    if(!Number.isSafeInteger(pagina)||pagina<1||pagina>100000)throw new BadRequestException('Página inválida.');
    return this.prisma.$transaction(async tx=>{
      if(!await tx.produto.findFirst({where:{id,empresaId},select:{id:true}}))throw new NotFoundException('Produto não encontrado nesta empresa.');
      const where={produtoId:id,produto:{empresaId}};
      const total=await tx.historicoPrecoProduto.count({where});
      const atual=Math.min(pagina,Math.max(1,Math.ceil(total/20)));
      const itens=await tx.historicoPrecoProduto.findMany({where,orderBy:[{criadoEm:'desc'},{id:'desc'}],skip:(atual-1)*20,take:20});
      const ids=itens.flatMap(i=>i.funcionarioId?[i.funcionarioId]:[]);
      const operadores=await tx.funcionario.findMany({where:{empresaId,id:{in:ids}},select:{id:true,nome:true}});
      const nomes=new Map(operadores.map(o=>[o.id,o.nome]));
      return {total,pagina:atual,limite:20,itens:itens.map(i=>({...i,operador:i.funcionarioId?nomes.get(i.funcionarioId)??null:null}))};
    },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
  }

  // Unit identifiers are tenant-scoped; the legacy string remains a display snapshot.
  private async validarUnidades(tx:Prisma.TransactionClient,empresaId:number,dto:UpdateProdutoDto,old?:{unidadeMedida:string;unidadeMedidaId:string|null;unidadeEmbalagemId:string|null;fardoQuantidade:number|null;estoqueAtual:number;id:number}){
    const data:Prisma.ProdutoUncheckedUpdateInput={};
    const baseAlterada=!old||dto.unidadeMedidaId!==undefined&&dto.unidadeMedidaId!==old.unidadeMedidaId||dto.unidadeMedida!==undefined&&dto.unidadeMedida!==old.unidadeMedida;
    if(baseAlterada){
      const u=await unidadeAtiva(tx,empresaId,dto.unidadeMedidaId?{id:dto.unidadeMedidaId}:{sigla:normalizarSigla(dto.unidadeMedida??'UN')});
      if(old&&normalizarSigla(u.sigla)!==old.unidadeMedida.trim().toUpperCase()){
        const historico=await tx.itemVenda.count({where:{produtoId:old.id}});
        const movimentos=await tx.movimentacaoEstoque.count({where:{produtoId:old.id}});
        const lotes=await tx.loteProduto.count({where:{produtoId:old.id}});
        if(old.estoqueAtual!==0||historico||movimentos||lotes)throw new BadRequestException('Não altere a unidade de estoque de produto com saldo ou histórico. Cadastre outro produto.');
      }
      data.unidadeMedidaId=u.id;data.unidadeMedida=u.sigla;
    }else if(old){data.unidadeMedidaId=old.unidadeMedidaId;data.unidadeMedida=old.unidadeMedida;}
    const qtd=dto.fardoQuantidade??old?.fardoQuantidade??1;
    if(!Number.isInteger(qtd)||qtd<1)throw new BadRequestException('Quantidade por embalagem deve ser inteira e positiva.');
    if(qtd===1){data.unidadeEmbalagemId=null;data.unidadeEmbalagemSigla=null;}
    else if(!old||dto.unidadeEmbalagemId!==undefined&&dto.unidadeEmbalagemId!==old.unidadeEmbalagemId||!old.unidadeEmbalagemId){
      const u=await unidadeAtiva(tx,empresaId,dto.unidadeEmbalagemId?{id:dto.unidadeEmbalagemId}:{sigla:'FD'},true);
      data.unidadeEmbalagemId=u.id;data.unidadeEmbalagemSigla=u.sigla;
    }
    return data as {unidadeMedidaId?:string|null;unidadeMedida?:string;unidadeEmbalagemId?:string|null;unidadeEmbalagemSigla?:string|null};
  }

  async remove(id: number, empresaId: number) {
    await this.findOne(id, empresaId);

    return this.prisma.produto.update({
      where: { id },
      data: { ativo: false },
    });
  }
}