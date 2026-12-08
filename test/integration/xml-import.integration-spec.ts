import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { randomUUID,randomBytes } from 'node:crypto';
import {abrirDocumento,protegerDocumento} from '../../src/common/seguranca/documento-criptografia';
import {chavesDocumentosPiloto} from '../../src/common/seguranca/documento-piloto';
import { ImportacaoXmlService } from '../../src/produtos/importacao-xml/importacao-xml.service';

const xml = (quantity='6', cnpjDest='11222333000181',emitente='44333222000177',chave='3'.repeat(44)) => `<?xml version="1.0" encoding="UTF-8"?>
<nfeProc xmlns="http://www.portalfiscal.inf.br/nfe">
<NFe><infNFe Id="NFe${chave}">
<ide><mod>55</mod><nNF>1427</nNF><dhEmi>2026-11-09T10:15:00-03:00</dhEmi></ide>
<emit><CNPJ>${emitente}</CNPJ><xNome>Fornecedor QA</xNome></emit>
<dest><CNPJ>${cnpjDest}</CNPJ></dest>
<det nItem="1"><prod><cProd>ABC-1</cProd><cEAN>7891234567890</cEAN><xProd>Cerveja 350ml</xProd><qCom>${quantity}</qCom><vUnCom>4.50</vUnCom></prod></det>
<total><ICMSTot><vNF>27.00</vNF></ICMSTot></total>
</infNFe></NFe>
</nfeProc>`;

function fixture({ duplicate=false, companyCnpj='11222333000181' }={}) {
 const prisma:any = {
  empresa: {findUnique:vi.fn().mockResolvedValue({cnpj:companyCnpj})},
  $queryRaw:vi.fn().mockResolvedValue([]),fornecedor:{findFirst:vi.fn().mockResolvedValue(null)},
  notaFiscal:{findUnique:vi.fn().mockResolvedValue(duplicate?{id:'existing'}:null)},
  produto:{findMany:vi.fn().mockResolvedValue([{id:19,nome:'Cerveja 350ml',codigoBarras:'7891234567890',estoqueAtual:10}])},
 };
 return { service: new ImportacaoXmlService(prisma), prisma };
}

