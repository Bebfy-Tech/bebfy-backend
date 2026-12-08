import {describe,it,expect} from 'vitest';
import {randomBytes} from 'node:crypto';
import {chavesDocumentosPiloto,impedirSeedLegadoNoPiloto} from './documento-piloto';
describe('Configuração do piloto de documentos',()=>{
 const a=randomBytes(32).toString('hex'),b=randomBytes(32).toString('hex');
 const env={NODE_ENV:'test',BEBFY_DOCUMENTOS_PILOTO:'true',BEBFY_DOCUMENTOS_VERSAO:'qa',BEBFY_DOCUMENTOS_CHAVE:a,BEBFY_DOCUMENTOS_INDICE:b};
 it('permanece desativado por padrão',()=>{expect(chavesDocumentosPiloto({})).toBeNull();expect(chavesDocumentosPiloto({...env,BEBFY_DOCUMENTOS_PILOTO:'false'})).toBeNull();});
 it('aceita versões anteriores sem reutilizar chaves nem IDs',()=>{
  const antiga=randomBytes(32).toString('hex');
  const config=(v:unknown)=>({...env,BEBFY_DOCUMENTOS_CHAVES_ANTERIORES:JSON.stringify(v)});
  expect(chavesDocumentosPiloto(config([['v0',antiga]]))?.anteriores?.get('v0')).toEqual(Buffer.from(antiga,'hex'));
  for(const v of [[['qa',antiga]],[['v0',a]],[['v0',b]],[['v0',antiga],['v0',randomBytes(32).toString('hex')]],[['v0',antiga],['v1',antiga]],{v0:antiga}])expect(()=>chavesDocumentosPiloto(config(v))).toThrow('Configuração do piloto');
 });
 it('bloqueia escritores de demonstração que não sincronizam documentos no piloto',()=>{
  expect(()=>impedirSeedLegadoNoPiloto(env)).toThrow('Seed legado indisponível');
  expect(()=>impedirSeedLegadoNoPiloto({...env,BEBFY_DOCUMENTOS_PILOTO:'false'})).not.toThrow();
  expect(()=>impedirSeedLegadoNoPiloto({...env,BEBFY_DOCUMENTOS_PILOTO:'false',BEBFY_DOCUMENTOS_LEITURA_ESTRITA:'true'})).toThrow();
  expect(()=>impedirSeedLegadoNoPiloto({...env,NODE_ENV:'production'})).toThrow();
 });
 it('exige ambiente de teste e material independente',()=>{
  expect(chavesDocumentosPiloto(env)?.criptografia.length).toBe(32);
  for(const e of [{...env,NODE_ENV:'production'},{...env,BEBFY_DOCUMENTOS_CHAVE:''},{...env,BEBFY_DOCUMENTOS_INDICE:a},{...env,BEBFY_DOCUMENTOS_PILOTO:'yes'}])expect(()=>chavesDocumentosPiloto(e)).toThrow('Configuração do piloto');
 });
});
