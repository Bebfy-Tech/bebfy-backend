import {describe,it,expect} from 'vitest';
import {randomBytes} from 'node:crypto';
import {protegerDocumento,abrirDocumento,indiceDocumento} from './documento-criptografia';
import type {EscopoDocumento} from './documento-criptografia';
const s:EscopoDocumento={empresaId:1,campo:'CLIENTE'};
const k={versao:'qa-v1',criptografia:randomBytes(32),indice:randomBytes(32)};
const doc='529.982.247-25'; // Standard synthetic validation fixture.
describe('Proteção autenticada de documentos (base para migração)',()=>{
 it('normaliza, utiliza nonce aleatório e mantém índice estável',()=>{
  const a=protegerDocumento(doc,s,k),b=protegerDocumento('52998224725',s,k);
  expect(a.envelope).not.toBe(b.envelope);
  expect(a.indice).toBe(b.indice);expect(a.indice).toMatch(/^[0-9a-f]{64}$/);
  expect(abrirDocumento(a.envelope,s,k)).toBe('52998224725');
 });
 it('segrega empresa e campo tanto no índice quanto na autenticação do envelope',()=>{
  const a=protegerDocumento(doc,s,k);
  for(const outro of [{...s,empresaId:2},{...s,campo:'FUNCIONARIO' as const}]){
   expect(indiceDocumento(doc,outro,k)).not.toBe(a.indice);
   expect(()=>abrirDocumento(a.envelope,outro,k)).toThrow('Proteção de documento inválida');
  }
 });
 it('autentica o registro sem alterar a busca e preserva unicidade global das empresas',()=>{
  const a={...s,registroId:'cliente-a'},b={...s,registroId:'cliente-b'};
  const protegido=protegerDocumento(doc,a,k);
  expect(indiceDocumento(doc,b,k)).toBe(protegido.indice);
  expect(()=>abrirDocumento(protegido.envelope,b,k)).toThrow();
  const e1={empresaId:1,campo:'EMPRESA' as const,registroId:'1'};
  const e2={empresaId:2,campo:'EMPRESA' as const,registroId:'2'};
  const empresa=protegerDocumento(doc,e1,k);
  expect(indiceDocumento(doc,e2,k)).toBe(empresa.indice);
  expect(()=>abrirDocumento(empresa.envelope,e2,k)).toThrow();
 });
 it('rejeita adulteração, versão ou chave incorreta e reutilização de chave',()=>{
  const a=protegerDocumento(doc,s,k);
  const partes=a.envelope.split('.');partes[2]=(partes[2][0]==='A'?'B':'A')+partes[2].slice(1);
  expect(()=>abrirDocumento(partes.join('.'),s,k)).toThrow();
  expect(()=>abrirDocumento(a.envelope,s,{...k,versao:'qa-v2'})).toThrow();
  expect(()=>abrirDocumento(a.envelope,s,{...k,criptografia:randomBytes(32)})).toThrow();
  expect(()=>protegerDocumento(doc,s,{...k,indice:k.criptografia})).toThrow();
  expect(()=>protegerDocumento('123',s,k)).toThrow();
 });
});
