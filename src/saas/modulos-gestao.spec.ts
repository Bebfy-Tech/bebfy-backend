import {describe,it,expect,vi} from 'vitest';
import {protegerReservasAtacado} from './depositos-entitlement';
import {SaasService} from './saas.service';
import type {PrismaService} from '../core/prisma/prisma.service';
describe('SaaS: gestão de módulos',()=>{
 it('retorna acesso efetivo respeitando bloqueio manual e catálogo implementado',async()=>{
  const db={empresa:{findMany:vi.fn().mockResolvedValue([{id:1,nomeFantasia:'Teste',slug:'teste',status:'ATIVA',planoId:1,plano:{id:1,nome:'Pro',modulosPadrao:['FIADOS','PEDIDOS_ATACADO']},modulosAtivos:[{modulo:'FIADOS',ativo:false},{modulo:'PEDIDOS_ATACADO',ativo:true}]}])}} as unknown as PrismaService;
  const [empresa]=await new SaasService(db).listarVisaoModulos();
  expect(empresa.efetivos.FIADOS).toBe(false);expect(empresa.efetivos.PEDIDOS_ATACADO).toBe(false);
 });
 it('remove a exceção e volta a herdar o plano',async()=>{
  const tx={$queryRaw:vi.fn().mockResolvedValue([]),contratoComodato:{count:vi.fn().mockResolvedValue(0)},manutencaoComodato:{count:vi.fn().mockResolvedValue(0)},acertoCargaAtacado:{count:vi.fn().mockResolvedValue(0)},cargaAtacado:{count:vi.fn().mockResolvedValue(0)},devolucaoAtacado:{count:vi.fn().mockResolvedValue(0)},pedidoAtacado:{count:vi.fn().mockResolvedValue(0)},empresa:{findUnique:vi.fn().mockResolvedValue({id:1}),findUniqueOrThrow:vi.fn().mockResolvedValue({plano:{modulosPadrao:['FIADOS']},modulosAtivos:[]})},empresaModulo:{deleteMany:vi.fn().mockResolvedValue({count:1})}};
  const db={$transaction:vi.fn().mockImplementation(async callback=>callback(tx))} as unknown as PrismaService;
  const service=new SaasService(db);
  await expect(service.restaurarModuloEmpresa(1,'FIADOS')).resolves.toEqual({modulo:'FIADOS',ativo:true});
  expect(tx.empresaModulo.deleteMany).toHaveBeenCalledWith({where:{empresaId:1,modulo:'FIADOS'}});
  await expect(service.restaurarModuloEmpresa(1,'INVALIDO')).rejects.toThrow();
 });
 it('impede retirada de modulos quando existem reservas',async()=>{
  const tx={empresa:{findUniqueOrThrow:vi.fn().mockResolvedValue({plano:{modulosPadrao:['FIADOS']},modulosAtivos:[]})},contratoComodato:{count:vi.fn().mockResolvedValue(0)},manutencaoComodato:{count:vi.fn().mockResolvedValue(0)},acertoCargaAtacado:{count:vi.fn().mockResolvedValue(0)},cargaAtacado:{count:vi.fn().mockResolvedValue(0)},devolucaoAtacado:{count:vi.fn().mockResolvedValue(0)},pedidoAtacado:{count:vi.fn().mockResolvedValue(1)}} as unknown as import('@prisma/client').Prisma.TransactionClient;
  await expect(protegerReservasAtacado(tx,1)).rejects.toThrow('Libere os pedidos reservados');
 });
 it.each([['cargaAtacado',1,0],['devolucaoAtacado',0,1]] as const)('protege módulo com operação pendente em %s',async(_tipo,cargas,devolucoes)=>{
  const tx={empresa:{findUniqueOrThrow:vi.fn().mockResolvedValue({plano:{modulosPadrao:['FIADOS']},modulosAtivos:[]})},contratoComodato:{count:vi.fn().mockResolvedValue(0)},manutencaoComodato:{count:vi.fn().mockResolvedValue(0)},acertoCargaAtacado:{count:vi.fn().mockResolvedValue(0)},cargaAtacado:{count:vi.fn().mockResolvedValue(cargas)},devolucaoAtacado:{count:vi.fn().mockResolvedValue(devolucoes)},pedidoAtacado:{count:vi.fn().mockResolvedValue(0)}} as unknown as import('@prisma/client').Prisma.TransactionClient;
  await expect(protegerReservasAtacado(tx,1)).rejects.toThrow('Conclua ou cancele as cargas e conferências');
 });
 it('protege módulo com acerto de carga aberto',async()=>{
  const tx={empresa:{findUniqueOrThrow:vi.fn().mockResolvedValue({plano:{modulosPadrao:['FIADOS']},modulosAtivos:[]})},cargaAtacado:{count:vi.fn().mockResolvedValue(0)},devolucaoAtacado:{count:vi.fn().mockResolvedValue(0)},pedidoAtacado:{count:vi.fn().mockResolvedValue(0)},contratoComodato:{count:vi.fn().mockResolvedValue(0)},manutencaoComodato:{count:vi.fn().mockResolvedValue(0)},acertoCargaAtacado:{count:vi.fn().mockResolvedValue(1)}} as unknown as import('@prisma/client').Prisma.TransactionClient;
  await expect(protegerReservasAtacado(tx,1)).rejects.toThrow('Conclua os acertos de carga abertos');
 });
});
