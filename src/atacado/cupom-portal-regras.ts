import {z} from 'zod';
export const codigoCupomDto=z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9_-]{2,31}$/);
export const cupomSnapshotDto=z.object({id:z.string().uuid(),codigo:codigoCupomDto,nome:z.string(),revisao:z.number().int().nonnegative(),descontoBps:z.number().int().min(1).max(9900),inicio:z.string(),fim:z.string(),pedidoMinimoCentavos:z.number().int().nonnegative()}).strict();
export type CupomSnapshot=z.infer<typeof cupomSnapshotDto>;
export function mesmoCupom(a:CupomSnapshot,b:CupomSnapshot){return a.id===b.id&&a.codigo===b.codigo&&a.nome===b.nome&&a.revisao===b.revisao&&a.descontoBps===b.descontoBps&&a.inicio===b.inicio&&a.fim===b.fim&&a.pedidoMinimoCentavos===b.pedidoMinimoCentavos}
