import {BadRequestException} from '@nestjs/common';
import {z} from 'zod';
import {validarLogo} from '../core/configuracoes/logo-comprovante-regras';
import {aparenciaSchema,validarAparencia} from './aparencia-avancada-regras';
import {ativosResposta} from './ativos-marca-regras';
const hex=z.string().regex(/^#[0-9a-fA-F]{6}$/).transform(s=>s.toUpperCase());
export const identidadePadrao={corPrincipal:'#32DCA0',corSecundaria:'#AAB7C3',tema:'ESCURO' as const,logoBase64:null,usarLogoImpressao:false,revisao:0,aparencia:null,ativos:{}};
export const identidadeSchema=z.object({corPrincipal:hex,corSecundaria:hex,tema:z.enum(['ESCURO','CLARO']),logoBase64:z.string().min(8).max(87384).regex(/^[A-Za-z0-9+/]+={0,2}$/).nullable(),usarLogoImpressao:z.boolean(),aparencia:aparenciaSchema.optional()}).strict();
export const editarIdentidadeSchema=identidadeSchema.extend({revisao:z.number().int().min(0).max(2147483646)}).strict();
export function prepararIdentidade(body:unknown){
 const r=identidadeSchema.safeParse(body);
 if(!r.success)throw new BadRequestException('Identidade visual inválida. Informe cores hexadecimais, tema e logotipo válido.');
 const {logoBase64,aparencia,...d}=r.data;
 return {...d,logoJpeg:validarLogo(logoBase64,d.usarLogoImpressao),...(aparencia?{aparencia:validarAparencia(aparencia)}:{})};
}
export function prepararEdicaoIdentidade(body:unknown){
 const r=editarIdentidadeSchema.safeParse(body);
 if(!r.success)throw new BadRequestException('Configuração ou revisão de identidade visual inválida.');
 const {revisao,...d}=r.data;
 return {revisao,dados:prepararIdentidade(d)};
}
export function identidadeResposta(row:{corPrincipal:string;corSecundaria:string;tema:string;logoJpeg:Uint8Array|null;usarLogoImpressao:boolean;revisao:number;aparencia?:unknown;ativos?:unknown}|null){
 if(!row)return {...identidadePadrao};
 return {corPrincipal:row.corPrincipal,corSecundaria:row.corSecundaria,tema:row.tema,logoBase64:row.logoJpeg?Buffer.from(row.logoJpeg).toString('base64'):null,usarLogoImpressao:row.usarLogoImpressao,revisao:row.revisao,aparencia:row.aparencia==null?null:validarAparencia(row.aparencia),ativos:ativosResposta(row.ativos)};
}