describe('Importação de NF-e XML sem integração externa', () => {
 it('lê nota modelo 55, sugere associação por EAN e não grava estoque na prévia', async () => {
  const { service,prisma }=fixture();
  const result=await service.preview(1,xml());
  expect(result.numero).toBe('1427');
  expect(result.valor).toBe(27);
  expect(result.fornecedor.razaoSocial).toBe('Fornecedor QA');
  expect(result.itens[0]).toMatchObject({quantidade:6,valorUnitario:4.5,produtoSugeridoId:19});
  expect(prisma.produto.findMany).toHaveBeenCalledOnce();
  expect(prisma.produto.update).toBeUndefined();
 });
 it('rejeita XML com entidades externas',async()=>{
  const {service}=fixture();
  await expect(service.preview(1,'<!DOCTYPE a [<!ENTITY secret SYSTEM "file:///etc/passwd">]>'+xml())).rejects.toBeInstanceOf(BadRequestException);
 });
 it('impede importação de nota já cadastrada para a empresa',async()=>{
  const {service}=fixture({duplicate:true});
  await expect(service.preview(1,xml())).rejects.toBeInstanceOf(ConflictException);
 });
 it('impede XML destinado a outro CNPJ',async()=>{
  const {service}=fixture();
  await expect(service.preview(1,xml('6','99000199000199'))).rejects.toBeInstanceOf(BadRequestException);
 });
 it('rejeita quantidade fracionária para evitar distorção do estoque',async()=>{
  const {service}=fixture();
  await expect(service.preview(1,xml('2.5'))).rejects.toBeInstanceOf(BadRequestException);
 });
 it('não permite confirmar a NF-e sem mapear todos os produtos',async()=>{
  const {service}=fixture();
  await expect(service.confirmar(1,{xml:xml(),mapeamentos:[]})).rejects.toBeInstanceOf(BadRequestException);
 });
 it('confirma a importação atomicamente no banco e cria a conta a pagar',async()=>{
  const db=new PrismaClient();
  await db.$connect();
  let empresaId=0;
  try {
   const tenant='qa-xml-'+randomUUID().slice(0,9);
   const empresa=await db.empresa.create({data:{
    nomeFantasia:'Loja integração XML',slug:tenant,subdominio:tenant,cnpj:'11222333000181',
   }});
   empresaId=empresa.id;
   const produto=await db.produto.create({data:{
    empresaId,nome:'Cerveja 350ml',codigoBarras:'7891234567890',estoqueAtual:7,
   }});
   const service=new ImportacaoXmlService(db as any);
   const result=await service.confirmar(empresaId,{
    xml:xml(),mapeamentos:[{indice:0,produtoId:produto.id}],
    gerarContaPagar:true,vencimento:'2026-12-10T12:00:00.000Z',
   });
   expect(result).toMatchObject({numeroNota:'1427',itensImportados:1,contaPagarCriada:true});
   const saldo=await db.produto.findUnique({where:{id:produto.id}});
   expect(saldo?.estoqueAtual).toBe(13);
   const movimento=await db.movimentacaoEstoque.findFirst({where:{empresaId,produtoId:produto.id}});
   expect(movimento?.quantidade).toBe(6);
   const pagar=await db.contaPagar.findFirst({where:{empresaId,notaFiscalId:result.notaFiscalId}});
   expect(Number(pagar?.valor)).toBe(27);
   await expect(service.confirmar(empresaId,{
    xml:xml(),mapeamentos:[{indice:0,produtoId:produto.id}],gerarContaPagar:false,
   })).rejects.toBeInstanceOf(ConflictException);
   expect((await db.produto.findUnique({where:{id:produto.id}}))?.estoqueAtual).toBe(13);
  } finally {
   if(empresaId){
    const ids=(await db.notaFiscal.findMany({where:{empresaId},select:{id:true}})).map(n=>n.id);
    await db.itemNotaFiscal.deleteMany({where:{notaFiscalId:{in:ids}}});
    await db.contaPagar.deleteMany({where:{empresaId}});
    await db.notaFiscal.deleteMany({where:{empresaId}});
    await db.movimentacaoEstoque.deleteMany({where:{empresaId}});
    await db.produto.deleteMany({where:{empresaId}});
    await db.fornecedor.deleteMany({where:{empresaId}});
    await db.empresa.deleteMany({where:{id:empresaId}});
   }
   await db.$disconnect();
  }
 },60000);

});

