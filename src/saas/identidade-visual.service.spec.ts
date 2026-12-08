import {describe,it,expect,vi} from 'vitest';
import {ConflictException,ForbiddenException,NotFoundException} from '@nestjs/common';
import type {PrismaService} from '../core/prisma/prisma.service';
import {IdentidadeVisualService} from './identidade-visual.service';
import {aparenciaPadrao} from './aparencia-avancada-regras';

const token='8bd8dd20-43cb-4c4f-a16b-99b6e5931dc0';
const config={corPrincipal:'#123ABC',corSecundaria:'#FFCC00',tema:'CLARO',aparencia:aparenciaPadrao()};
const published=(empresaId:number,corPrincipal='#32DCA0')=>({empresaId,...config,corPrincipal,logoJpeg:null,usarLogoImpressao:false,ativos:{},revisao:1,atualizadoPor:'qa',atualizadoEm:new Date('2026-01-01')});
const empresa=(id:number)=>({id,nomeFantasia:'Empresa '+id,slug:'empresa-'+id,subdominio:'loja-'+id,status:'ATIVA',testeAte:null,inadimplente:false,liberacaoFinanceiraAte:null,identidadeVisual:published(id,id===1?'#123ABC':'#445566')});
function fixture(){
 const tx={
  empresa:{findUnique:vi.fn().mockImplementation(async ({where}:{where:{id:number}})=>[1,2].includes(where.id)?empresa(where.id):null)},
  saasOperador:{findUnique:vi.fn().mockResolvedValue({ativo:true,cargo:'SUPER_ADMIN',permissoes:[]})},
  identidadeVisualEmpresa:{findUnique:vi.fn().mockResolvedValue(published(1)),update:vi.fn().mockResolvedValue({...published(1),...config,revisao:2}),create:vi.fn()},
  rascunhoIdentidadeVisual:{findUnique:vi.fn().mockResolvedValue({empresaId:1,token,baseRevisao:1,configuracao:config,ativos:{}}),update:vi.fn(),create:vi.fn(),delete:vi.fn()},
  versaoIdentidadeVisual:{create:vi.fn(),findUnique:vi.fn().mockResolvedValue(null)}
 };
 const db={...tx,$transaction:vi.fn().mockImplementation(async cb=>cb(tx))} as unknown as PrismaService;
 return {tx,svc:new IdentidadeVisualService(db)};
}
describe('Identidade visual: limites do serviço e ciclo editorial',()=>{
 it('consulta exclusivamente o tenant resolvido e não expõe revisão ou rascunho publicamente',async()=>{
  const {svc,tx}=fixture();
  const a=await svc.publico(1),b=await svc.publico(2);
  expect(a).toMatchObject({empresaId:1,slug:'empresa-1',subdominio:'loja-1',corPrincipal:'#123ABC'});
  expect(b).toMatchObject({empresaId:2,corPrincipal:'#445566'});
  expect(a).not.toHaveProperty('revisao');expect(a).not.toHaveProperty('rascunho');
  expect(tx.empresa.findUnique.mock.calls.map(([x])=>x.where.id)).toEqual([1,2]);
  expect(tx.rascunhoIdentidadeVisual.findUnique).not.toHaveBeenCalled();
 });
 it('nega empresa não resolvida, suspensa, teste expirado ou inadimplência sem liberação',async()=>{
  const {svc,tx}=fixture();
  await expect(svc.publico(undefined)).rejects.toThrow(NotFoundException);
  await expect(svc.publico(99)).rejects.toThrow(NotFoundException);
  for(const situacao of [{status:'SUSPENSA'},{status:'EM_TESTE',testeAte:new Date(0)},{inadimplente:true}]){
   tx.empresa.findUnique.mockResolvedValueOnce({...empresa(1),...situacao});
   await expect(svc.publico(1)).rejects.toThrow(NotFoundException);
  }
 });
 it('nega publicação por operador sem permissão antes de escrever',async()=>{
  const {svc,tx}=fixture();
  tx.saasOperador.findUnique.mockResolvedValueOnce({ativo:true,cargo:'OPERADOR',permissoes:[]});
  await expect(svc.publicar(1,'qa',{token,baseRevisao:1})).rejects.toThrow(ForbiddenException);
  expect(tx.identidadeVisualEmpresa.update).not.toHaveBeenCalled();
  expect(tx.versaoIdentidadeVisual.create).not.toHaveBeenCalled();
 });
 it('rejeita token ou revisão obsoletos sem arquivar nem publicar',async()=>{
  const {svc,tx}=fixture();
  await expect(svc.publicar(1,'qa',{token,baseRevisao:0})).rejects.toThrow(ConflictException);
  await expect(svc.publicar(1,'qa',{token:'ffb8dd20-43cb-4c4f-a16b-99b6e5931dc0',baseRevisao:1})).rejects.toThrow(ConflictException);
  expect(tx.versaoIdentidadeVisual.create).not.toHaveBeenCalled();
  expect(tx.identidadeVisualEmpresa.update).not.toHaveBeenCalled();
  expect(tx.rascunhoIdentidadeVisual.delete).not.toHaveBeenCalled();
 });
 it('publica a configuração do rascunho, arquiva a versão anterior e remove só o rascunho correspondente',async()=>{
  const {svc,tx}=fixture();
  await expect(svc.publicar(1,'qa',{token,baseRevisao:1})).resolves.toMatchObject({revisao:2,corPrincipal:config.corPrincipal});
  expect(tx.versaoIdentidadeVisual.create).toHaveBeenCalledWith({data:expect.objectContaining({empresaId:1,revisao:1})});
  expect(tx.identidadeVisualEmpresa.update).toHaveBeenCalledWith({where:{empresaId:1,revisao:1},data:expect.objectContaining({corPrincipal:config.corPrincipal,revisao:{increment:1}})});
  expect(tx.rascunhoIdentidadeVisual.delete).toHaveBeenCalledWith({where:{empresaId:1,token}});
 });
 it('restaura exclusivamente versão da própria empresa e não altera a publicação diretamente',async()=>{
  const {svc,tx}=fixture();
  await expect(svc.restaurar(2,'qa',{revisaoVersao:1,baseRevisao:1,token:null})).rejects.toThrow(NotFoundException);
  expect(tx.versaoIdentidadeVisual.findUnique).toHaveBeenCalledWith({where:{empresaId_revisao:{empresaId:2,revisao:1}}});
  tx.versaoIdentidadeVisual.findUnique.mockResolvedValueOnce({snapshot:config,ativos:{}});
  tx.rascunhoIdentidadeVisual.findUnique.mockResolvedValueOnce(null);
  tx.rascunhoIdentidadeVisual.create.mockResolvedValueOnce({token,baseRevisao:1,configuracao:config,ativos:{}});
  await expect(svc.restaurar(1,'qa',{revisaoVersao:1,baseRevisao:1,token:null})).resolves.toMatchObject({baseRevisao:1,configuracao:config});
  expect(tx.rascunhoIdentidadeVisual.create).toHaveBeenCalledWith({data:expect.objectContaining({empresaId:1,baseRevisao:1})});
  expect(tx.identidadeVisualEmpresa.update).not.toHaveBeenCalled();
 });
});
