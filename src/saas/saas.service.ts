import { z } from 'zod';
import { prepararIdentidade } from './identidade-visual-regras';
import { consultaAuditoria } from './auditoria-consulta';
import { consultaEmpresas } from './empresas-consulta';
import { inicializarUnidades } from '../produtos/unidades-medida';
import { inicializarCadastros } from '../financeiro/cadastros-padroes';
import { Injectable, NotFoundException, ConflictException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../core/prisma/prisma.service';
import { StatusEmpresa, NomeModulo, Prisma } from '@prisma/client';
import {acessoDepositos,protegerTransicaoDepositos,lockEmpresaDepositos,protegerReservasAtacado} from './depositos-entitlement';
import { MODULOS_PADRAO, MODULOS_IMPLEMENTADOS, resolverModulos } from '../common/modulos/plano-modulos';
import { CriarEmpresaDto } from './dto/criar-empresa.dto';
import { CriarCobrancaSaasDto } from './dto/cobranca-saas.dto';
import { RegistrarPagamentoSaasDto } from './dto/registrar-pagamento-saas.dto';
import { AnexoFinanceiroDto } from './dto/anexo-financeiro.dto';
import { CriarChamadoSaasDto, AtualizarChamadoSaasDto } from './dto/chamado-saas.dto';
import { AtualizarEmpresaSaasDto } from './dto/atualizar-empresa-saas.dto';
import { CriarPlanoDto, AtualizarPlanoDto } from './dto/criar-plano.dto';
import * as bcrypt from 'bcrypt';
import {consultarComProtecao,lerEmpresasPiloto,lerEmpresaDetalhadaPiloto} from '../common/seguranca/documento-leitura';
import {chavesDocumentosPiloto,sincronizarDocumentoPiloto} from '../common/seguranca/documento-piloto';
import {validarDocumento} from '../varejo/clientes/documento';

// Never allow a new store to shadow platform/admin, public or app routes.
const RESERVED_SLUGS = new Set([
  'saas','api','admin','acessar','login','logout','dashboard','pdv',
  'primeiro-acesso','recuperar-senha','produtos','clientes','funcionarios','categorias',
  'lotes','estoque','financeiro','caixas','vendas','delivery','fiados',
  'vasilhames','fornecedores','relatorios','configuracoes','assets',
  'static','www','health','favicon.ico','robots.txt',
]);

@Injectable()
export class SaasService {
  constructor(private readonly prisma: PrismaService) {}

  private paginaTermos(raw:unknown){const n=Number(raw??1);if(!Number.isSafeInteger(n)||n<1||n>1000000)throw new BadRequestException('Página inválida.');return n;}
  async listarTermos(raw:unknown){
    const pagina=this.paginaTermos(raw);
    const [total,itens]=await this.prisma.$transaction([this.prisma.saasTermo.count(),this.prisma.saasTermo.findMany({orderBy:{id:'desc'},skip:(pagina-1)*20,take:20,include:{_count:{select:{aceites:true}}}})]);
    return {total,itens,pagina,limite:20};
  }
  async publicarTermo(operadorId:string,body:unknown){
    const dto=z.object({titulo:z.string().trim().min(3).max(120),conteudo:z.string().trim().min(20).max(50000)}).strict().safeParse(body);
    if(!dto.success)throw new BadRequestException('Informe título e texto dos termos.');
    return this.prisma.saasTermo.create({data:{...dto.data,operadorId}});
  }
  async listarAceitesTermo(termoId:number,raw:unknown){
    const pagina=this.paginaTermos(raw);
    if(!await this.prisma.saasTermo.findUnique({where:{id:termoId},select:{id:true}}))throw new NotFoundException('Versão não encontrada.');
    const where={termoId};
    const [total,itens]=await this.prisma.$transaction([this.prisma.saasTermoAceite.count({where}),this.prisma.saasTermoAceite.findMany({where,orderBy:[{aceitoEm:'desc'},{empresaId:'asc'},{usuarioId:'asc'}],skip:(pagina-1)*20,take:20})]);
    const empresas=await this.prisma.empresa.findMany({where:{id:{in:[...new Set(itens.map(a=>a.empresaId))]}},select:{id:true,nomeFantasia:true}});
    const nomes=new Map(empresas.map(e=>[e.id,e.nomeFantasia]));
    return {total,pagina,limite:20,itens:itens.map(a=>({...a,empresaNome:nomes.get(a.empresaId)??null}))};
  }


  async listarAvisos(raw:unknown){
    const pagina=Number(raw??1);
    if(!Number.isSafeInteger(pagina)||pagina<1||pagina>1000000)throw new BadRequestException('Página inválida.');
    return this.prisma.$transaction(async tx=>{
      const total=await tx.saasAviso.count();
      const atual=Math.min(pagina,Math.max(1,Math.ceil(total/20)));
      const itens=await tx.saasAviso.findMany({orderBy:[{criadoEm:'desc'},{id:'desc'}],skip:(atual-1)*20,take:20,include:{empresa:{select:{nomeFantasia:true}}}});
      return {itens,total,pagina:atual,limite:20};
    },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
  }
  async criarAviso(operadorId:string,body:unknown){
    const dto=z.object({titulo:z.string().trim().min(3).max(120),mensagem:z.string().trim().min(5).max(2000),categoria:z.enum(['MANUTENCAO','ATUALIZACAO','NOVIDADE','GERAL']),empresaId:z.number().int().positive().nullable(),inicioEm:z.string().datetime().optional(),fimEm:z.string().datetime().nullable().optional()}).strict().safeParse(body);
    if(!dto.success)throw new BadRequestException('Dados do aviso inválidos.');
    const d=dto.data,inicioEm=d.inicioEm?new Date(d.inicioEm):new Date(),fimEm=d.fimEm?new Date(d.fimEm):null;
    if(fimEm&&(fimEm<=inicioEm||fimEm<=new Date()))throw new BadRequestException('O fim deve ser posterior ao início e ao momento atual.');
    if(d.empresaId!==null&&!await this.prisma.empresa.findUnique({where:{id:d.empresaId},select:{id:true}}))throw new NotFoundException('Distribuidora não encontrada.');
    return this.prisma.saasAviso.create({data:{titulo:d.titulo,mensagem:d.mensagem,categoria:d.categoria,empresaId:d.empresaId,inicioEm,fimEm,operadorId}});
  }
  async desativarAviso(id:string){
    if(!z.string().uuid().safeParse(id).success)throw new BadRequestException('Aviso inválido.');
    const r=await this.prisma.saasAviso.updateMany({where:{id},data:{ativo:false}});
    if(!r.count)throw new NotFoundException('Aviso não encontrado.');
    return {id,ativo:false};
  }

  /** Advisory only: database unique constraints handle concurrent registrations. */
  async verificarEnderecoEmpresa(raw: string) {
    const subdominio = raw.trim().toLowerCase();
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(subdominio) || subdominio.length > 60) {
      throw new BadRequestException('Endereço inválido. Use até 60 caracteres: letras minúsculas, números e hífens internos.');
    }
    const existente = await this.prisma.empresa.findFirst({
      where: { OR: [{ slug: subdominio }, { subdominio }] },
      select: { id: true },
    });
    const reservado = RESERVED_SLUGS.has(subdominio);
    if (!existente && !reservado) return { subdominio, disponivel: true, sugestoes: [] as string[] };
    const candidatos = Array.from(new Set([
      subdominio + '-go', subdominio + '-oficial',
      ...Array.from({ length: 24 }, (_, i) => subdominio + (i + 2)),
    ])).filter(s => s.length <= 60 && !RESERVED_SLUGS.has(s));
    const usados = await this.prisma.empresa.findMany({
      where: { OR: [{ slug: { in: candidatos } }, { subdominio: { in: candidatos } }] },
      select: { slug: true, subdominio: true },
    });
    const ocupados = new Set(usados.flatMap(e => [e.slug, e.subdominio]));
    return { subdominio, disponivel: false, sugestoes: candidatos.filter(s => !ocupados.has(s)).slice(0, 3) };
  }

  async criarEmpresa(dto: CriarEmpresaDto, operadorId?:string) {
    const identidade=dto.identidadeVisual===undefined?null:prepararIdentidade(dto.identidadeVisual);
    if(identidade&&!operadorId)throw new BadRequestException('Identidade visual exige operador administrativo identificado.');
    const documento = dto.documento.replace(/\D/g, '');
    const chaves=chavesDocumentosPiloto();
    if(chaves){validarDocumento(documento);if(validarDocumento(dto.cpfResponsavel)?.length!==11)throw new BadRequestException('CPF do responsável inválido.');}
    const subdominio = dto.subdominio.trim().toLowerCase();
    if (RESERVED_SLUGS.has(subdominio)) {
      throw new ConflictException('Esse endereço é reservado pela plataforma Bebfy. Escolha outro identificador.');
    }
    const email = dto.email.trim().toLowerCase();
    if (!/^(?:\d{11}|\d{14})$/.test(documento)) {
      throw new BadRequestException('Documento deve conter 11 dígitos (CPF) ou 14 dígitos (CNPJ).');
    }
    const [existente, usuarioExistente, plano] = await Promise.all([
      this.prisma.empresa.findFirst({
        where: { OR: [{ cnpj: documento }, { subdominio }, { slug: subdominio }] },
      }),
      this.prisma.usuario.findUnique({ where: { email } }),
      this.prisma.plano.findUnique({ where: { id: dto.planoId } }),
    ]);
    if (existente) {
      throw new ConflictException('Empresa já existente com este documento ou subdomínio.');
    }
    if (usuarioExistente) {
      throw new ConflictException('E-mail do responsável já cadastrado.');
    }
    if (!plano) throw new NotFoundException('Plano de assinatura não encontrado.');

    const hash = await bcrypt.hash(dto.senhaInicial, 12);
    return this.prisma.$transaction(async tx => {
      const empresa = await tx.empresa.create({
        data: {
          nomeFantasia: dto.nome,
          razaoSocial: dto.nome,
          cnpj: documento,
          subdominio,
          slug: subdominio,
          planoId: dto.planoId,
          status: StatusEmpresa.EM_TESTE,
          testeAte: new Date(Date.now()+14*86400000),
        },
      });
      if(identidade)await tx.identidadeVisualEmpresa.create({data:{empresaId:empresa.id,...identidade,atualizadoPor:operadorId!}});
      await inicializarCadastros(tx,empresa.id);
      await inicializarUnidades(tx,empresa.id);
      // Plan modules are inherited; EmpresaModulo stores only manual exceptions.
      const config=await tx.configGlobal.create({
        data: {
          empresaId: empresa.id,
          nomeEmpresa: dto.nome,
          cnpj: documento,
          telefone: dto.telefone,
        },
      });
      const responsavel = await tx.funcionario.create({
        data: {
          empresaId: empresa.id,
          nome: dto.nomeResponsavel,
          cpf: dto.cpfResponsavel,
          telefone: dto.telefone,
          cargo: 'PROPRIETARIO',
          codigo: 1,
          usuario: {
            create: {
              email,
              senha: hash,
              primeiroAcesso: true,
              permissoes: [],
              ativo: true,
            },
          },
        },
        select: { id: true, nome: true, cargo: true, codigo: true },
      });
      if(chaves){
        await sincronizarDocumentoPiloto(tx,{empresaId:empresa.id,campo:'EMPRESA',registroId:String(empresa.id)},empresa.cnpj,chaves);
        await sincronizarDocumentoPiloto(tx,{empresaId:empresa.id,campo:'CONFIG_GLOBAL',registroId:config.id},config.cnpj,chaves);
        await sincronizarDocumentoPiloto(tx,{empresaId:empresa.id,campo:'FUNCIONARIO',registroId:responsavel.id},dto.cpfResponsavel,chaves);
      }
      if(operadorId) await tx.saasFinanceiroEvento.create({data:{empresaId:empresa.id,operadorId,acao:'ASSINATURA_CRIADA',descricao:'Plano '+plano.nome+' (#'+plano.id+') · R$ '+plano.precoMensal.toFixed(2)+' / mês · Em teste'}});
      return { empresa, responsavel };
    });
  }

  // Paginate the entire recorded history; do not cap results at the latest 1,000.
  async listarAuditoriaPaginada(query:unknown){
    const {where,orderBy,pagina,limite}=consultaAuditoria(query);
    return this.prisma.$transaction(async tx=>{
      const total=await tx.saasAuditoria.count({where});
      const atual=Math.min(pagina,Math.max(1,Math.ceil(total/limite)));
      const itens=await tx.saasAuditoria.findMany({where,orderBy,skip:(atual-1)*limite,take:limite,
        select:{id:true,operadorId:true,metodo:true,rota:true,campos:true,recursoId:true,criadoEm:true}});
      const porMetodo=await tx.saasAuditoria.groupBy({by:['metodo'],where,_count:{_all:true}});
      const atores=await tx.saasAuditoria.groupBy({by:['operadorId'],where,_count:{_all:true}});
      const ids=[...new Set(itens.map(e=>e.operadorId))];
      const operadores=await tx.saasOperador.findMany({where:{id:{in:ids}},select:{id:true,nome:true,codigo:true}});
      const nomes=new Map(operadores.map(o=>[o.id,o]));
      return {itens:itens.map(e=>({...e,operador:nomes.get(e.operadorId)??null})),total,pagina:atual,limite,
        resumo:{operadores:atores.length,porMetodo:Object.fromEntries(porMetodo.map(g=>[g.metodo,g._count._all]))}};
    },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
  }

  async listarAuditoria() {
    return this.prisma.saasAuditoria.findMany({
      orderBy: { criadoEm: 'desc' }, take: 1000,
      select: { id: true, operadorId: true, metodo: true, rota: true, campos: true, recursoId: true, criadoEm: true },
    });
  }

  async listarMonitoramento() {
    // Snapshot of recorded activity, not a live presence or infrastructure probe.
    const agora=new Date();
    const seteDiasAtras=new Date(agora.getTime()-7*86400000);
    return this.prisma.$transaction(async tx=>{
      const empresas=await tx.empresa.findMany({
        select:{id:true,nomeFantasia:true,slug:true,status:true,inadimplente:true,
          liberacaoFinanceiraAte:true,criadoEm:true,plano:{select:{nome:true}},
          _count:{select:{funcionarios:true,produtos:true,vendas:true,clientes:true}}},
        orderBy:[{nomeFantasia:'asc'},{id:'asc'}],
      });
      const usuarios=await tx.usuario.findMany({
        select:{ativo:true,ultimaAtividadeEm:true,funcionario:{select:{empresaId:true,ativo:true}}},
      });
      const vendas=await tx.venda.groupBy({
        by:['empresaId'],where:{status:'CONCLUIDA',criadoEm:{gte:seteDiasAtras,lte:agora}},_count:{_all:true},
      });
      const porEmpresa=new Map<number,{ativos:number;ultimaAtividade:Date|null;acessosRecentes:number}>();
      for(const usuario of usuarios){
        const id=usuario.funcionario.empresaId;
        const row=porEmpresa.get(id)??{ativos:0,ultimaAtividade:null,acessosRecentes:0};
        if(usuario.ativo&&usuario.funcionario.ativo)row.ativos++;
        if(usuario.ultimaAtividadeEm&&(!row.ultimaAtividade||row.ultimaAtividade<usuario.ultimaAtividadeEm))row.ultimaAtividade=usuario.ultimaAtividadeEm;
        if(usuario.ultimaAtividadeEm&&usuario.ultimaAtividadeEm>=seteDiasAtras)row.acessosRecentes++;
        porEmpresa.set(id,row);
      }
      const vendasPorEmpresa=new Map(vendas.map(v=>[v.empresaId,v._count._all]));
      return empresas.map(e=>({...e,usuariosAtivos:porEmpresa.get(e.id)?.ativos??0,
        usuariosRecentes:porEmpresa.get(e.id)?.acessosRecentes??0,
        ultimoAcesso:porEmpresa.get(e.id)?.ultimaAtividade??null,
        vendasConcluidas7d:vendasPorEmpresa.get(e.id)??0,
        consultadoEm:agora,
      }));
    },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
  }

  async listarEmpresasSuporte() {
    return this.prisma.empresa.findMany({
      select: { id: true, nomeFantasia: true, slug: true, status: true },
      orderBy: { nomeFantasia: 'asc' },
    });
  }

  async listarOperadoresSuporte() {
    return this.prisma.saasOperador.findMany({
      where: { ativo: true }, select: { id: true, nome: true, codigo: true },
      orderBy: { nome: 'asc' },
    });
  }

  async listarAnexosChamado(chamadoId: string) {
    await this.buscarChamado(chamadoId);
    return this.prisma.saasChamadoAnexo.findMany({
      where: { chamadoId },
      select: { id: true, chamadoId: true, nome: true, mime: true, tamanho: true, operadorId: true, criadoEm: true },
      orderBy: { criadoEm: 'desc' },
      take: 100,
    });
  }

  async anexarChamado(chamadoId: string, operadorId: string, file: {
    originalname?: string; size?: number; buffer?: Buffer;
  }) {
    await this.buscarChamado(chamadoId);
    const buffer = file?.buffer;
    if (!buffer?.length || buffer.length > 3 * 1024 * 1024) {
      throw new BadRequestException('Envie um arquivo de até 3 MB.');
    }
    const pdf = buffer.subarray(0, 5).toString('ascii') === '%PDF-';
    const png = buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    const jpg = buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    const mime = pdf ? 'application/pdf' : png ? 'image/png' : jpg ? 'image/jpeg' : null;
    if (!mime) throw new BadRequestException('O suporte aceita somente PDF, JPG e PNG válidos.');
    const ext = pdf ? '.pdf' : png ? '.png' : '.jpg';
    const safeName = (file.originalname || 'evidencia').replace(/[^a-zA-Z0-9._ -]/g, '_').slice(0, 120);
    const nome = safeName.replace(/\.[a-zA-Z0-9]{1,5}$/, '') + ext;
    return this.prisma.$transaction(async tx => {
      const anexo = await tx.saasChamadoAnexo.create({
        data: { chamadoId, operadorId, nome, mime, tamanho: buffer.length, conteudo: buffer },
        select: { id: true, chamadoId: true, nome: true, mime: true, tamanho: true, operadorId: true, criadoEm: true },
      });
      await tx.saasChamadoEvento.create({
        data: { chamadoId, operadorId, acao: 'ANEXO_ADICIONADO', mensagem: 'Evidência anexada: ' + nome },
      });
      await tx.saasChamado.update({ where: { id: chamadoId }, data: { atualizadoEm: new Date() } });
      return anexo;
    });
  }

  async baixarAnexoChamado(chamadoId: string, anexoId: string) {
    const anexo = await this.prisma.saasChamadoAnexo.findFirst({ where: { id: anexoId, chamadoId } });
    if (!anexo) throw new NotFoundException('Anexo de suporte não encontrado.');
    return anexo;
  }

  async listarChamados() {
    return this.prisma.saasChamado.findMany({
      include: { empresa: { select: { id: true, nomeFantasia: true, slug: true } },
        _count: { select: { eventos: true } } },
      orderBy: [{ atualizadoEm: 'desc' }],
      take: 1500,
    });
  }

  async buscarChamado(id: string) {
    const chamado = await this.prisma.saasChamado.findUnique({
      where: { id },
      include: {
        empresa: { select: { id: true, nomeFantasia: true, slug: true } },
        eventos: { orderBy: [{criadoEm:'desc'},{id:'desc'}], take: 500 },
      },
    });
    if (!chamado) throw new NotFoundException('Chamado não encontrado.');
    return chamado;
  }

  async criarChamado(operadorId: string, dto: CriarChamadoSaasDto) {
    if(dto.titulo.trim().length<3||dto.descricao.trim().length<5)throw new BadRequestException('Informe título e descrição válidos.');
    await this.buscarEmpresaPorId(dto.empresaId);
    if (dto.responsavelId) {
      const responsavel = await this.prisma.saasOperador.findFirst({ where: { id: dto.responsavelId, ativo: true } });
      if (!responsavel) throw new BadRequestException('Responsável não encontrado ou inativo.');
    }
    return this.prisma.saasChamado.create({
      data: {
        empresaId: dto.empresaId, titulo: dto.titulo.trim(), descricao: dto.descricao.trim(),
        contatoNome: dto.contatoNome?.trim() || null,
        contatoTelefone: dto.contatoTelefone?.replace(/\D/g, '') || null,
        categoria: dto.categoria || 'DUVIDA',
        prioridade: dto.prioridade || 'NORMAL',
        status: 'PENDENTE', responsavelId: dto.responsavelId || operadorId,
        abertoPorId: operadorId,
        eventos: { create: { operadorId, acao: 'ABERTURA', mensagem: 'Chamado aberto manualmente pelo SaaS Admin.' } },
      },
      include: { empresa: { select: { id: true, nomeFantasia: true, slug: true } } },
    });
  }

  async atualizarChamado(id: string, operadorId: string, dto: AtualizarChamadoSaasDto) {
    return this.prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT "id" FROM "saas_chamados" WHERE "id" = ${id} FOR UPDATE`;
    const atual = await tx.saasChamado.findUnique({ where: { id } });
    if (!atual) throw new NotFoundException('Chamado não encontrado.');
    if (!Object.keys(dto).length) throw new BadRequestException('Nenhuma alteração informada.');
    if (dto.titulo !== undefined && dto.titulo.trim().length < 3) throw new BadRequestException('Título muito curto.');
    if (dto.descricao !== undefined && dto.descricao.trim().length < 5) throw new BadRequestException('Descrição muito curta.');
    if (dto.responsavelId) {
      const responsavel = await this.prisma.saasOperador.findFirst({ where: { id: dto.responsavelId, ativo: true } });
      if (!responsavel) throw new BadRequestException('Responsável não encontrado ou inativo.');
    }
    if ((dto.status??atual.status) === 'RESOLVIDO' && !(dto.solucao!==undefined?dto.solucao?.trim():atual.solucao?.trim())) {
      throw new BadRequestException('Informe a solução antes de resolver a ordem de serviço.');
    }
    const comDev = dto.status === 'COM_DEV' ? true : dto.comDev !== undefined ? dto.comDev : atual.comDev;
    const status = dto.status ?? (comDev && atual.status === 'PENDENTE' ? 'COM_DEV' : atual.status);
    // Resolved/cancelled items no longer remain in a developer queue.
    const devAberto = !['RESOLVIDO', 'CANCELADO'].includes(status) && comDev;
    const finalStatus = status === 'COM_DEV' && !devAberto ? 'EM_ATENDIMENTO' : status;
      const updated = await tx.saasChamado.update({
        where: { id },
        data: {
          ...(dto.titulo !== undefined ? { titulo: dto.titulo.trim() } : {}),
          ...(dto.descricao !== undefined ? { descricao: dto.descricao.trim() } : {}),
          ...(dto.contatoNome !== undefined ? { contatoNome: dto.contatoNome.trim() || null } : {}),
          ...(dto.contatoTelefone !== undefined ? { contatoTelefone: dto.contatoTelefone.replace(/\D/g, '') || null } : {}),
          ...(dto.categoria !== undefined ? { categoria: dto.categoria } : {}),
          ...(dto.prioridade !== undefined ? { prioridade: dto.prioridade } : {}),
          ...(dto.responsavelId !== undefined ? { responsavelId: dto.responsavelId || null } : {}),
          ...(dto.devResponsavel !== undefined ? { devResponsavel: dto.devResponsavel.trim() || null } : {}),
          ...(dto.solucao !== undefined ? { solucao: dto.solucao.trim() || null } : {}),
          status: finalStatus, comDev: devAberto,
          resolvidoEm: finalStatus === 'RESOLVIDO' ? (atual.resolvidoEm ?? new Date()) : null,
        },
      });
      const changes = Object.keys(dto).join(', ');
      await tx.saasChamadoEvento.create({
        data: { chamadoId: id, operadorId, acao: 'ATUALIZACAO', mensagem: 'Campos alterados: ' + changes + (dto.solucao ? ' · Solução: '+dto.solucao.trim() : '') },
      });
      return updated;
    });
  }

  async registrarInteracaoChamado(id: string, operadorId: string, mensagem: string) {
    const existe = await this.prisma.saasChamado.findUnique({ where: { id }, select: { id: true } });
    if (!existe) throw new NotFoundException('Chamado não encontrado.');
    return this.prisma.$transaction(async tx => {
      const evento = await tx.saasChamadoEvento.create({
        data: { chamadoId: id, operadorId, acao: 'INTERACAO_WHATSAPP', mensagem: mensagem.trim() },
      });
      await tx.saasChamado.update({ where: { id }, data: { atualizadoEm: new Date() } });
      return evento;
    });
  }

  // Endpoint de listagem paginada: mantém contrato antigo para dashboard e demais consumidores.
  async listarEmpresasPaginadas(query:unknown){
    const {where,orderBy,pagina,limite}=consultaEmpresas(query);
    return this.prisma.$transaction(async tx=>{
      const total=await tx.empresa.count({where});
      const atual=Math.min(pagina,Math.max(1,Math.ceil(total/limite)));
      const itens=await tx.empresa.findMany({where,orderBy,skip:(atual-1)*limite,take:limite,select:{
        id:true,nomeFantasia:true,razaoSocial:true,cnpj:true,slug:true,subdominio:true,status:true,testeAte:true,inadimplente:true,liberacaoFinanceiraAte:true,planoId:true,plano:true,modulosAtivos:true,criadoEm:true,
        funcionarios:{where:{cargo:'PROPRIETARIO'},orderBy:[{ativo:'desc'},{criadoEm:'asc'},{id:'asc'}],take:1,select:{id:true,nome:true,usuario:{select:{email:true,ativo:true}}}},
        _count:{select:{funcionarios:true,produtos:true,vendas:true,clientes:true}}
      }});
      const k=chavesDocumentosPiloto();
      return {itens:k?await lerEmpresasPiloto(tx,itens,k):itens,total,pagina:atual,limite};
    },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
  }

  async listarEmpresas() {
    return consultarComProtecao(this.prisma,async(tx,k)=>{
    const empresas=await tx.empresa.findMany({
      include: {
        plano: true,
        modulosAtivos: true,
        _count: {
          select: { funcionarios: true, produtos: true, vendas: true },
        },
      },
      orderBy: { criadoEm: 'desc' },
    });
    return k?lerEmpresasPiloto(tx,empresas,k):empresas;
    });
  }

  private async empresaCadastro(tx:Prisma.TransactionClient,id:number) {
    const empresa = await tx.empresa.findUnique({
      where: { id },
      include: {
        plano: true,
        modulosAtivos: true,
        config: true,
        historicoLiberacoes: { orderBy: { criadoEm: 'desc' }, take: 20 },
        funcionarios: {
          where: { cargo: 'PROPRIETARIO' },
          take: 1,
          select: { id: true, codigo: true, nome: true, cpf: true, telefone: true,
            usuario: { select: { email: true, ativo: true } } },
        },
        _count: {
          select: { funcionarios: true, produtos: true, vendas: true, clientes: true },
        },
      },
    });

    if (!empresa) {
      throw new NotFoundException(`Empresa com ID ${id} não encontrada.`);
    }

    return empresa;
  }

  async buscarEmpresaPorId(id:number){
    return consultarComProtecao(this.prisma,async(tx,k)=>{
      const e=await this.empresaCadastro(tx,id);
      return k?lerEmpresaDetalhadaPiloto(tx,e,k):e;
    });
  }

  async editarEmpresa(id: number, dto: AtualizarEmpresaSaasDto) {
    const empresa = await this.empresaCadastro(this.prisma,id);
    const responsavel = empresa.funcionarios[0];
    const chaves=chavesDocumentosPiloto();
    if(chaves){
      if(dto.documento!==undefined&&!validarDocumento(dto.documento))throw new BadRequestException('Documento da empresa inválido.');
      if(dto.cpfResponsavel!==undefined&&validarDocumento(dto.cpfResponsavel)?.length!==11)throw new BadRequestException('CPF do responsável inválido.');
    }
    if ((dto.emailResponsavel || dto.cpfResponsavel || dto.nomeResponsavel || dto.senhaTemporaria) && !responsavel) {
      throw new BadRequestException('Proprietário não localizado; ajuste o cadastro antes de alterar o acesso.');
    }
    if (dto.documento && dto.documento !== empresa.cnpj) {
      const exists = await this.prisma.empresa.findFirst({ where: { cnpj: dto.documento, NOT: { id } } });
      if (exists) throw new ConflictException('Documento já pertence a outra distribuidora.');
    }
    const email = dto.emailResponsavel?.trim().toLowerCase();
    if (email && email !== responsavel?.usuario?.email) {
      const already = await this.prisma.usuario.findUnique({ where: { email } });
      if (already) throw new ConflictException('E-mail já cadastrado em outra conta.');
    }
    return this.prisma.$transaction(async tx => {
      const atualizada=await tx.empresa.update({
        where: { id },
        data: {
          ...(dto.nomeFantasia !== undefined ? { nomeFantasia: dto.nomeFantasia.trim() } : {}),
          ...(dto.razaoSocial !== undefined ? { razaoSocial: dto.razaoSocial.trim() } : {}),
          ...(dto.documento !== undefined ? { cnpj: dto.documento } : {}),
        },
      });
      if(chaves&&dto.documento!==undefined)await sincronizarDocumentoPiloto(tx,{empresaId:id,campo:'EMPRESA',registroId:String(id)},atualizada.cnpj,chaves);
      if (dto.telefone !== undefined || dto.nomeFantasia !== undefined || dto.documento !== undefined) {
        const config=await tx.configGlobal.upsert({
          where: { empresaId: id },
          create: { empresaId: id, nomeEmpresa: dto.nomeFantasia ?? empresa.nomeFantasia,
            cnpj: atualizada.cnpj, telefone: dto.telefone },
          update: {
            ...(dto.nomeFantasia !== undefined ? { nomeEmpresa: dto.nomeFantasia.trim() } : {}),
            ...(dto.documento !== undefined ? { cnpj: dto.documento } : {}),
            ...(dto.telefone !== undefined ? { telefone: dto.telefone } : {}),
          },
        });
        if(chaves&&(dto.documento!==undefined||!empresa.config))await sincronizarDocumentoPiloto(tx,{empresaId:id,campo:'CONFIG_GLOBAL',registroId:config.id},config.cnpj,chaves);
      }
      if (responsavel && (dto.nomeResponsavel !== undefined || dto.cpfResponsavel !== undefined || dto.telefone !== undefined)) {
        const funcionario=await tx.funcionario.update({
          where: { id: responsavel.id,empresaId:id },
          data: {
            ...(dto.nomeResponsavel !== undefined ? { nome: dto.nomeResponsavel.trim() } : {}),
            ...(dto.cpfResponsavel !== undefined ? { cpf: dto.cpfResponsavel } : {}),
            ...(dto.telefone !== undefined ? { telefone: dto.telefone } : {}),
          },
        });
        if(chaves&&dto.cpfResponsavel!==undefined)await sincronizarDocumentoPiloto(tx,{empresaId:id,campo:'FUNCIONARIO',registroId:funcionario.id},funcionario.cpf,chaves);
      }
      if (responsavel?.usuario && (email || dto.senhaTemporaria)) {
        await tx.usuario.update({
          where: { funcionarioId: responsavel.id },
          data: {
            ...(email ? { email } : {}),
            ...(dto.senhaTemporaria ? {
              senha: await bcrypt.hash(dto.senhaTemporaria, 12),
              primeiroAcesso: true, sessaoId: null,
            } : {}),
          },
        });
      }
      return tx.empresa.findUnique({
        where: { id },
        include: { plano: true, modulosAtivos: true, config: true,
          funcionarios: { where: { cargo: 'PROPRIETARIO' }, take: 1,
            select: { id: true, codigo: true, nome: true, cpf: true, telefone: true,
              usuario: { select: { email: true, ativo: true } } } } },
      });
    });
  }

  async configurarRecorrencia(empresaId: number, operadorId: string, recorrente: boolean, diaVencimento: number) {
    await this.buscarEmpresaPorId(empresaId);
    return this.prisma.$transaction(async tx => {
      const config = await tx.saasConfiguracaoCobranca.upsert({
        where: { empresaId },
        create: { empresaId, recorrente, diaVencimento },
        update: { recorrente, diaVencimento },
      });
      await tx.saasFinanceiroEvento.create({
        data: { empresaId, operadorId, acao: 'RECORRENCIA_CONFIGURADA',
          descricao: (recorrente ? 'Ativada' : 'Desativada') + ' a preparação mensal, com vencimento no dia ' + diaVencimento },
      });
      return config;
    });
  }

  async gerarMensalidades(competencia: string, operadorId: string) {
    const [year, month] = competencia.split('-').map(Number);
    if (!Number.isInteger(year) || year < 2020 || year > 2099 || !Number.isInteger(month) || month < 1 || month > 12) {
      throw new BadRequestException('Competência inválida. Use AAAA-MM.');
    }
    const empresas = await this.prisma.empresa.findMany({
      where: { status: 'ATIVA', configuracaoCobrancaSaas: { is: { recorrente: true } } },
      include: { plano: true, configuracaoCobrancaSaas: true },
    });
    let geradas = 0, ignoradas = 0;
    for (const empresa of empresas) {
      const preco = Number(empresa.plano?.precoMensal ?? 0);
      if (!Number.isFinite(preco) || preco <= 0) { ignoradas++; continue; }
      const dia = empresa.configuracaoCobrancaSaas?.diaVencimento ?? 15;
      const vencimento = new Date(Date.UTC(year, month - 1, dia, 12));
      try {
        const existing = await this.prisma.saasMensalidadeGerada.findUnique({
          where: { empresaId_competencia: { empresaId: empresa.id, competencia } },
        });
        if (existing) { ignoradas++; continue; }
        await this.prisma.$transaction(async tx => {
          const charge = await tx.saasCobranca.create({
            data: {
              empresaId: empresa.id,
              referencia: 'Mensalidade ' + competencia,
              valor: preco,
              vencimento,
              observacao: 'Lançamento mensal gerado pelo controle administrativo. Boleto bancário não emitido.',
            },
          });
          await tx.saasMensalidadeGerada.create({
            data: { empresaId: empresa.id, competencia, cobrancaId: charge.id },
          });
          await tx.saasFinanceiroEvento.create({
            data: { empresaId: empresa.id, operadorId, acao: 'MENSALIDADE_GERADA',
              descricao: 'Mensalidade ' + competencia + ': R$ ' + preco.toFixed(2) + ', vencimento dia ' + dia },
          });
        });
        geradas++;
      } catch (e) {
        if ((e as {code?:string})?.code === 'P2002') { ignoradas++; continue; }
        throw e;
      }
    }
    return { competencia, geradas, ignoradas, elegiveis: empresas.length };
  }

  // Consolidated data for the SaaS administrative finance center. All access is
  // guarded by EMPRESAS in the controller; no tenant can call these endpoints.
  async listarFinanceiro() {
    const [empresas, cobrancas] = await Promise.all([
      this.prisma.empresa.findMany({
        select: { id: true, nomeFantasia: true, slug: true, status: true,
          inadimplente: true, liberacaoFinanceiraAte: true,
          configuracaoCobrancaSaas: true,
          plano: { select: { nome: true, precoMensal: true } } },
        orderBy: { nomeFantasia: 'asc' },
      }),
      this.prisma.saasCobranca.findMany({
        include: { pagamentos: { orderBy: { pagoEm: 'desc' } } },
        orderBy: { vencimento: 'desc' },
      }),
    ]);
    // Vencimento é uma data civil: só passa a "vencido" no dia seguinte
    // ao prazo, no fuso comercial brasileiro (não à meia-noite UTC).
    const hoje = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(new Date());
    const resultado = cobrancas.map(c => {
      const valorCentavos = Math.round(Number(c.valor) * 100);
      const recebidoCentavos = c.pagamentos.length
        ? c.pagamentos.reduce((sum, p) => sum + Math.round(Number(p.valor) * 100), 0)
        : c.pagoEm ? valorCentavos : 0;
      const saldoCentavos = Math.max(0, valorCentavos - recebidoCentavos);
      const status = saldoCentavos === 0 ? 'PAGO'
        : c.vencimento.toISOString().slice(0, 10) < hoje ? 'VENCIDO'
        : recebidoCentavos ? 'PARCIAL' : 'PENDENTE';
      return { ...c, valor: Number(c.valor), recebido: recebidoCentavos / 100,
        saldo: saldoCentavos / 100, status,
        pagamentos: c.pagamentos.map(p => ({ ...p, valor: Number(p.valor) })) };
    });
    return { empresas, cobrancas: resultado };
  }

  async historicoFinanceiro(empresaId: number) {
    await this.buscarEmpresaPorId(empresaId);
    return this.prisma.saasFinanceiroEvento.findMany({
      where: { empresaId }, orderBy: { criadoEm: 'desc' }, take: 100,
    });
  }

  async registrarPagamento(empresaId: number, cobrancaId: string, operadorId: string, dto: RegistrarPagamentoSaasDto) {
    const pagoEm = new Date(dto.pagoEm);
    if (Number.isNaN(pagoEm.getTime()) || pagoEm.getTime() > Date.now() + 86400000) {
      throw new BadRequestException('Data de pagamento inválida.');
    }
    if (!dto.forma.trim()) throw new BadRequestException('Informe a forma de pagamento.');
    const valorCentavos = Math.round(dto.valor * 100);
    if (!Number.isSafeInteger(valorCentavos) || valorCentavos <= 0) throw new BadRequestException('Valor inválido.');
    return this.prisma.$transaction(async tx => {
      // Row lock prevents concurrent payment requests from exceeding the charge.
      await tx.$queryRaw`SELECT "id" FROM "saas_cobrancas"
        WHERE "id" = ${cobrancaId} AND "empresaId" = ${empresaId} FOR UPDATE`;
      const cobranca = await tx.saasCobranca.findFirst({
        where: { id: cobrancaId, empresaId },
        include: { pagamentos: true },
      });
      if (!cobranca) throw new NotFoundException('Cobrança não encontrada nesta distribuidora.');
      if (cobranca.pagoEm && !cobranca.pagamentos.length) {
        throw new ConflictException('Cobrança já quitada no controle anterior. Não registre pagamento duplicado.');
      }
      const totalCentavos = Math.round(Number(cobranca.valor) * 100);
      const recebido = cobranca.pagamentos.reduce((n, p) => n + Math.round(Number(p.valor) * 100), 0);
      if (valorCentavos > totalCentavos - recebido) {
        throw new BadRequestException('Pagamento excede o saldo restante da cobrança.');
      }
      const pagamento = await tx.saasPagamento.create({
        data: { cobrancaId, valor: dto.valor, pagoEm, forma: dto.forma.trim(),
          observacao: dto.observacao?.trim() || null, operadorId },
      });
      if (recebido + valorCentavos === totalCentavos) {
        await tx.saasCobranca.update({ where: { id: cobrancaId }, data: { pagoEm } });
      }
      await tx.saasFinanceiroEvento.create({
        data: { empresaId, operadorId, acao: 'PAGAMENTO_REGISTRADO',
          descricao: 'Pagamento de R$ ' + dto.valor.toFixed(2) + ' registrado na cobrança ' + cobranca.referencia },
      });
      return { ...pagamento, valor: Number(pagamento.valor) };
    });
  }

  async listarAnexosFinanceiros(empresaId: number) {
    await this.buscarEmpresaPorId(empresaId);
    return this.prisma.saasAnexoFinanceiro.findMany({
      where: { empresaId },
      select: { id: true, empresaId: true, cobrancaId: true, tipo: true, nome: true,
        mime: true, tamanho: true, operadorId: true, criadoEm: true },
      orderBy: { criadoEm: 'desc' },
      take: 200,
    });
  }

  async anexarFinanceiro(empresaId: number, operadorId: string, dto: AnexoFinanceiroDto, file: {
    originalname?: string; mimetype?: string; size?: number; buffer?: Buffer;
  }) {
    await this.buscarEmpresaPorId(empresaId);
    if (!file?.buffer?.length || !file.size || file.size > 2 * 1024 * 1024) {
      throw new BadRequestException('O arquivo deve ter até 2 MB.');
    }
    const buffer = file.buffer;
    const pdf = buffer.subarray(0, 5).toString('ascii') === '%PDF-';
    const png = buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    const jpg = buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    const mime = pdf ? 'application/pdf' : png ? 'image/png' : jpg ? 'image/jpeg' : null;
    if (!mime) throw new BadRequestException('Envie um arquivo PDF, PNG ou JPG válido.');
    if (dto.cobrancaId) {
      const belongs = await this.prisma.saasCobranca.findFirst({
        where: { id: dto.cobrancaId, empresaId }, select: { id: true },
      });
      if (!belongs) throw new BadRequestException('Cobrança não pertence a esta distribuidora.');
    }
    const ext = pdf ? '.pdf' : png ? '.png' : '.jpg';
    const supplied = (file.originalname || 'documento').replace(/[\/\\\x00-\x1f]/g, '_').trim().slice(0, 140);
    const base = supplied.replace(/\.[a-zA-Z0-9]{1,5}$/, '').replace(/[^\p{L}\p{N} ._()-]/gu, '_') || 'documento';
    const name = base + ext;
    return this.prisma.$transaction(async tx => {
      const created = await tx.saasAnexoFinanceiro.create({
        data: { empresaId, operadorId, cobrancaId: dto.cobrancaId ?? null,
          tipo: dto.tipo, nome: name, mime, tamanho: buffer.length, conteudo: buffer },
        select: { id: true, empresaId: true, cobrancaId: true, tipo: true, nome: true,
          mime: true, tamanho: true, operadorId: true, criadoEm: true },
      });
      await tx.saasFinanceiroEvento.create({
        data: { empresaId, operadorId, acao: 'ANEXO_FINANCEIRO',
          descricao: dto.tipo + ': ' + name },
      });
      return created;
    });
  }

  async baixarAnexoFinanceiro(empresaId: number, anexoId: string) {
    const file = await this.prisma.saasAnexoFinanceiro.findFirst({
      where: { id: anexoId, empresaId },
    });
    if (!file) throw new NotFoundException('Anexo financeiro não encontrado.');
    return file;
  }

  async listarCobrancas(empresaId: number) {
    await this.buscarEmpresaPorId(empresaId);
    return this.prisma.saasCobranca.findMany({
      where: { empresaId }, orderBy: { vencimento: 'desc' },
      take: 200,
    });
  }

  async criarCobranca(empresaId: number, dto: CriarCobrancaSaasDto, operadorId?: string) {
    await this.buscarEmpresaPorId(empresaId);
    const data = new Date(dto.vencimento);
    if (Number.isNaN(data.getTime())) throw new BadRequestException('Vencimento inválido.');
    return this.prisma.$transaction(async tx => {
      const cobranca = await tx.saasCobranca.create({
        data: {
          empresaId, referencia: dto.referencia.trim(), valor: dto.valor,
          vencimento: data, linhaDigitavel: dto.linhaDigitavel?.trim() || null,
          observacao: dto.observacao?.trim() || null,
        },
      });
      if (operadorId) await tx.saasFinanceiroEvento.create({
        data: { empresaId, operadorId, acao: 'COBRANCA_CRIADA',
          descricao: 'Cobrança ' + cobranca.referencia + ' no valor de R$ ' + dto.valor.toFixed(2) },
      });
      return cobranca;
    });
  }

  async marcarPagamento(empresaId: number, cobrancaId: string, pago: boolean, operadorId?: string) {
    return this.prisma.$transaction(async tx => {
    // Same lock as registrarPagamento: do not mix legacy settlement and detailed payments.
    await tx.$queryRaw`SELECT "id" FROM "saas_cobrancas" WHERE "id" = ${cobrancaId} AND "empresaId" = ${empresaId} FOR UPDATE`;
    const existing = await tx.saasCobranca.findFirst({
      where: { id: cobrancaId, empresaId }, include: { pagamentos: true },
    });
    if (!existing) throw new NotFoundException('Cobrança não encontrada nesta distribuidora.');
    if (existing.pagamentos.length) {
      throw new ConflictException('Essa cobrança possui pagamentos detalhados. Use o controle financeiro para registrar novos pagamentos.');
    }
    if(Boolean(existing.pagoEm)===pago)return existing;
      const changed = await tx.saasCobranca.update({
        where: { id: cobrancaId }, data: { pagoEm: pago ? new Date() : null },
      });
      if (operadorId) await tx.saasFinanceiroEvento.create({
        data: { empresaId, operadorId, acao: pago ? 'QUITACAO_MANUAL' : 'ESTORNO_MANUAL',
          descricao: (pago ? 'Quitação manual registrada: ' : 'Quitação manual desfeita: ') + existing.referencia },
      });
      return changed;
    });
  }

  async definirInadimplencia(id: number, inadimplente: boolean, operadorId?: string) {
    await this.buscarEmpresaPorId(id);
    return this.prisma.$transaction(async tx => {
      const empresa = await tx.empresa.update({
        where: { id }, data: { inadimplente, liberacaoFinanceiraAte: null },
      });
      if (operadorId) await tx.saasFinanceiroEvento.create({
        data: { empresaId: id, operadorId,
          acao: inadimplente ? 'BLOQUEIO_FINANCEIRO' : 'DESBLOQUEIO_FINANCEIRO',
          descricao: inadimplente ? 'Bloqueio por inadimplência aplicado' : 'Bloqueio financeiro removido' },
      });
      return empresa;
    });
  }

  async liberarTemporariamente(id: number, operadorId: string, dias: number, motivo: string) {
    if (!Number.isInteger(dias) || dias < 1 || dias > 90) throw new BadRequestException('Escolha de 1 a 90 dias.');
    if (!motivo?.trim() || motivo.trim().length < 8) throw new BadRequestException('Informe justificativa de no mínimo 8 caracteres.');
    return this.prisma.$transaction(async tx => {
    // Serialize extensions with other writes to the same company row.
    await tx.$queryRaw`SELECT "id" FROM "empresas" WHERE "id" = ${id} FOR UPDATE`;
    const empresa = await tx.empresa.findUnique({where:{id},select:{inadimplente:true,status:true,liberacaoFinanceiraAte:true}});
    if(!empresa)throw new NotFoundException('Distribuidora não encontrada.');
    if (!empresa.inadimplente) throw new BadRequestException('Essa empresa não está marcada como inadimplente.');
    if (!['ATIVA', 'EM_TESTE'].includes(empresa.status)) throw new BadRequestException('Empresa suspensa ou cancelada não pode receber liberação financeira.');
    const base = empresa.liberacaoFinanceiraAte && empresa.liberacaoFinanceiraAte.getTime() > Date.now() ? empresa.liberacaoFinanceiraAte.getTime() : Date.now();
    const liberadoAte = new Date(base + dias * 24 * 60 * 60 * 1000);
      await tx.saasLiberacaoAcesso.create({
        data: { empresaId: id, operadorId, dias, motivo: motivo.trim(), liberadoAte },
      });
      await tx.saasFinanceiroEvento.create({
        data: { empresaId: id, operadorId, acao: 'LIBERACAO_TEMPORARIA',
          descricao: dias + ' dias até ' + liberadoAte.toISOString() + ' · ' + motivo.trim() },
      });
      return tx.empresa.update({ where: { id }, data: { liberacaoFinanceiraAte: liberadoAte } });
    });
  }

  async definirPrazoTeste(id:number, operadorId:string, dias:number, motivo:string) {
    if(!Number.isInteger(dias)||dias<1||dias>90||typeof motivo!=='string'||motivo.trim().length<8||motivo.length>500)throw new BadRequestException('Informe 1 a 90 dias e justificativa de 8 a 500 caracteres.');
    return this.prisma.$transaction(async tx=>{
      await tx.$queryRaw`SELECT id FROM empresas WHERE id=${id} FOR UPDATE`;
      const e=await tx.empresa.findUnique({where:{id}});
      if(!e)throw new NotFoundException('Distribuidora não encontrada.');
      if(e.status!=='EM_TESTE')throw new BadRequestException('A empresa deve estar em teste.');
      const testeAte=new Date(Math.max(Date.now(),e.testeAte?.getTime()??0)+dias*86400000);
      await tx.saasFinanceiroEvento.create({data:{empresaId:id,operadorId,acao:'PRORROGACAO_TESTE',descricao:testeAte.toISOString()+' · '+motivo.trim()}});
      return tx.empresa.update({where:{id},data:{testeAte}});
    });
  }

  async historicoAssinatura(empresaId:number,paginaRaw:unknown){
    const pagina=Number(paginaRaw??1);
    if(!Number.isSafeInteger(pagina)||pagina<1||pagina>1000000)throw new BadRequestException('Página inválida.');
    return this.prisma.$transaction(async tx=>{
      const empresa=await tx.empresa.findUnique({where:{id:empresaId},select:{id:true,status:true,testeAte:true,plano:{select:{id:true,nome:true,precoMensal:true}}}});
      if(!empresa)throw new NotFoundException('Distribuidora não encontrada.');
      const where={empresaId,acao:{in:['ASSINATURA_CRIADA','ASSINATURA_PLANO_ALTERADO','ASSINATURA_STATUS_ALTERADO','PRORROGACAO_TESTE']}};
      const total=await tx.saasFinanceiroEvento.count({where});
      const atual=Math.min(pagina,Math.max(1,Math.ceil(total/20)));
      const itens=await tx.saasFinanceiroEvento.findMany({where,orderBy:[{criadoEm:'desc'},{id:'desc'}],skip:(atual-1)*20,take:20});
      const operadores=await tx.saasOperador.findMany({where:{id:{in:[...new Set(itens.map(i=>i.operadorId))]}},select:{id:true,nome:true}});
      const nomes=new Map(operadores.map(o=>[o.id,o.nome]));
      return {empresa,total,pagina:atual,limite:20,itens:itens.map(i=>({...i,operadorNome:nomes.get(i.operadorId)??null}))};
    },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
  }

  async alterarStatusEmpresa(id: number, status: StatusEmpresa, operadorId?:string, motivo?:string) {
    return this.prisma.$transaction(async tx=>{
      await tx.$queryRaw`SELECT id FROM empresas WHERE id=${id} FOR UPDATE`;
      const atual=await tx.empresa.findUnique({where:{id}});
      if(!atual)throw new NotFoundException('Distribuidora não encontrada.');
      if(atual.status===status)return atual;
      if(status==='CANCELADA'&&(!motivo||motivo.trim().length<8||motivo.length>500))throw new BadRequestException('Informe o motivo do cancelamento (8 a 500 caracteres).');
      const empresa=await tx.empresa.update({where:{id},data:{status,...(status==='EM_TESTE'?{testeAte:new Date(Date.now()+14*86400000)}:{})}});
      if(operadorId)await tx.saasFinanceiroEvento.create({data:{empresaId:id,operadorId,acao:'ASSINATURA_STATUS_ALTERADO',descricao:atual.status+' → '+status+(motivo?.trim()?' · '+motivo.trim():'')}});
      return empresa;
    });
  }

  // MODULOS permission grants only entitlement data, not private client records.
  async listarVisaoModulos() {
    const empresas=await this.prisma.empresa.findMany({
      select:{id:true,nomeFantasia:true,slug:true,status:true,planoId:true,
        plano:{select:{id:true,nome:true,modulosPadrao:true}},
        modulosAtivos:{select:{modulo:true,ativo:true}}},
      orderBy:[{nomeFantasia:'asc'},{id:'asc'}],
    });
    return empresas.map(e=>({...e,efetivos:resolverModulos(e)}));
  }

  async restaurarModuloEmpresa(empresaId:number,modulo:string) {
    if (!Object.values(NomeModulo).includes(modulo as NomeModulo)) throw new BadRequestException('Módulo inválido.');
    const key=modulo as NomeModulo;
    return this.prisma.$transaction(async tx=>{
      const empresa=await tx.empresa.findUnique({where:{id:empresaId},select:{id:true}});
      if(!empresa)throw new NotFoundException('Distribuidora não encontrada.');
      const relevante=key==='MULTI_DEPOSITOS'||key==='ESTOQUE_LOTES';
      await lockEmpresaDepositos(tx,empresaId);
      const antes=relevante?await acessoDepositos(tx,empresaId):false;
      await tx.empresaModulo.deleteMany({where:{empresaId,modulo:key}});
      if(relevante)await protegerTransicaoDepositos(tx,empresaId,antes);
      await protegerReservasAtacado(tx,empresaId);
      const atual=await tx.empresa.findUniqueOrThrow({where:{id:empresaId},select:{
        plano:{select:{modulosPadrao:true}},modulosAtivos:{select:{modulo:true,ativo:true}},
      }});
      return {modulo:key,ativo:resolverModulos(atual)[key]};
    });
  }

  async listarDescricoesModulos() {
    return this.prisma.saasModuloDescricao.findMany();
  }

  async personalizarModulo(modulo: string, dto: {nome:string;descricao:string}) {
    if (!Object.values(NomeModulo).includes(modulo as NomeModulo)) {
      throw new BadRequestException('Módulo não pertence ao catálogo fixo.');
    }
    const key=modulo as NomeModulo;
    return this.prisma.saasModuloDescricao.upsert({
      where: { modulo: key },
      create: { modulo: key, nome: dto.nome.trim(), descricao: dto.descricao.trim() },
      update: { nome: dto.nome.trim(), descricao: dto.descricao.trim() },
    });
  }

  async alternarModuloEmpresa(empresaId: number, modulo: NomeModulo, ativo: boolean) {
    await this.buscarEmpresaPorId(empresaId);
    if (ativo && !MODULOS_IMPLEMENTADOS.includes(modulo)) throw new BadRequestException('Módulo ainda não disponível para operação.');

    return this.prisma.$transaction(async tx=>{
      await lockEmpresaDepositos(tx,empresaId);
      const relevante=modulo==='MULTI_DEPOSITOS'||modulo==='ESTOQUE_LOTES';
      const antes=relevante?await acessoDepositos(tx,empresaId):false;
      const registro=await tx.empresaModulo.upsert({where:{empresaId_modulo:{empresaId,modulo}},update:{ativo},create:{empresaId,modulo,ativo}});
      if(relevante){
        await protegerTransicaoDepositos(tx,empresaId,antes);
        if(modulo==='MULTI_DEPOSITOS'&&ativo&&!await acessoDepositos(tx,empresaId))throw new BadRequestException('Ative o módulo de lotes antes de múltiplos depósitos.');
      }
      await protegerReservasAtacado(tx,empresaId);
      return registro;
    });
  }

  async criarPlano(dto: CriarPlanoDto) {
    const modulos = dto.modulosPadrao ?? MODULOS_PADRAO[dto.tipo];
    if (modulos.some(m => !MODULOS_IMPLEMENTADOS.includes(m))) throw new BadRequestException('Selecione apenas módulos disponíveis.');
    return this.prisma.plano.create({
      data: { nome: dto.nome, tipo: dto.tipo, precoMensal: dto.precoMensal, modulosPadrao: modulos },
    });
  }

  async atualizarPlano(id: number, dto: AtualizarPlanoDto) {
    const existe = await this.prisma.plano.findUnique({ where: { id } });
    if (!existe) throw new NotFoundException('Plano não encontrado.');
    if (dto.modulosPadrao?.some(m => !MODULOS_IMPLEMENTADOS.includes(m))) throw new BadRequestException('Selecione apenas módulos disponíveis.');
    return this.prisma.$transaction(async tx=>{
      const empresas=dto.modulosPadrao!==undefined?await tx.empresa.findMany({where:{planoId:id},select:{id:true},orderBy:{id:'asc'}}):[];
      const anteriores=new Map<number,boolean>();
      for(const e of empresas){await lockEmpresaDepositos(tx,e.id);anteriores.set(e.id,await acessoDepositos(tx,e.id));}
      const plano=await tx.plano.update({where:{id},data:{...(dto.nome!==undefined?{nome:dto.nome}:{}),...(dto.tipo!==undefined?{tipo:dto.tipo}:{}),...(dto.precoMensal!==undefined?{precoMensal:dto.precoMensal}:{}),...(dto.modulosPadrao!==undefined?{modulosPadrao:dto.modulosPadrao}:{})}});
      for(const [empresaId,antes] of anteriores){await protegerTransicaoDepositos(tx,empresaId,antes);await protegerReservasAtacado(tx,empresaId);}
      return plano;
    });
  }

  // Counts are aggregated in the database; PLANOS operators do not need
  // access to private tenant details to see their commercial portfolio.
  async listarPlanos() {
    return this.prisma.$transaction(async tx => {
      const planos = await tx.plano.findMany({orderBy: [{precoMensal:'asc'},{id:'asc'}]});
      const grupos = await tx.empresa.groupBy({
        by: ['planoId','status'],
        where: {planoId:{not:null}},
        _count: {_all:true},
      });
      const porPlano = new Map<number,{ATIVA:number;EM_TESTE:number;SUSPENSA:number;CANCELADA:number}>();
      for (const grupo of grupos) {
        if (grupo.planoId === null) continue;
        const contagem = porPlano.get(grupo.planoId) ?? {ATIVA:0,EM_TESTE:0,SUSPENSA:0,CANCELADA:0};
        contagem[grupo.status] = grupo._count._all;
        porPlano.set(grupo.planoId,contagem);
      }
      return planos.map(plano => {
        const contagem = porPlano.get(plano.id) ?? {ATIVA:0,EM_TESTE:0,SUSPENSA:0,CANCELADA:0};
        return {...plano, resumo: {
          total: Object.values(contagem).reduce((a,b)=>a+b,0),
          ativas:contagem.ATIVA, emTeste:contagem.EM_TESTE,
          suspensas:contagem.SUSPENSA, canceladas:contagem.CANCELADA,
        }};
      });
    },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
  }

  async alterarPlanoEmpresa(empresaId: number, planoId: number, operadorId?:string) {
    await this.buscarEmpresaPorId(empresaId);

    const plano = await this.prisma.plano.findUnique({
      where: { id: planoId },
    });

    if (!plano) {
      throw new NotFoundException(`Plano com ID ${planoId} não encontrado.`);
    }

    return this.prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM empresas WHERE id=${empresaId} FOR UPDATE`;
      const atual = await tx.empresa.findUniqueOrThrow({where:{id:empresaId},select:{planoId:true,plano:{select:{nome:true,precoMensal:true}}}});
      // A plan switch deliberately resets old entitlements, including add-ons.
      const antes=await acessoDepositos(tx,empresaId);
      if(atual.planoId !== planoId){
        await tx.empresaModulo.deleteMany({where:{empresaId}});
        if(operadorId)await tx.saasFinanceiroEvento.create({data:{empresaId,operadorId,acao:'ASSINATURA_PLANO_ALTERADO',descricao:(atual.plano?atual.plano.nome+' (#'+atual.planoId+') · R$ '+atual.plano.precoMensal.toFixed(2):'Sem plano')+' → '+plano.nome+' (#'+plano.id+') · R$ '+plano.precoMensal.toFixed(2)+' / mês'}});
      }
      const empresa=await tx.empresa.update({where:{id:empresaId},data:{planoId},include:{plano:true,modulosAtivos:true}});
      await protegerTransicaoDepositos(tx,empresaId,antes);await protegerReservasAtacado(tx,empresaId);return empresa;
    });
  }
}
