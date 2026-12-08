import {describe,it,expect,vi} from 'vitest';
import {randomBytes} from 'node:crypto';
import {protegerDocumento} from './documento-criptografia';
import {lerVinculosDocumentosPiloto} from './documento-leitura';
const k={versao:'qa',criptografia:randomBytes(32),indice:randomBytes(32)};
const cpf='52998224725';
const c={id:'cliente-a',empresaId:1,cpfCnpj:'529.982.247-25',nome:'QA'};
const f={id:'funcionario-a',empresaId:1,cpf:'11144477735'};
const row={id:'venda-a',cliente:c,funcionario:f,total:10};
function tx(){
 const cs={empresaId:1,campo:'CLIENTE' as const,registroId:c.id},fs={empresaId:1,campo:'FUNCIONARIO' as const,registroId:f.id};
 return {documentoProtegido:{findMany:vi.fn().mockResolvedValueOnce([{...cs,escopoIndice:1,...protegerDocumento(cpf,cs,k)}]).mockResolvedValueOnce([{...fs,escopoIndice:1,...protegerDocumento(f.cpf,fs,k)}])}} as any;
}
describe('Documentos protegidos em vínculos operacionais',()=>{
 it('preserva contrato, deduplica referências e não expõe metadados criptográficos',async()=>{
  const t=tx();
  const r=await lerVinculosDocumentosPiloto(t,1,[row,{...row,id:'venda-b'}],k);
  expect(r[0]).toEqual({...row,cliente:{...c,cpfCnpj:cpf}});
  expect(r[1].cliente.cpfCnpj).toBe(cpf);
  expect(t.documentoProtegido.findMany).toHaveBeenCalledTimes(2);
  expect(r[0].cliente).not.toHaveProperty('envelope');
 });
 it('rejeita tenant divergente e preserva fluxo com piloto desligado',async()=>{
  await expect(lerVinculosDocumentosPiloto(tx(),2,[row],k)).rejects.toThrow();
  expect(await lerVinculosDocumentosPiloto(tx(),1,[row],null)).toEqual([row]);
 });
});
