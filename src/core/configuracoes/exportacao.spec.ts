import {describe,it,expect} from 'vitest';
import {celulaCsv,periodoExportacao,montarCsv} from './exportacao.service';
describe('Exportação CSV',()=>{
 it('neutraliza fórmulas e escapa aspas',()=>{expect(celulaCsv(' =1+1')).toBe('"\' =1+1"');expect(celulaCsv('a"b')).toBe('"a""b"');expect(celulaCsv(-12)).toBe('"-12"');});
 it('valida período real e limita quantidade',()=>{expect(()=>periodoExportacao({tipo:'vendas',inicio:'2026-02-30',fim:'2026-03-01'})).toThrow();expect(()=>montarCsv(['x'],Array.from({length:10001},()=>['x']))).toThrow();expect(montarCsv(['a'],[['b']]).toString('utf8')).toBe('\uFEFF"a"\r\n"b"');});
});
