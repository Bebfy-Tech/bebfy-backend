import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';
import { NomeModulo } from '@prisma/client';
import { ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ExigirModulo, ModuloAtivoGuard } from './modulo-ativo.guard';
import { resolverModulos, MODULOS_PADRAO, MODULOS_IMPLEMENTADOS, MODULOS_PENDENTES, aplicarDependencias, MODULOS_PREVISTOS_POR_PLANO, MODULOS_ADICIONAIS } from '../modulos/plano-modulos';
class TestEndpoint { @ExigirModulo('FIADOS') action() {} }
function context(empresaId?: number): any { return {getHandler:()=>TestEndpoint.prototype.action,getClass:()=>TestEndpoint,switchToHttp:()=>({getRequest:()=>({user:{empresaId}})})}; }
function guard(plano: any, modulosAtivos: any[] = []) {
  const prisma:any={empresa:{findUnique:vi.fn().mockResolvedValue({plano,modulosAtivos})}};
  return new ModuloAtivoGuard(new Reflector(),prisma);
}
describe('Acesso por plano e exceção',()=>{
  it('preserva empresas legadas sem plano',async()=>{await expect(guard(null).canActivate(context(1))).resolves.toBe(true);});
  it('bloqueia módulo ausente do plano',async()=>{await expect(guard({modulosPadrao:['CAIXA_PDV']}).canActivate(context(1))).rejects.toThrow(ForbiddenException);});
  it('permite inclusão explícita',async()=>{await expect(guard({modulosPadrao:[]},[{modulo:'FIADOS',ativo:true}]).canActivate(context(1))).resolves.toBe(true);});
  it('bloqueia exclusão explícita mesmo no plano',async()=>{await expect(guard({modulosPadrao:['FIADOS']},[{modulo:'FIADOS',ativo:false}]).canActivate(context(1))).rejects.toThrow(ForbiddenException);});
  it('bloqueia usuário sem empresa',async()=>{await expect(guard(null).canActivate(context())).rejects.toThrow(ForbiddenException);});
  it('não libera recursos de atacado pendentes nem por exceção',()=>{expect(resolverModulos({plano:{modulosPadrao:['PEDIDOS_ATACADO']},modulosAtivos:[{modulo:'ROTAS_CAMINHOES',ativo:true}]}).ROTAS_CAMINHOES).toBe(false);});
  it('Basic não herda módulos do Pro',()=>{expect(resolverModulos({plano:{modulosPadrao:MODULOS_PADRAO.VAREJO_BASICO},modulosAtivos:[]}).COMPRAS_FORNECEDORES).toBe(false);});
  it('mantém o catálogo completo de 16 módulos sem liberar funcionalidades futuras',()=>{
    expect(MODULOS_IMPLEMENTADOS).toHaveLength(process.env.BEBFY_MULTI_DEPOSITOS_ENABLED==='true'?8:7);
    expect(MODULOS_PENDENTES).toHaveLength(process.env.BEBFY_MULTI_DEPOSITOS_ENABLED==='true'?8:9);
    expect(new Set([...MODULOS_IMPLEMENTADOS,...MODULOS_PENDENTES])).toEqual(new Set(Object.values(NomeModulo)));
    const efetivos=resolverModulos({plano:{modulosPadrao:Object.values(NomeModulo)},modulosAtivos:MODULOS_PENDENTES.map(modulo=>({modulo,ativo:true}))});
    for(const modulo of MODULOS_PENDENTES) expect(efetivos[modulo]).toBe(false);
    for(const modulo of MODULOS_IMPLEMENTADOS) expect(efetivos[modulo]).toBe(true);
  });
  it('bloqueia dependências transitivas sem afetar os módulos independentes',()=>{
    const acesso=Object.fromEntries(Object.values(NomeModulo).map(m=>[m,true])) as Record<NomeModulo,boolean>;
    acesso.TABELA_PRECO_VOLUME=false;
    const efetivo=aplicarDependencias(acesso);
    expect(efetivo.PEDIDOS_ATACADO).toBe(false);
    expect(efetivo.PORTAL_B2B).toBe(false);
    expect(efetivo.ROTAS_CAMINHOES).toBe(false);
    expect(efetivo.VENDEDORES_EXTERNOS).toBe(false);
    expect(efetivo.CREDITO_B2B).toBe(true);
    expect(efetivo.CAIXA_PDV).toBe(true);
    acesso.TABELA_PRECO_VOLUME=true;
    expect(aplicarDependencias(acesso).PORTAL_B2B).toBe(true);
    acesso.CAIXA_PDV=false;
    expect(aplicarDependencias(acesso).OPERACAO_OFFLINE).toBe(false);
    acesso.ESTOQUE_LOTES=false;
    expect(aplicarDependencias(acesso).MULTI_DEPOSITOS).toBe(false);
  });
  it('separa catálogo comercial futuro de planos contratáveis e adicionais',()=>{
    expect(MODULOS_PREVISTOS_POR_PLANO.ATACADO_FULL).toHaveLength(11);
    expect(MODULOS_PADRAO.ATACADO_FULL).toHaveLength(7);
    expect(MODULOS_ADICIONAIS).toHaveLength(5);
    for(const modulo of MODULOS_ADICIONAIS) expect(MODULOS_PREVISTOS_POR_PLANO.ATACADO_FULL).not.toContain(modulo);
  });
});