describe('Importação XML: documentos protegidos no piloto',()=>{
 it('mantém prévia sem escrita, sincroniza fornecedores novos e legados, e reverte conflitos',async()=>{
  const db=new PrismaClient();let empresaId=0;
  vi.stubEnv('NODE_ENV','test');vi.stubEnv('BEBFY_DOCUMENTOS_PILOTO','true');
  vi.stubEnv('BEBFY_DOCUMENTOS_VERSAO','qa-v1');
  vi.stubEnv('BEBFY_DOCUMENTOS_CHAVE',randomBytes(32).toString('hex'));
  vi.stubEnv('BEBFY_DOCUMENTOS_INDICE',randomBytes(32).toString('hex'));
  try{
   empresaId=(await db.empresa.create({data:{nomeFantasia:'XML piloto QA',slug:'xml-piloto-'+randomUUID(),cnpj:'11222333000181'}})).id;
   const produto=await db.produto.create({data:{empresaId,nome:'Produto QA',estoqueAtual:7}});
   const service=new ImportacaoXmlService(db as any);
   const emitente='04252011000110',legado='11222333000181';
   const entrada=(doc:string,chave:string)=>({xml:xml('6','11222333000181',doc,chave),mapeamentos:[{indice:0,produtoId:produto.id}],gerarContaPagar:false});
   const a=entrada(emitente,'4'.repeat(44));
   await service.preview(empresaId,a.xml);
   expect(await db.fornecedor.count({where:{empresaId}})).toBe(0);
   expect(await db.documentoProtegido.count({where:{empresaId}})).toBe(0);
   await service.confirmar(empresaId,a);
   const f=await db.fornecedor.findFirstOrThrow({where:{empresaId,cnpj:emitente}});
   const s={empresaId,campo:'FORNECEDOR' as const,registroId:f.id};
   const protegido=await db.documentoProtegido.findUniqueOrThrow({where:{empresaId_campo_registroId:s}});
   expect(abrirDocumento(protegido.envelope,s,chavesDocumentosPiloto()!)).toBe(emitente);
   const antigo=await db.fornecedor.create({data:{empresaId,cnpj:legado,razaoSocial:'Fornecedor legado QA'}});
   const b=entrada(legado,'5'.repeat(44));
   await service.confirmar(empresaId,b);
   const sl={empresaId,campo:'FORNECEDOR' as const,registroId:antigo.id};
   const pl=await db.documentoProtegido.findUniqueOrThrow({where:{empresaId_campo_registroId:sl}});
   expect(abrirDocumento(pl.envelope,sl,chavesDocumentosPiloto()!)).toBe(legado);
   expect(await db.fornecedor.count({where:{empresaId}})).toBe(2);
   await expect(service.confirmar(empresaId,a)).rejects.toBeInstanceOf(ConflictException);
   await expect(service.confirmar(empresaId,entrada('11111111111111','6'.repeat(44)))).rejects.toBeInstanceOf(BadRequestException);
   const docConflito='11444777000161';
   const sc={empresaId,campo:'FORNECEDOR' as const,registroId:'qa-conflito'};
   await db.documentoProtegido.create({data:{...sc,escopoIndice:empresaId,...protegerDocumento(docConflito,sc,chavesDocumentosPiloto()!)}});
   await expect(service.confirmar(empresaId,entrada(docConflito,'7'.repeat(44)))).rejects.toBeInstanceOf(ConflictException);
   expect(await db.fornecedor.count({where:{empresaId}})).toBe(2);
   expect(await db.notaFiscal.count({where:{empresaId}})).toBe(2);
   expect((await db.produto.findUniqueOrThrow({where:{id:produto.id}})).estoqueAtual).toBe(19);
   // Strict preview and confirmation require both authenticated source documents.
   const strict=entrada(emitente,'8'.repeat(44));
   vi.stubEnv('BEBFY_DOCUMENTOS_LEITURA_ESTRITA','true');
   await expect(service.preview(empresaId,strict.xml)).rejects.toThrow('Documento protegido indisponível');
   const es={empresaId,campo:'EMPRESA' as const,registroId:String(empresaId)};
   await db.documentoProtegido.create({data:{...es,escopoIndice:0,...protegerDocumento('11222333000181',es,chavesDocumentosPiloto()!)}});
   expect((await service.preview(empresaId,strict.xml)).fornecedorExistente?.id).toBe(f.id);
   await db.documentoProtegido.update({where:{empresaId_campo_registroId:s},data:{indice:'0'.repeat(64)}});
   await expect(service.confirmar(empresaId,strict)).rejects.toThrow();
   expect(await db.notaFiscal.count({where:{empresaId}})).toBe(2);
   expect((await db.produto.findUniqueOrThrow({where:{id:produto.id}})).estoqueAtual).toBe(19);
   await db.documentoProtegido.update({where:{empresaId_campo_registroId:s},data:{indice:protegido.indice}});
   expect((await service.confirmar(empresaId,strict)).itensImportados).toBe(1);
  }finally{
   try{if(empresaId){
    const ids=(await db.notaFiscal.findMany({where:{empresaId},select:{id:true}})).map(n=>n.id);
    await db.itemNotaFiscal.deleteMany({where:{notaFiscalId:{in:ids}}});
    await db.contaPagar.deleteMany({where:{empresaId}});
    await db.notaFiscal.deleteMany({where:{empresaId}});
    await db.movimentacaoEstoque.deleteMany({where:{empresaId}});
    await db.produto.deleteMany({where:{empresaId}});
    await db.fornecedor.deleteMany({where:{empresaId}});
    await db.empresa.deleteMany({where:{id:empresaId}});
   }}finally{vi.unstubAllEnvs();await db.$disconnect();}
  }
 },60000);
});
