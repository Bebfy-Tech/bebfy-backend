import {describe,expect,it,vi} from 'vitest';
import {ForbiddenException,UnauthorizedException} from '@nestjs/common';
import {PortalB2BCompradorGuard} from './portal-b2b-comprador.guard';
import {PortalB2BAcessoService} from './portal-b2b-acesso.service';

const ctx=(req:any):any=>({switchToHttp:()=>({getRequest:()=>req})});
const token='A'.repeat(43);
describe('PortalB2BCompradorGuard',()=>{
 it('não aceita IDs fornecidos pelo cliente ou token de funcionário',async()=>{
  const validar=vi.fn();
  const guard=new PortalB2BCompradorGuard({contextoComprador:validar} as any);
  await expect(guard.canActivate(ctx({body:{empresaId:1},headers:{authorization:'Bearer '+token}}))).rejects.toBeInstanceOf(UnauthorizedException);
  await expect(guard.canActivate(ctx({empresa:{id:1},headers:{authorization:'Bearer a.b.c'},user:{empresaId:1}}))).rejects.toBeInstanceOf(UnauthorizedException);
  await expect(guard.canActivate(ctx({empresa:{id:1},headers:{authorization:['Bearer '+token]}}))).rejects.toBeInstanceOf(UnauthorizedException);
  expect(validar).not.toHaveBeenCalled();
 });
 it('contexto vem da sessão validada e não cria usuário de funcionário',async()=>{
  const comprador={empresaId:2,compradorId:'conta',perfilId:'perfil'};
  const validar=vi.fn().mockResolvedValue(comprador);
  const guard=new PortalB2BCompradorGuard({contextoComprador:validar} as any);
  const req:any={empresa:{id:2},body:{empresaId:9,perfilId:'outro'},headers:{authorization:'Bearer '+token},compradorPortal:{empresaId:9}};
  expect(await guard.canActivate(ctx(req))).toBe(true);
  expect(validar).toHaveBeenCalledWith(2,token);
  expect(req.compradorPortal).toEqual(comprador);
  expect(Object.isFrozen(req.compradorPortal)).toBe(true);
  expect(req.user).toBeUndefined();
 });
 it('limpa contexto anterior e propaga negação do módulo',async()=>{
  const guard=new PortalB2BCompradorGuard({contextoComprador:vi.fn().mockRejectedValue(new ForbiddenException())} as any);
  const req:any={empresa:{id:1},headers:{authorization:'Bearer '+token},compradorPortal:{empresaId:1}};
  await expect(guard.canActivate(ctx(req))).rejects.toBeInstanceOf(ForbiddenException);
  expect(req.compradorPortal).toBeUndefined();
 });
});
describe('PortalB2BAcessoService',()=>{
 it('nega por padrão mesmo com contratação explícita enquanto módulo está pendente',async()=>{
  const empresa=vi.fn().mockResolvedValue({status:'ATIVA',inadimplente:false,plano:null,modulosAtivos:[{modulo:'PORTAL_B2B',ativo:true}]});
  const validarSessao=vi.fn();
  const svc=new PortalB2BAcessoService({empresa:{findUnique:empresa}} as any,{validarSessao} as any);
  await expect(svc.contextoComprador(1,token)).rejects.toBeInstanceOf(ForbiddenException);
  expect(validarSessao).not.toHaveBeenCalled();
 });
 it('empresa inadimplente ou teste vencido não chega à sessão',async()=>{
  for(const e of [{status:'ATIVA',inadimplente:true,liberacaoFinanceiraAte:null},{status:'EM_TESTE',testeAte:new Date(0),inadimplente:false}]){
   const empresa=vi.fn().mockResolvedValue(e),validarSessao=vi.fn();
   const svc=new PortalB2BAcessoService({empresa:{findUnique:empresa}} as any,{validarSessao} as any);
   await expect(svc.contextoComprador(1,token)).rejects.toBeInstanceOf(ForbiddenException);
   expect(empresa).toHaveBeenCalledTimes(1);
   expect(validarSessao).not.toHaveBeenCalled();
  }
 });
});
