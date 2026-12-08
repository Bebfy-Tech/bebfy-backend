import {describe,it,expect} from 'vitest';
import {randomBytes} from 'node:crypto';
import {chavesDocumentosPiloto} from './documento-piloto';
describe('Configuração do piloto de documentos',()=>{
 const a=randomBytes(32).toString('hex'),b=randomBytes(32).toString('hex');
 const env={NODE_ENV:'test',BEBFY_DOCUMENTOS_PILOTO:'true',BEBFY_DOCUMENTOS_VERSAO:'qa',BEBFY_DOCUMENTOS_CHAVE:a,BEBFY_DOCUMENTOS_INDICE:b};
 it('permanece desativado por padrão',()=>{expect(chavesDocumentosPiloto({})).toBeNull();expect(chavesDocumentosPiloto({...env,BEBFY_DOCUMENTOS_PILOTO:'false'})).toBeNull();});
 it('exige ambiente de teste e material independente',()=>{
  expect(chavesDocumentosPiloto(env)?.criptografia.length).toBe(32);
  for(const e of [{...env,NODE_ENV:'production'},{...env,BEBFY_DOCUMENTOS_CHAVE:''},{...env,BEBFY_DOCUMENTOS_INDICE:a},{...env,BEBFY_DOCUMENTOS_PILOTO:'yes'}])expect(()=>chavesDocumentosPiloto(e)).toThrow('Configuração do piloto');
 });
});
